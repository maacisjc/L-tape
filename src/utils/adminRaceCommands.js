// src/utils/adminRaceCommands.js
// Pure reducer applying remote Race Control commands from Admin to a live raceState.
import {
  PIF_PAF_DURATION,
  getStageLength,
  pressPlayer,
  vomiPlayer,
  revivePlayer,
  getPositions,
  isRaceOver,
} from './gameLogic.js';
import { MAX_TIMER_SECONDS } from './security.js';

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

/**
 * Applies a single remote admin command onto the live race state.
 * Returns { state, paused, events, note, forceAction }
 */
export function applyAdminRaceCommand(
  state,
  command,
  stage,
  { paused = false, pifPafDuration = PIF_PAF_DURATION } = {}
) {
  if (!state || !command || !command.command_type) {
    return { state, paused, events: [], note: 'Commande invalide', forceAction: null };
  }

  const stageData = stage?.data || {};
  const stageLength = state.stageLength || getStageLength(stage);
  const type = command.command_type;
  const payload = command.payload && typeof command.payload === 'object' ? command.payload : {};

  switch (type) {
    case 'PAUSE':
      return {
        state,
        paused: true,
        events: [{ type: 'ADMIN_NOTICE', message: 'Course mise en pause par la Direction de Course' }],
        note: 'Course mise en pause',
        forceAction: null,
      };

    case 'RESUME':
      return {
        state,
        paused: false,
        events: [{ type: 'ADMIN_NOTICE', message: 'Course relancée par la Direction de Course' }],
        note: 'Course relancée',
        forceAction: null,
      };

    case 'ADVANCE_PLAYER': {
      const playerId = payload.playerId;
      const res = pressPlayer(state, playerId, stage);
      return {
        state: res.state,
        paused,
        events: res.events,
        note: res.state === state ? 'Aucune progression possible' : 'Coureur avancé',
        forceAction: null,
      };
    }

    case 'REWIND_PLAYER': {
      const playerId = payload.playerId;
      const res = vomiPlayer(state, playerId, stage);
      return {
        state: res.state,
        paused,
        events: res.events,
        note: res.state === state ? 'Aucun recul possible' : 'Coureur reculé / pénalisé',
        forceAction: null,
      };
    }

    case 'SET_PLAYER_LEVEL': {
      const playerId = payload.playerId;
      const target = state.ps.find((p) => p.id === playerId);
      if (!target) {
        return { state, paused, events: [], note: 'Coureur introuvable', forceAction: null };
      }
      const nextLvl = clampInt(payload.level, 1, stageLength, target.lvl);
      const nextTimer = stageData[nextLvl]?.t ?? 300;
      const nextPs = state.ps.map((p) =>
        p.id === playerId
          ? {
              ...p,
              lvl: nextLvl,
              t: nextTimer,
              f: false,
              dnf: false,
              dope: false,
              isPunctured: false,
            }
          : p
      );
      const nextRanking = state.ranking.filter((r) => r.id !== playerId);

      let nextSpr = state.spr;
      let nextSt = state.st;
      let nextActivator = state.sprintActivatorId;
      let nextPending = state.pifPafPendingRanking;
      const events = [];

      if (nextLvl === stageLength && !state.spr && !state.isPifPafCompleted) {
        nextSpr = true;
        nextSt = pifPafDuration;
        nextActivator = playerId;
        nextPending = false;
        events.push({ type: 'SPRINT_ALERT', player: nextPs.find((p) => p.id === playerId) });
      } else if (nextLvl < stageLength && state.spr && !state.isPifPafCompleted) {
        const remainingAtMax = nextPs.filter(
          (x) => !x.dnf && !x.dope && !x.f && x.lvl === stageLength
        );
        if (remainingAtMax.length === 0) {
          nextSpr = false;
          nextSt = pifPafDuration;
          nextActivator = null;
          nextPending = false;
        }
      }

      return {
        state: {
          ...state,
          ps: nextPs,
          ranking: nextRanking,
          spr: nextSpr,
          st: nextSt,
          sprintActivatorId: nextActivator,
          pifPafPendingRanking: nextPending,
        },
        paused,
        events,
        note: `Niveau fixé à ${nextLvl}`,
        forceAction: null,
      };
    }

    case 'ADJUST_PLAYER_TIMER': {
      const playerId = payload.playerId;
      const target = state.ps.find((p) => p.id === playerId);
      if (!target) {
        return { state, paused, events: [], note: 'Coureur introuvable', forceAction: null };
      }
      let nextT = target.t;
      if (payload.seconds !== undefined && payload.seconds !== null) {
        nextT = clampInt(payload.seconds, 5, MAX_TIMER_SECONDS, target.t);
      } else if (payload.deltaSeconds !== undefined) {
        nextT = clampInt(target.t + Number(payload.deltaSeconds || 0), 5, MAX_TIMER_SECONDS, target.t);
      }
      const nextPs = state.ps.map((p) => (p.id === playerId ? { ...p, t: nextT } : p));
      return {
        state: { ...state, ps: nextPs },
        paused,
        events: [],
        note: `Chrono réglé à ${nextT}s`,
        forceAction: null,
      };
    }

    case 'SET_PLAYER_STATUS': {
      const playerId = payload.playerId;
      const desired = payload.status;
      const target = state.ps.find((p) => p.id === playerId);
      if (!target) {
        return { state, paused, events: [], note: 'Coureur introuvable', forceAction: null };
      }

      const wasOver = isRaceOver(state);
      let nextState = state;

      if (desired === 'active') {
        if (target.dnf) {
          nextState = revivePlayer(state, playerId, stage);
        } else {
          const nextPs = state.ps.map((p) =>
            p.id === playerId
              ? { ...p, dnf: false, dope: false, f: false, t: stageData[p.lvl]?.t ?? 300 }
              : p
          );
          nextState = {
            ...state,
            ps: nextPs,
            ranking: state.ranking.filter((r) => r.id !== playerId),
          };
        }
      } else if (desired === 'dnf') {
        const nextPs = state.ps.map((p) =>
          p.id === playerId ? { ...p, dnf: true, dope: false, f: false, t: 0, isPunctured: false } : p
        );
        nextState = {
          ...state,
          ps: nextPs,
          ranking: state.ranking.filter((r) => r.id !== playerId),
        };
      } else if (desired === 'dope') {
        const nextPs = state.ps.map((p) =>
          p.id === playerId ? { ...p, dope: true, dnf: false, f: false, t: 0, isPunctured: false } : p
        );
        nextState = {
          ...state,
          ps: nextPs,
          ranking: state.ranking.filter((r) => r.id !== playerId),
        };
      } else {
        return { state, paused, events: [], note: 'Statut inconnu', forceAction: null };
      }

      const events = [];
      if (!wasOver && isRaceOver(nextState)) {
        events.push({ type: 'RACE_OVER' });
      }
      return {
        state: nextState,
        paused,
        events,
        note: `Statut changé en ${desired}`,
        forceAction: null,
      };
    }

    case 'TRIGGER_PUNCTURE': {
      const playerId = payload.playerId;
      const target = state.ps.find((p) => p.id === playerId);
      if (!target || target.dnf || target.dope || target.f) {
        return { state, paused, events: [], note: 'Coureur non éligible à la crevaison', forceAction: null };
      }
      const updated = { ...target, isPunctured: true, puncturedOnce: true };
      const nextPs = state.ps.map((p) => (p.id === playerId ? updated : p));
      return {
        state: { ...state, ps: nextPs },
        paused,
        events: [{ type: 'PUNCTURE', player: updated }],
        note: `Crevaison déclenchée pour ${target.name}`,
        forceAction: null,
      };
    }

    case 'CLEAR_PUNCTURE': {
      const playerId = payload.playerId;
      const nextPs = state.ps.map((p) =>
        p.id === playerId ? { ...p, isPunctured: false } : p
      );
      return {
        state: { ...state, ps: nextPs },
        paused,
        events: [],
        note: 'Crevaison levée',
        forceAction: null,
      };
    }

    case 'TRIGGER_RAVITO': {
      const lvl = clampInt(payload.level, 1, stageLength, 1);
      return {
        state: {
          ...state,
          ravitoTriggered: { ...state.ravitoTriggered, [lvl]: true },
        },
        paused,
        events: [{ type: 'RAVITO', level: lvl }],
        note: `Ravito déclenché (LVL ${lvl})`,
        forceAction: null,
      };
    }

    case 'ADJUST_PIF_PAF': {
      const action = payload.action;
      if (action === 'start') {
        const leader = state.ps.find((p) => !p.dnf && !p.dope && !p.f);
        return {
          state: {
            ...state,
            spr: true,
            st: clampInt(payload.seconds, 30, 3600, pifPafDuration),
            pifPafPendingRanking: false,
            isPifPafCompleted: false,
            sprintActivatorId: state.sprintActivatorId || leader?.id || null,
          },
          paused,
          events: leader ? [{ type: 'SPRINT_ALERT', player: leader }] : [],
          note: 'Sprint Pif Paf lancé',
          forceAction: null,
        };
      }
      if (action === 'end_now') {
        return {
          state: {
            ...state,
            spr: true,
            st: 0,
            pifPafPendingRanking: true,
          },
          paused,
          events: [{ type: 'OPEN_PIF_PAF' }],
          note: 'Classement Pif Paf ouvert immédiatement',
          forceAction: null,
        };
      }
      if (action === 'add_time') {
        const delta = Number(payload.seconds || 60);
        const nextSt = clampInt(state.st + delta, 5, 3600, pifPafDuration);
        return {
          state: { ...state, st: nextSt },
          paused,
          events: [],
          note: `Chrono Pif Paf réglé à ${nextSt}s`,
          forceAction: null,
        };
      }
      if (action === 'reset') {
        return {
          state: {
            ...state,
            spr: false,
            st: pifPafDuration,
            pifPafPendingRanking: false,
            sprintActivatorId: null,
          },
          paused,
          events: [],
          note: 'Pif Paf réinitialisé',
          forceAction: null,
        };
      }
      return { state, paused, events: [], note: 'Action Pif Paf inconnue', forceAction: null };
    }

    case 'ANNOUNCEMENT': {
      const message = typeof payload.message === 'string' ? payload.message.trim().slice(0, 200) : '';
      const tone = ['yellow', 'red', 'cyan', 'green'].includes(payload.tone) ? payload.tone : 'yellow';
      return {
        state,
        paused,
        events: [{ type: 'ADMIN_ANNOUNCEMENT', message, tone }],
        note: message ? 'Annonce diffusée' : 'Annonce effacée',
        forceAction: null,
      };
    }

    case 'FORCE_FINISH': {
      // Rank all remaining non-eliminated riders by their current live position
      const rankRemaining = payload.rankRemaining !== false;
      const existingIds = new Set(state.ranking.map((r) => r.id));
      const { map: posMap } = getPositions(state.ps, state.ranking);
      const remainingActive = state.ps
        .filter((p) => !p.dnf && !p.dope && !existingIds.has(p.id))
        .sort((a, b) => (posMap[a.id] || 999) - (posMap[b.id] || 999));

      let nextPs;
      let nextRanking;

      if (rankRemaining) {
        const promoted = remainingActive.map((p) => ({ ...p, f: true, t: 0, isPunctured: false }));
        const promotedMap = new Map(promoted.map((p) => [p.id, p]));
        nextPs = state.ps.map((p) => promotedMap.get(p.id) || p);
        nextRanking = [...state.ranking, ...promoted];
      } else {
        const remainingIds = new Set(remainingActive.map((p) => p.id));
        nextPs = state.ps.map((p) =>
          remainingIds.has(p.id) ? { ...p, dnf: true, f: false, t: 0, isPunctured: false } : p
        );
        nextRanking = state.ranking;
      }

      const nextState = {
        ...state,
        ps: nextPs,
        ranking: nextRanking,
        spr: false,
        pifPafPendingRanking: false,
        isPifPafCompleted: true,
      };

      return {
        state: nextState,
        paused: false,
        events: [{ type: 'RACE_OVER' }],
        note: 'Course terminée par la Direction de Course',
        forceAction: 'FORCE_FINISH',
      };
    }

    case 'FORCE_ABORT':
      return {
        state,
        paused: true,
        events: [],
        note: 'Course interrompue par la Direction de Course',
        forceAction: 'FORCE_ABORT',
      };

    default:
      return { state, paused, events: [], note: `Commande non reconnue: ${type}`, forceAction: null };
  }
}
