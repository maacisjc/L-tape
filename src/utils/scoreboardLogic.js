// src/utils/scoreboardLogic.js
// Pure business logic for points calculation, race payloads, and leaderboard aggregation.
import { sanitizePlayerName } from './security.js';

export const POINTS_BY_RANK = {
  1: 10,
  2: 6,
  3: 4,
  4: 3,
  5: 2,
};

/**
 * Computes Classics Series points for a race result.
 * Uses optional custom pointsByRank from game_settings, falling back to POINTS_BY_RANK.
 * 1st: 10, 2nd: 6, 3rd: 4, 4th: 3, 5th: 2, 6th+: 1, DNF/DOPÉ: 0.
 */
export function computeResultPoints({ status, rank }, pointsByRank = null) {
  if (status !== 'finished') return 0;
  const r = Number(rank);
  if (!Number.isInteger(r) || r < 1) return 0;
  if (pointsByRank && typeof pointsByRank === 'object') {
    const specific = pointsByRank[String(r)] ?? pointsByRank[r];
    if (Number.isFinite(Number(specific))) return Math.max(0, Math.floor(Number(specific)));
    const fallback = pointsByRank.default;
    if (Number.isFinite(Number(fallback))) return Math.max(0, Math.floor(Number(fallback)));
  }
  return POINTS_BY_RANK[r] ?? 1;
}

/**
 * Normalizes a player name for case-insensitive matching.
 */
export function normalizeProfileName(name) {
  return sanitizePlayerName(name).toLowerCase();
}

/**
 * Builds the normalized list of race result entries from Podium / GameScreen data.
 */
export function buildRaceResultRows({ ranking = [], eliminated = [], allPlayers = [], pointsByRank = null }) {
  const playerById = new Map((allPlayers || []).map((p) => [p.id, p]));
  const rows = [];
  const seenIds = new Set();

  (ranking || []).forEach((player, idx) => {
    if (!player || seenIds.has(player.id)) return;
    seenIds.add(player.id);
    const full = playerById.get(player.id) || player;
    const rank = idx + 1;
    const name = sanitizePlayerName(full.name || player.name) || 'Coureur';
    rows.push({
      localId: player.id,
      profileId: Number.isInteger(Number(full.profileId)) && Number(full.profileId) > 0
        ? Number(full.profileId)
        : null,
      playerName: name,
      photo: full.photo || player.photo || null,
      rank,
      status: 'finished',
      levelReached: Math.max(1, Math.min(30, Math.floor(Number(full.lvl) || 1))),
      points: computeResultPoints({ status: 'finished', rank }, pointsByRank),
    });
  });

  (eliminated || []).forEach((player) => {
    if (!player || seenIds.has(player.id)) return;
    seenIds.add(player.id);
    const full = playerById.get(player.id) || player;
    const status = full.dope || player.dope ? 'dope' : 'dnf';
    const name = sanitizePlayerName(full.name || player.name) || 'Coureur';
    rows.push({
      localId: player.id,
      profileId: Number.isInteger(Number(full.profileId)) && Number(full.profileId) > 0
        ? Number(full.profileId)
        : null,
      playerName: name,
      photo: full.photo || player.photo || null,
      rank: null,
      status,
      levelReached: Math.max(1, Math.min(30, Math.floor(Number(full.lvl) || 1))),
      points: 0,
    });
  });

  // Include any remaining players from allPlayers if neither in ranking nor eliminated
  (allPlayers || []).forEach((player) => {
    if (!player || seenIds.has(player.id)) return;
    seenIds.add(player.id);
    const status = player.dope ? 'dope' : 'dnf';
    const name = sanitizePlayerName(player.name) || 'Coureur';
    rows.push({
      localId: player.id,
      profileId: Number.isInteger(Number(player.profileId)) && Number(player.profileId) > 0
        ? Number(player.profileId)
        : null,
      playerName: name,
      photo: player.photo || null,
      rank: null,
      status,
      levelReached: Math.max(1, Math.min(30, Math.floor(Number(player.lvl) || 1))),
      points: 0,
    });
  });

  return rows;
}

/**
 * Filters races by stageId ('all' returns everything).
 */
export function filterRacesByStage(races = [], stageFilter = 'all') {
  if (!Array.isArray(races)) return [];
  if (!stageFilter || stageFilter === 'all') return races;
  return races.filter((race) => race && race.stage_id === stageFilter);
}

/**
 * Aggregates player standings across all races (or a single stage).
 * Uses latest profile name/avatar when a profileId matches.
 */
export function aggregateLeaderboard(races = [], profiles = [], stageFilter = 'all') {
  const filteredRaces = filterRacesByStage(races, stageFilter);
  const profileById = new Map((profiles || []).map((p) => [p.id, p]));
  const statsByKey = new Map();

  for (const race of filteredRaces) {
    const results = Array.isArray(race.race_results) ? race.race_results : [];
    for (const res of results) {
      const profile = res.profile_id ? profileById.get(res.profile_id) : null;
      const key = res.profile_id
        ? `profile:${res.profile_id}`
        : `name:${normalizeProfileName(res.player_name)}`;

      let entry = statsByKey.get(key);
      if (!entry) {
        entry = {
          key,
          profileId: res.profile_id || null,
          name: profile?.name || res.player_name || 'Coureur',
          avatarUrl: profile?.avatar_url ?? res.avatar_url ?? null,
          points: 0,
          wins: 0,
          podiums: 0,
          racesPlayed: 0,
          finishedCount: 0,
          dnfCount: 0,
          dopeCount: 0,
          bestRank: null,
          byStage: {},
        };
        statsByKey.set(key, entry);
      }

      const pts = Number.isFinite(Number(res.points))
        ? Number(res.points)
        : computeResultPoints({ status: res.status, rank: res.rank });

      entry.racesPlayed += 1;
      entry.points += pts;

      const stageId = race.stage_id;
      if (!entry.byStage[stageId]) {
        entry.byStage[stageId] = {
          stageId,
          racesPlayed: 0,
          wins: 0,
          podiums: 0,
          points: 0,
          bestRank: null,
          finishedCount: 0,
        };
      }
      const st = entry.byStage[stageId];
      st.racesPlayed += 1;
      st.points += pts;

      if (res.status === 'finished') {
        entry.finishedCount += 1;
        st.finishedCount += 1;
        const r = Number(res.rank);
        if (Number.isInteger(r) && r >= 1) {
          if (r === 1) {
            entry.wins += 1;
            st.wins += 1;
          }
          if (r <= 3) {
            entry.podiums += 1;
            st.podiums += 1;
          }
          if (entry.bestRank === null || r < entry.bestRank) {
            entry.bestRank = r;
          }
          if (st.bestRank === null || r < st.bestRank) {
            st.bestRank = r;
          }
        }
      } else if (res.status === 'dope') {
        entry.dopeCount += 1;
      } else {
        entry.dnfCount += 1;
      }
    }
  }

  return Array.from(statsByKey.values()).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.podiums !== a.podiums) return b.podiums - a.podiums;
    if (b.finishedCount !== a.finishedCount) return b.finishedCount - a.finishedCount;
    const rankA = a.bestRank ?? 999;
    const rankB = b.bestRank ?? 999;
    if (rankA !== rankB) return rankA - rankB;
    return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  });
}

/**
 * Formats an ISO timestamp into a concise French display label.
 */
export function formatRaceDate(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

/**
 * Pure idempotent orchestration for saving a completed race and its results.
 * Recovers cleanly from a partial network failure where `races` was inserted
 * on a previous attempt while `race_results` remained empty (count === 0).
 */
export async function persistRaceIdempotently({
  findExistingRace,
  countRaceResults,
  resolveResultRows,
  insertRace,
  insertRaceResults,
}) {
  const existingRace = await findExistingRace();
  if (existingRace?.id) {
    const existingCount = Number(await countRaceResults(existingRace.id)) || 0;
    if (existingCount > 0) {
      return {
        saved: true,
        alreadySaved: true,
        recoveredResults: false,
        raceId: existingRace.id,
        error: null,
      };
    }

    const resolvedRows = await resolveResultRows();
    await insertRaceResults(existingRace.id, resolvedRows);
    return {
      saved: true,
      alreadySaved: false,
      recoveredResults: true,
      raceId: existingRace.id,
      error: null,
    };
  }

  const resolvedRows = await resolveResultRows();
  const raceInsert = await insertRace(resolvedRows);

  if (raceInsert?.duplicate) {
    const collidedRace = await findExistingRace();
    if (collidedRace?.id) {
      const existingCount = Number(await countRaceResults(collidedRace.id)) || 0;
      if (existingCount === 0) {
        await insertRaceResults(collidedRace.id, resolvedRows);
        return {
          saved: true,
          alreadySaved: false,
          recoveredResults: true,
          raceId: collidedRace.id,
          error: null,
        };
      }
      return {
        saved: true,
        alreadySaved: true,
        recoveredResults: false,
        raceId: collidedRace.id,
        error: null,
      };
    }
    return {
      saved: true,
      alreadySaved: true,
      recoveredResults: false,
      raceId: null,
      error: null,
    };
  }

  await insertRaceResults(raceInsert.raceId, resolvedRows);
  return {
    saved: true,
    alreadySaved: false,
    recoveredResults: false,
    raceId: raceInsert.raceId,
    error: null,
  };
}
