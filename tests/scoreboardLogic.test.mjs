// tests/scoreboardLogic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeResultPoints,
  buildRaceResultRows,
  aggregateLeaderboard,
  filterRacesByStage,
  persistRaceIdempotently,
} from '../src/utils/scoreboardLogic.js';
import { isSafeImageUri, sanitizePlayer } from '../src/utils/security.js';

test('computeResultPoints awards Classics Series points by rank and 0 for DNF/DOPÉ', () => {
  assert.equal(computeResultPoints({ status: 'finished', rank: 1 }), 10);
  assert.equal(computeResultPoints({ status: 'finished', rank: 2 }), 6);
  assert.equal(computeResultPoints({ status: 'finished', rank: 3 }), 4);
  assert.equal(computeResultPoints({ status: 'finished', rank: 4 }), 3);
  assert.equal(computeResultPoints({ status: 'finished', rank: 5 }), 2);
  assert.equal(computeResultPoints({ status: 'finished', rank: 6 }), 1);
  assert.equal(computeResultPoints({ status: 'finished', rank: 14 }), 1);
  assert.equal(computeResultPoints({ status: 'dnf', rank: null }), 0);
  assert.equal(computeResultPoints({ status: 'dope', rank: null }), 0);
});

test('buildRaceResultRows preserves order, levels, profileIds and deduplicates riders', () => {
  const allPlayers = [
    { id: 'p1', profileId: 10, name: 'Alice', lvl: 20, photo: null },
    { id: 'p2', profileId: 11, name: 'Bob', lvl: 14, dnf: true, photo: null },
    { id: 'p3', profileId: 12, name: 'Charlie', lvl: 20, dope: true, photo: null },
  ];
  const rows = buildRaceResultRows({
    ranking: [allPlayers[0]],
    eliminated: [allPlayers[1], allPlayers[2]],
    allPlayers,
  });

  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((r) => ({ name: r.playerName, profileId: r.profileId, rank: r.rank, status: r.status, pts: r.points, lvl: r.levelReached })),
    [
      { name: 'Alice', profileId: 10, rank: 1, status: 'finished', pts: 10, lvl: 20 },
      { name: 'Bob', profileId: 11, rank: null, status: 'dnf', pts: 0, lvl: 14 },
      { name: 'Charlie', profileId: 12, rank: null, status: 'dope', pts: 0, lvl: 20 },
    ]
  );
});

test('aggregateLeaderboard ranks players across stages and supports stage filtering', () => {
  const profiles = [
    { id: 1, name: 'Alice Pro', avatar_url: 'https://ucqglcxhelctptcbivfg.supabase.co/storage/v1/object/public/avatars/alice.jpg' },
    { id: 2, name: 'Bob', avatar_url: null },
    { id: 3, name: 'Charlie', avatar_url: null },
  ];

  const races = [
    {
      id: 100,
      stage_id: 'everest',
      stage_title: "L'EVEREST",
      duration_seconds: 1800,
      player_count: 3,
      completed_at: '2026-12-31T18:00:00Z',
      race_results: [
        { profile_id: 1, player_name: 'Alice', rank: 1, status: 'finished', points: 10 },
        { profile_id: 2, player_name: 'Bob', rank: 2, status: 'finished', points: 6 },
        { profile_id: 3, player_name: 'Charlie', rank: null, status: 'dnf', points: 0 },
      ],
    },
    {
      id: 101,
      stage_id: 'la_soif',
      stage_title: "L'APÉRO SPRINT",
      duration_seconds: 900,
      player_count: 2,
      completed_at: '2026-12-31T19:00:00Z',
      race_results: [
        { profile_id: 2, player_name: 'Bob', rank: 1, status: 'finished', points: 10 },
        { profile_id: 1, player_name: 'Alice', rank: 2, status: 'finished', points: 6 },
      ],
    },
  ];

  const globalBoard = aggregateLeaderboard(races, profiles, 'all');
  assert.equal(globalBoard.length, 3);
  // Both Alice & Bob have 16 pts, 1 win, 2 podiums -> tie-breaker alphabetical: Alice Pro before Bob
  assert.equal(globalBoard[0].name, 'Alice Pro');
  assert.equal(globalBoard[0].points, 16);
  assert.equal(globalBoard[0].wins, 1);
  assert.equal(globalBoard[0].avatarUrl, profiles[0].avatar_url);
  assert.equal(globalBoard[1].name, 'Bob');
  assert.equal(globalBoard[1].points, 16);
  assert.equal(globalBoard[2].name, 'Charlie');
  assert.equal(globalBoard[2].dnfCount, 1);

  const everestBoard = aggregateLeaderboard(races, profiles, 'everest');
  assert.equal(everestBoard[0].name, 'Alice Pro');
  assert.equal(everestBoard[0].points, 10);
  assert.equal(everestBoard[1].name, 'Bob');
  assert.equal(everestBoard[1].points, 6);

  assert.equal(filterRacesByStage(races, 'la_soif').length, 1);
  assert.equal(filterRacesByStage(races, 'all').length, 2);
});

test('security allowlists Supabase project avatar URLs while still blocking external URLs', () => {
  assert.equal(
    isSafeImageUri('https://ucqglcxhelctptcbivfg.supabase.co/storage/v1/object/public/avatars/michi-av_123.jpg'),
    true
  );
  assert.equal(
    isSafeImageUri('https://ucqglcxhelctptcbivfg.supabase.co/storage/v1/object/public/avatars/../secret.jpg'),
    false
  );
  assert.equal(
    isSafeImageUri('https://otherproject.supabase.co/storage/v1/object/public/avatars/evil.jpg'),
    false
  );

  const cleaned = sanitizePlayer({ id: 'p1', profileId: 42, name: 'Michi', photo: null });
  assert.equal(cleaned.profileId, 42);
});

test('persistRaceIdempotently recovers missing race_results after a partial save failure', async () => {
  // 1. Existing race with 0 results (partial failure on previous attempt) -> must insert results!
  let insertedForRaceId = null;
  let insertedRows = null;
  let raceInsertCalled = false;

  const recovered = await persistRaceIdempotently({
    findExistingRace: async () => ({ id: 77 }),
    countRaceResults: async () => 0,
    resolveResultRows: async () => [
      { player_name: 'Alice', rank: 1, status: 'finished', points: 10 },
      { player_name: 'Bob', rank: 2, status: 'finished', points: 6 },
    ],
    insertRace: async () => {
      raceInsertCalled = true;
      return { duplicate: false, raceId: 999 };
    },
    insertRaceResults: async (raceId, rows) => {
      insertedForRaceId = raceId;
      insertedRows = rows;
    },
  });

  assert.equal(raceInsertCalled, false);
  assert.equal(insertedForRaceId, 77);
  assert.equal(insertedRows.length, 2);
  assert.equal(recovered.saved, true);
  assert.equal(recovered.alreadySaved, false);
  assert.equal(recovered.recoveredResults, true);
  assert.equal(recovered.raceId, 77);

  // 2. Existing race with results already present -> pure no-op idempotency
  let insertResultsCalled = false;
  const alreadyDone = await persistRaceIdempotently({
    findExistingRace: async () => ({ id: 77 }),
    countRaceResults: async () => 2,
    resolveResultRows: async () => {
      throw new Error('should not resolve rows when already saved');
    },
    insertRace: async () => {
      throw new Error('should not insert race when already saved');
    },
    insertRaceResults: async () => {
      insertResultsCalled = true;
    },
  });

  assert.equal(insertResultsCalled, false);
  assert.equal(alreadyDone.saved, true);
  assert.equal(alreadyDone.alreadySaved, true);
  assert.equal(alreadyDone.recoveredResults, false);
  assert.equal(alreadyDone.raceId, 77);

  // 3. Brand-new race -> inserts race then results
  const ops = [];
  const fresh = await persistRaceIdempotently({
    findExistingRace: async () => null,
    countRaceResults: async () => 0,
    resolveResultRows: async () => [{ player_name: 'Alice', rank: 1, status: 'finished', points: 10 }],
    insertRace: async () => {
      ops.push('insertRace');
      return { duplicate: false, raceId: 88 };
    },
    insertRaceResults: async (raceId, rows) => {
      ops.push(`insertResults:${raceId}:${rows.length}`);
    },
  });

  assert.deepEqual(ops, ['insertRace', 'insertResults:88:1']);
  assert.equal(fresh.saved, true);
  assert.equal(fresh.alreadySaved, false);
  assert.equal(fresh.recoveredResults, false);
  assert.equal(fresh.raceId, 88);
});
