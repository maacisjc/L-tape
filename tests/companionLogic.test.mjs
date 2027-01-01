// tests/companionLogic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES } from '../src/data/StagesData.js';
import {
  PIF_PAF_DURATION,
  createInitialRaceState,
  pressPlayer,
  penalizePlayerLevel,
  undoLastAction,
  canUndo,
  generateJoinCode,
  generateHostToken,
} from '../src/utils/gameLogic.js';
import {
  COMPANION_ADVANCE_COOLDOWN_MS,
  MAX_COMPANION_LOG_ENTRIES,
  normalizeJoinCode,
  isValidJoinCode,
  buildCompanionJoinUrl,
  findPreselectedPlayerId,
  getRemainingCooldownMs,
  appendCompanionLog,
  processCompanionAction,
  resolveCompanionActionVerdict,
  findReleasedPlayerIds,
} from '../src/utils/companionLogic.js';
import { generateQrMatrix, computeRsBlock, gfMul } from '../src/utils/qrCode.js';

const stage = STAGES.la_soif; // 10 levels

const mkPlayers = (count) =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    profileId: i === 0 ? 42 : i === 1 ? 99 : null,
    name: `Rider ${i + 1}`,
    photo: null,
  }));

test('generateJoinCode produces 4-digit codes stored in initial race state', () => {
  assert.equal(generateJoinCode(() => 0), '0000');
  assert.equal(generateJoinCode(() => 0.4234), '4234');
  assert.equal(generateJoinCode(() => 0.99999), '9999');

  const state = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.1234);
  assert.equal(isValidJoinCode(state.joinCode), true);
  assert.equal(state.joinCode, '1234');
  assert.equal(typeof state.hostToken, 'string');
  assert.equal(state.hostToken.length >= 16, true);
  assert.equal(state.hostToken.startsWith('sha256:'), false);
  assert.notEqual(generateHostToken(), generateHostToken());
});

test('penalizePlayerLevel drops 1 level, floors at 1, resets timer, never triggers DOPÉ, supports undo', () => {
  let state = createInitialRaceState(mkPlayers(3), 'la_soif', stage, () => 0.99);
  state = pressPlayer(state, 'p1', stage).state; // lvl 2
  state = pressPlayer(state, 'p1', stage).state; // lvl 3

  // Accepts stage.data directly
  state = penalizePlayerLevel(state, stage.data, 'p1');
  assert.equal(state.ps[0].lvl, 2);
  assert.equal(state.ps[0].t, stage.data[2].t);
  assert.equal(state.ps[0].dope, false);
  assert.equal(canUndo(state), true);

  // Undo restores level 3
  const undone = undoLastAction(state);
  assert.equal(undone.ps[0].lvl, 3);

  // Drop to level 1, then penalize at level 1 MUST be a pure no-op (no timer reset, no undo snapshot)
  state = penalizePlayerLevel(state, stage.data, 'p1');
  assert.equal(state.ps[0].lvl, 1);
  assert.equal(state.ps[0].t, stage.data[1].t);

  const tickedAtLvl1 = {
    ...state,
    ps: state.ps.map((p) => (p.id === 'p1' ? { ...p, t: 42 } : p)),
  };
  const undoLenBefore = tickedAtLvl1.undoStack.length;
  const unchangedAtLvl1 = penalizePlayerLevel(tickedAtLvl1, stage.data, 'p1');
  assert.equal(unchangedAtLvl1, tickedAtLvl1);
  assert.equal(unchangedAtLvl1.ps[0].lvl, 1);
  assert.equal(unchangedAtLvl1.ps[0].t, 42);
  assert.equal(unchangedAtLvl1.undoStack.length, undoLenBefore);
  assert.equal(unchangedAtLvl1.ps[0].dope, false);

  // Never affects DNF / DOPÉ / finished players
  state = {
    ...state,
    ps: state.ps.map((p) => {
      if (p.id === 'p1') return { ...p, f: true, t: 100 };
      if (p.id === 'p2') return { ...p, dnf: true, t: 0, lvl: 4 };
      if (p.id === 'p3') return { ...p, dope: true, t: 0, lvl: 5 };
      return p;
    }),
  };
  assert.equal(penalizePlayerLevel(state, stage.data, 'p1'), state);
  assert.equal(penalizePlayerLevel(state, stage.data, 'p2'), state);
  assert.equal(penalizePlayerLevel(state, stage.data, 'p3'), state);

  // Pif Paf transfer / cancellation when penalized out of final level
  let pifState = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.99);
  for (let i = 0; i < 9; i++) {
    pifState = pressPlayer(pifState, 'p1', stage).state;
    pifState = pressPlayer(pifState, 'p2', stage).state;
  }
  assert.equal(pifState.spr, true);
  assert.equal(pifState.sprintActivatorId, 'p1');

  pifState = penalizePlayerLevel(pifState, stage.data, 'p1');
  assert.equal(pifState.ps[0].lvl, 9);
  assert.equal(pifState.spr, true);
  assert.equal(pifState.sprintActivatorId, 'p2');

  pifState = penalizePlayerLevel(pifState, stage.data, 'p2');
  assert.equal(pifState.ps[1].lvl, 9);
  assert.equal(pifState.spr, false);
  assert.equal(pifState.st, PIF_PAF_DURATION);
});

test('processCompanionAction enforces 5s cooldown, independent shared-phone bibs, and rejects invalid states', () => {
  let state = createInitialRaceState(mkPlayers(3), 'la_soif', stage, () => 0.99);
  const claims = {
    p1: 'dev_shared_phone',
    p2: 'dev_shared_phone',
    p3: 'dev_other_phone',
  };
  let lastAdvance = {};
  const t0 = 1_700_000_000_000;

  // ADVANCE on p1 succeeds
  let res = processCompanionAction(
    state,
    { id: 1, player_id: 'p1', device_id: 'dev_shared_phone', action_type: 'ADVANCE' },
    stage,
    { paused: false, nowMs: t0, lastAdvanceByPlayer: lastAdvance, claimedByDevice: claims }
  );
  assert.equal(res.accepted, true);
  assert.equal(res.status, 'applied');
  assert.equal(res.state.ps[0].lvl, 2);
  state = res.state;
  lastAdvance = res.lastAdvanceByPlayer;

  // Second ADVANCE on p1 after 2s -> REJECTED (cooldown)
  res = processCompanionAction(
    state,
    { id: 2, player_id: 'p1', device_id: 'dev_shared_phone', action_type: 'ADVANCE' },
    stage,
    { paused: false, nowMs: t0 + 2000, lastAdvanceByPlayer: lastAdvance, claimedByDevice: claims }
  );
  assert.equal(res.accepted, false);
  assert.equal(res.status, 'rejected');
  assert.match(res.reason, /cooldown/i);
  assert.equal(res.state.ps[0].lvl, 2);

  // ADVANCE on p2 from SAME shared phone after 2s -> ACCEPTED (cooldown is per player!)
  res = processCompanionAction(
    state,
    { id: 3, player_id: 'p2', device_id: 'dev_shared_phone', action_type: 'ADVANCE' },
    stage,
    { paused: false, nowMs: t0 + 2000, lastAdvanceByPlayer: lastAdvance, claimedByDevice: claims }
  );
  assert.equal(res.accepted, true);
  assert.equal(res.state.ps[1].lvl, 2);
  state = res.state;
  lastAdvance = res.lastAdvanceByPlayer;

  // ADVANCE on p1 after 5.1s -> ACCEPTED
  assert.equal(getRemainingCooldownMs(lastAdvance.p1, t0 + COMPANION_ADVANCE_COOLDOWN_MS + 100), 0);
  res = processCompanionAction(
    state,
    { id: 4, player_id: 'p1', device_id: 'dev_shared_phone', action_type: 'ADVANCE' },
    stage,
    {
      paused: false,
      nowMs: t0 + COMPANION_ADVANCE_COOLDOWN_MS + 100,
      lastAdvanceByPlayer: lastAdvance,
      claimedByDevice: claims,
    }
  );
  assert.equal(res.accepted, true);
  assert.equal(res.state.ps[0].lvl, 3);
  state = res.state;

  // Wrong device trying to control p3 -> REJECTED
  res = processCompanionAction(
    state,
    { id: 5, player_id: 'p3', device_id: 'dev_shared_phone', action_type: 'ADVANCE' },
    stage,
    { paused: false, nowMs: t0 + 10000, lastAdvanceByPlayer: lastAdvance, claimedByDevice: claims }
  );
  assert.equal(res.accepted, false);
  assert.equal(res.status, 'rejected');

  // Race paused -> REJECTED
  res = processCompanionAction(
    state,
    { id: 6, player_id: 'p1', device_id: 'dev_shared_phone', action_type: 'VOMI' },
    stage,
    { paused: true, nowMs: t0 + 10000, lastAdvanceByPlayer: lastAdvance, claimedByDevice: claims }
  );
  assert.equal(res.accepted, false);
  assert.match(res.reason, /pause/i);

  // VOMI on p1 while active -> ACCEPTED (3 -> 2)
  res = processCompanionAction(
    state,
    { id: 7, player_id: 'p1', device_id: 'dev_shared_phone', action_type: 'VOMI' },
    stage,
    { paused: false, nowMs: t0 + 10000, lastAdvanceByPlayer: lastAdvance, claimedByDevice: claims }
  );
  assert.equal(res.accepted, true);
  assert.equal(res.state.ps[0].lvl, 2);
  state = res.state;

  // DNF and DOPÉ players -> REJECTED for both ADVANCE and VOMI
  state = {
    ...state,
    ps: state.ps.map((p) => {
      if (p.id === 'p1') return { ...p, dnf: true, t: 0 };
      if (p.id === 'p2') return { ...p, dope: true, t: 0 };
      return p;
    }),
  };
  for (const [pid, actionType] of [
    ['p1', 'ADVANCE'],
    ['p1', 'VOMI'],
    ['p2', 'ADVANCE'],
    ['p2', 'VOMI'],
  ]) {
    const r = processCompanionAction(
      state,
      { id: `${pid}-${actionType}`, player_id: pid, device_id: 'dev_shared_phone', action_type: actionType },
      stage,
      { paused: false, nowMs: t0 + 20000, lastAdvanceByPlayer: {}, claimedByDevice: claims }
    );
    assert.equal(r.accepted, false);
    assert.equal(r.status, 'rejected');
  }
});

test('join URL, verified profile preselection, and companion log helpers work cleanly', () => {
  assert.equal(normalizeJoinCode('a1-2 345'), '1234');
  assert.equal(
    buildCompanionJoinUrl('https://l-tape.vercel.app/', 'race_abc123', '0742'),
    'https://l-tape.vercel.app/join/race_abc123?pin=0742'
  );

  const players = mkPlayers(3);
  assert.equal(findPreselectedPlayerId(players, { id: 42 }), 'p1');
  assert.equal(findPreselectedPlayerId(players, { id: 99 }), 'p2');
  assert.equal(findPreselectedPlayerId(players, { id: 777 }), null);
  assert.equal(findPreselectedPlayerId(players, null), null);

  let logs = [];
  for (let i = 1; i <= 7; i++) {
    logs = appendCompanionLog(logs, { id: i, playerName: `R${i}`, label: `+1` });
  }
  assert.equal(logs.length, MAX_COMPANION_LOG_ENTRIES);
  assert.equal(logs[0].id, 7);
  assert.equal(logs[4].id, 3);
});

test('generateQrMatrix produces structurally valid matrices with zero Reed-Solomon syndromes', () => {
  // Verify RS syndrome = 0 at alpha^0 .. alpha^(ecCount-1)
  const evalPoly = (coeffs, x) => {
    let y = 0;
    for (const c of coeffs) {
      y = gfMul(y, x) ^ c;
    }
    return y;
  };
  const gfPow2 = (exp) => {
    let val = 1;
    for (let i = 0; i < exp; i++) {
      val = gfMul(val, 2);
    }
    return val;
  };

  const sampleData = [0x40, 0xd2, 0x75, 0x47, 0x76, 0x17, 0x32, 0x06, 0x27, 0x26, 0x96, 0xc6, 0xc6, 0x96, 0x70, 0xec];
  const ec = computeRsBlock(sampleData, 10);
  assert.equal(ec.length, 10);
  const codeword = [...sampleData, ...ec];
  for (let i = 0; i < 10; i++) {
    assert.equal(evalPoly(codeword, gfPow2(i)), 0, `Non-zero syndrome for root alpha^${i}`);
  }

  // Test short URL & realistic long companion URL
  for (const url of [
    'https://l-tape.vercel.app/join/race_123456?pin=4821',
    'https://l-tape.vercel.app/join/race_550e8400-e29b-41d4-a716-446655440000?pin=0917',
  ]) {
    const qr = generateQrMatrix(url);
    assert.equal(qr.size, 17 + 4 * qr.version);
    assert.equal(qr.modules.length, qr.size);
    assert.equal(qr.modules[0].length, qr.size);

    // Check top-left, top-right, bottom-left finder centers are dark & surrounded by light ring
    const finderOrigins = [
      [0, 0],
      [0, qr.size - 7],
      [qr.size - 7, 0],
    ];
    for (const [top, left] of finderOrigins) {
      assert.equal(qr.modules[top][left], true);
      assert.equal(qr.modules[top + 3][left + 3], true);
      assert.equal(qr.modules[top + 1][left + 1], false);
      assert.equal(qr.modules[top + 6][left + 6], true);
    }

    // Dark module at (4*version + 9, 8)
    assert.equal(qr.modules[4 * qr.version + 9][8], true);

    // Timing pattern alternates starting dark at index 8
    for (let i = 8; i < qr.size - 8; i++) {
      assert.equal(qr.modules[6][i], i % 2 === 0);
      assert.equal(qr.modules[i][6], i % 2 === 0);
    }
  }
});

test('resolveCompanionActionVerdict and findReleasedPlayerIds handle applied, rejected, pending, and partial Host release', () => {
  const pending = resolveCompanionActionVerdict(
    { id: 10, status: 'pending', result_note: null },
    'Eddy'
  );
  assert.equal(pending.resolved, false);
  assert.equal(pending.releaseCooldown, false);
  assert.equal(pending.tone, 'info');

  const applied = resolveCompanionActionVerdict(
    { id: 11, status: 'applied', result_note: 'LVL 03 (+1)' },
    'Eddy'
  );
  assert.equal(applied.resolved, true);
  assert.equal(applied.accepted, true);
  assert.equal(applied.releaseCooldown, false);
  assert.equal(applied.tone, 'success');
  assert.match(applied.text, /VALIDÉ/);
  assert.match(applied.text, /Eddy/);

  const rejected = resolveCompanionActionVerdict(
    { id: 12, status: 'rejected', result_note: 'Course actuellement en pause.' },
    'Eddy'
  );
  assert.equal(rejected.resolved, true);
  assert.equal(rejected.accepted, false);
  assert.equal(rejected.releaseCooldown, true);
  assert.equal(rejected.tone, 'error');
  assert.match(rejected.text, /REFUSÉ/);
  assert.match(rejected.text, /pause/i);

  const rejectedDefault = resolveCompanionActionVerdict(
    { id: 13, status: 'rejected', result_note: '' },
    'Eddy'
  );
  assert.equal(rejectedDefault.releaseCooldown, true);
  assert.match(rejectedDefault.text, /REFUSÉ/);

  // Partial release on shared phone (p1 released by Host, p2 still owned)
  assert.deepEqual(findReleasedPlayerIds(['p1', 'p2'], ['p2']), ['p1']);
  // Full release
  assert.deepEqual(findReleasedPlayerIds(['p1'], []), ['p1']);
  // Added bib -> no release
  assert.deepEqual(findReleasedPlayerIds(['p1'], ['p1', 'p2']), []);
});
