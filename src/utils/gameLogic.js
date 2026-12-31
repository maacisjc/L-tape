// src/utils/gameLogic.js
import { secureRandom, generateSecureId } from './security.js';

export const PIF_PAF_DURATION = 600; // 10 minutes en secondes

export function getStageLength(stage) {
  const keys = Object.keys(stage?.heights || {});
  return keys.length > 0 ? keys.length : 20;
}

export function createInitialRaceState(
  players,
  stageKey,
  stage,
  randomFn = secureRandom,
  pifPafDuration = PIF_PAF_DURATION
) {
  const stageData = stage?.data || {};
  const stageLength = getStageLength(stage);
  const safePifPaf = Math.max(60, Math.min(3600, Math.floor(Number(pifPafDuration) || PIF_PAF_DURATION)));
  const minPuncture = Math.min(4, Math.max(2, stageLength - 2));
  const maxPuncture = Math.max(minPuncture, stageLength - 3);

  const ps = (players || []).map((p, i) => ({
    ...p,
    lvl: 1,
    t: stageData[1]?.t ?? 300,
    n: i + 1,
    f: false,
    dnf: false,
    dope: false,
    isPunctured: false,
    puncturedOnce: false,
    punctureLvl: Math.floor(randomFn() * (maxPuncture - minPuncture + 1)) + minPuncture,
  }));

  return {
    raceUid: generateSecureId('race'),
    stageKey,
    stageLength,
    pifPafDuration: safePifPaf,
    globalTimer: 0,
    ps,
    spr: false,
    st: safePifPaf,
    sprintActivatorId: null,
    isPifPafCompleted: false,
    pifPafPendingRanking: false,
    ravitoVisited: {},
    ravitoTriggered: {},
    ranking: [],
  };
}

export function getSurvivors(ps) {
  return (ps || []).filter((p) => !p.dnf && !p.dope);
}

export function isRaceOver(state) {
  const survivors = getSurvivors(state.ps);
  return state.ranking.length > 0 && state.ranking.length >= survivors.length;
}

export function areAllEliminated(state) {
  return state.ps.length > 0 && getSurvivors(state.ps).length === 0 && state.ranking.length === 0;
}

export function getPlayersAtPifPaf(state) {
  return state.ps.filter(
    (p) => p.lvl === state.stageLength && !p.dnf && !p.dope && !p.f
  );
}

function appendUniqueRanking(prevRanking, playersToAdd) {
  const existingIds = new Set(prevRanking.map((r) => r.id));
  const next = [...prevRanking];
  for (const p of playersToAdd) {
    if (p && !existingIds.has(p.id)) {
      existingIds.add(p.id);
      next.push(p);
    }
  }
  return next;
}

export function tickRaceState(state, deltaSec, stage) {
  const delta = Math.max(0, Math.floor(deltaSec));
  if (delta <= 0) return { state, events: [] };

  const events = [];
  const stageLength = state.stageLength || getStageLength(stage);
  const wasOver = isRaceOver(state);

  const nextPs = state.ps.map((x) => {
    if (x.dnf || x.dope) return x;
    if (x.f) {
      return x.t > 0 ? { ...x, t: Math.max(0, x.t - delta) } : x;
    }
    if (x.lvl === stageLength && state.spr && (state.st > 0 || state.pifPafPendingRanking)) {
      return x;
    }
    const nextT = x.t - delta;
    if (nextT <= 0) {
      return { ...x, dnf: true, t: 0 };
    }
    return { ...x, t: nextT };
  });

  let nextSt = state.st;
  let nextPending = state.pifPafPendingRanking;

  if (state.spr && state.st > 0) {
    nextSt = Math.max(0, state.st - delta);
    if (nextSt === 0) {
      nextPending = true;
      events.push({ type: 'OPEN_PIF_PAF' });
    }
  }

  const nextState = {
    ...state,
    globalTimer: state.globalTimer + delta,
    ps: nextPs,
    st: nextSt,
    pifPafPendingRanking: nextPending,
  };

  if (!wasOver && isRaceOver(nextState)) {
    events.push({ type: 'RACE_OVER' });
  }

  return { state: nextState, events };
}

export function pressPlayer(state, playerId, stage) {
  const stageData = stage?.data || {};
  const stageLength = state.stageLength || getStageLength(stage);
  const p = state.ps.find((x) => x.id === playerId);

  if (!p || p.f || p.dnf || p.dope) {
    return { state, events: [] };
  }

  const events = [];

  // Cas 1 : Le joueur est déjà au dernier niveau
  if (p.lvl === stageLength) {
    if (!state.isPifPafCompleted) {
      if (state.spr && state.st > 0) {
        return { state, events: [] };
      }
      if (state.pifPafPendingRanking) {
        return { state, events: [{ type: 'OPEN_PIF_PAF' }] };
      }
    }

    const finishedPlayer = {
      ...p,
      f: true,
      t: stageData[stageLength]?.t ?? 300,
      isPunctured: false,
    };
    const nextPs = state.ps.map((x) => (x.id === playerId ? finishedPlayer : x));
    const nextRanking = appendUniqueRanking(state.ranking, [finishedPlayer]);
    const nextState = {
      ...state,
      ps: nextPs,
      ranking: nextRanking,
    };

    events.push({
      type: 'PLAYER_FINISHED',
      player: finishedPlayer,
      isGameOver: isRaceOver(nextState),
    });

    return { state: nextState, events };
  }

  // Cas 2 : Le joueur passe au niveau suivant
  const n = p.lvl + 1;

  if (n === stageLength) {
    const updatedPlayer = {
      ...p,
      lvl: n,
      t: stageData[n]?.t ?? 300,
      isPunctured: false,
    };
    const nextPs = state.ps.map((x) => (x.id === playerId ? updatedPlayer : x));
    let nextSpr = state.spr;
    let nextSt = state.st;
    let nextActivator = state.sprintActivatorId;
    let nextPending = state.pifPafPendingRanking;

    if (!state.spr && !state.isPifPafCompleted) {
      nextSpr = true;
      nextSt = state.pifPafDuration || PIF_PAF_DURATION;
      nextActivator = playerId;
      nextPending = false;
      events.push({ type: 'SPRINT_ALERT', player: updatedPlayer });
    }

    return {
      state: {
        ...state,
        ps: nextPs,
        spr: nextSpr,
        st: nextSt,
        sprintActivatorId: nextActivator,
        pifPafPendingRanking: nextPending,
      },
      events,
    };
  }

  const hitPuncture = n === p.punctureLvl && !p.puncturedOnce;
  const updatedPlayer = {
    ...p,
    lvl: n,
    t: stageData[n]?.t ?? 300,
    isPunctured: hitPuncture,
    puncturedOnce: p.puncturedOnce || hitPuncture,
  };
  const nextPs = state.ps.map((x) => (x.id === playerId ? updatedPlayer : x));

  if (hitPuncture) {
    events.push({ type: 'PUNCTURE', player: updatedPlayer });
  }

  let nextRavitoVisited = state.ravitoVisited;
  let nextRavitoTriggered = state.ravitoTriggered;

  if (stageData[n]?.r) {
    const prevList = state.ravitoVisited[n] || [];
    const nextList = prevList.includes(playerId) ? prevList : [...prevList, playerId];
    nextRavitoVisited = { ...state.ravitoVisited, [n]: nextList };

    const aliveCount = getSurvivors(nextPs).length;
    const threshold = Math.min(3, Math.max(1, aliveCount));

    if (!state.ravitoTriggered[n] && nextList.length >= threshold) {
      nextRavitoTriggered = { ...state.ravitoTriggered, [n]: true };
      events.push({ type: 'RAVITO', level: n });
    }
  }

  return {
    state: {
      ...state,
      ps: nextPs,
      ravitoVisited: nextRavitoVisited,
      ravitoTriggered: nextRavitoTriggered,
    },
    events,
  };
}

export function vomiPlayer(state, playerId, stage) {
  const stageData = stage?.data || {};
  const stageLength = state.stageLength || getStageLength(stage);
  const p = state.ps.find((x) => x.id === playerId);

  if (!p || p.dnf || p.dope) {
    return { state, events: [] };
  }

  // Si le joueur a fini et que son temps post-arrivée est écoulé, il est validé définitivement
  if (p.f && p.t <= 0) {
    return { state, events: [] };
  }

  const events = [];
  const wasOver = isRaceOver(state);

  // Cas 1 : Vomi après avoir fini pendant le chrono post-arrivée -> Disqualifié (DOPÉ) + retiré du podium
  if (p.f) {
    const nextPs = state.ps.map((x) =>
      x.id === playerId ? { ...x, dope: true, f: false, t: 0, isPunctured: false } : x
    );
    const nextRanking = state.ranking.filter((r) => r.id !== playerId);
    const nextState = {
      ...state,
      ps: nextPs,
      ranking: nextRanking,
    };

    if (!wasOver && isRaceOver(nextState)) {
      events.push({ type: 'RACE_OVER' });
    }
    return { state: nextState, events };
  }

  // Cas 2 : En course, recule d'un niveau si lvl > 1
  if (p.lvl <= 1) {
    return { state, events: [] };
  }

  const prevLvl = p.lvl - 1;
  const nextPs = state.ps.map((x) =>
    x.id === playerId
      ? { ...x, lvl: prevLvl, t: stageData[prevLvl]?.t ?? 300, isPunctured: false }
      : x
  );

  let nextSpr = state.spr;
  let nextSt = state.st;
  let nextActivator = state.sprintActivatorId;
  let nextPending = state.pifPafPendingRanking;

  // Vérifier si quelqu'un est encore au dernier niveau pour le Pif Paf
  if (p.lvl === stageLength && state.spr && !state.isPifPafCompleted) {
    const remainingAtMax = nextPs.filter(
      (x) => !x.dnf && !x.dope && !x.f && x.lvl === stageLength
    );
    if (remainingAtMax.length === 0) {
      nextSpr = false;
      nextSt = state.pifPafDuration || PIF_PAF_DURATION;
      nextActivator = null;
      nextPending = false;
    } else if (state.sprintActivatorId === playerId) {
      nextActivator = remainingAtMax[0].id;
    }
  }

  return {
    state: {
      ...state,
      ps: nextPs,
      spr: nextSpr,
      st: nextSt,
      sprintActivatorId: nextActivator,
      pifPafPendingRanking: nextPending,
    },
    events,
  };
}

export function revivePlayer(state, playerId, stage) {
  const stageData = stage?.data || {};
  const p = state.ps.find((x) => x.id === playerId);
  if (!p || !p.dnf) return state;

  return {
    ...state,
    ps: state.ps.map((x) =>
      x.id === playerId ? { ...x, dnf: false, t: stageData[x.lvl]?.t ?? 300 } : x
    ),
  };
}

export function completePifPafRanking(state, orderedPlayers, stage) {
  const stageData = stage?.data || {};
  const stageLength = state.stageLength || getStageLength(stage);
  const rankedIds = new Set((orderedPlayers || []).map((p) => p.id));

  const nextPs = state.ps.map((x) =>
    rankedIds.has(x.id)
      ? { ...x, f: true, t: stageData[stageLength]?.t ?? 300, isPunctured: false }
      : x
  );

  // Conserver les objets joueurs mis à jour dans l'ordre du Pif Paf
  const orderedUpdated = (orderedPlayers || [])
    .map((p) => nextPs.find((x) => x.id === p.id))
    .filter(Boolean);

  const nextRanking = appendUniqueRanking(state.ranking, orderedUpdated);
  const nextState = {
    ...state,
    ps: nextPs,
    ranking: nextRanking,
    spr: false,
    st: state.pifPafDuration || PIF_PAF_DURATION,
    sprintActivatorId: null,
    pifPafPendingRanking: false,
    isPifPafCompleted: true,
  };

  return {
    state: nextState,
    isGameOver: isRaceOver(nextState),
  };
}

export function getPositions(playersArr, ranking = []) {
  const rankIndex = new Map(ranking.map((p, idx) => [p.id, idx]));
  const alive = (playersArr || []).filter((p) => !p.dnf && !p.dope);
  const sorted = [...alive].sort((a, b) => {
    const aFinished = a.f && rankIndex.has(a.id);
    const bFinished = b.f && rankIndex.has(b.id);
    if (aFinished && bFinished) return rankIndex.get(a.id) - rankIndex.get(b.id);
    if (aFinished) return -1;
    if (bFinished) return 1;
    if (b.lvl !== a.lvl) return b.lvl - a.lvl;
    return a.t - b.t;
  });
  const map = {};
  sorted.forEach((p, idx) => {
    map[p.id] = idx + 1;
  });
  return { map, total: sorted.length };
}

export function formatTime(sec) {
  const safe = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(safe / 60)}:${(safe % 60).toString().padStart(2, '0')}`;
}

export function formatGlobalTime(sec) {
  const safe = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}h ${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}
