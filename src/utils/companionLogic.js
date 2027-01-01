// src/utils/companionLogic.js
// Pure ESM helpers for QR Companion mode: join URL/PIN validation,
// verified profile pre-selection, anti-spam cooldown, action reducer, and live log.
// IMPORTANT: Zero React Native, Expo, AsyncStorage, or Supabase imports.
import { pressPlayer, vomiPlayer } from './gameLogic.js';

export const COMPANION_ADVANCE_COOLDOWN_MS = 5000;
export const MAX_COMPANION_LOG_ENTRIES = 5;

const JOIN_CODE_RE = /^[0-9]{4}$/;

export function normalizeJoinCode(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  return String(raw).replace(/\D/g, '').slice(0, 4);
}

export function isValidJoinCode(code) {
  return typeof code === 'string' && JOIN_CODE_RE.test(code.trim());
}

export function buildCompanionJoinUrl(origin, raceUid, joinCode) {
  const safeOrigin = String(origin || '').trim().replace(/\/+$/, '');
  const safeUid = encodeURIComponent(String(raceUid || '').trim());
  const safePin = encodeURIComponent(normalizeJoinCode(joinCode));
  if (!safeOrigin || !safeUid) return '';
  return safePin
    ? `${safeOrigin}/join/${safeUid}?pin=${safePin}`
    : `${safeOrigin}/join/${safeUid}`;
}

/**
 * Returns the local rider ID whose profileId matches the signed-in verified profile,
 * so CompanionScreen can automatically pre-select their bib on open.
 */
export function findPreselectedPlayerId(players = [], linkedProfile = null) {
  const targetProfileId = Number(linkedProfile?.id);
  if (!Number.isSafeInteger(targetProfileId) || targetProfileId <= 0) return null;
  if (!Array.isArray(players)) return null;
  const matched = players.find((p) => Number(p?.profileId) === targetProfileId);
  return matched?.id || null;
}

export function getRemainingCooldownMs(
  lastActionAtMs,
  nowMs = Date.now(),
  cooldownMs = COMPANION_ADVANCE_COOLDOWN_MS
) {
  const last = Number(lastActionAtMs);
  if (!Number.isFinite(last) || last <= 0) return 0;
  const elapsed = nowMs - last;
  if (elapsed >= cooldownMs) return 0;
  return Math.max(0, Math.ceil(cooldownMs - elapsed));
}

export function formatClockTime(timestampMs = Date.now()) {
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function appendCompanionLog(prevLogs = [], entry, maxEntries = MAX_COMPANION_LOG_ENTRIES) {
  if (!entry || typeof entry !== 'object') {
    return Array.isArray(prevLogs) ? prevLogs.slice(0, maxEntries) : [];
  }
  const list = Array.isArray(prevLogs) ? prevLogs : [];
  return [entry, ...list].slice(0, Math.max(1, maxEntries));
}

/**
 * Translates an updated `live_companion_actions` row into UI feedback & cooldown behavior
 * on the companion phone.
 */
export function resolveCompanionActionVerdict(actionRow, playerName = '') {
  if (!actionRow || typeof actionRow !== 'object') {
    return {
      resolved: false,
      accepted: false,
      releaseCooldown: false,
      tone: 'info',
      text: 'Envoi en cours…',
    };
  }

  const note = typeof actionRow.result_note === 'string' ? actionRow.result_note.trim() : '';
  const namePrefix = playerName ? `${playerName} • ` : '';

  if (actionRow.status === 'applied') {
    return {
      resolved: true,
      accepted: true,
      releaseCooldown: false,
      tone: 'success',
      text: note ? `✓ VALIDÉ • ${namePrefix}${note}` : `✓ VALIDÉ${playerName ? ` (${playerName})` : ''}`,
    };
  }

  if (actionRow.status === 'rejected') {
    return {
      resolved: true,
      accepted: false,
      releaseCooldown: true,
      tone: 'error',
      text: `⚠ REFUSÉ : ${note || 'Action refusée par l’hôte.'}`,
    };
  }

  return {
    resolved: false,
    accepted: false,
    releaseCooldown: false,
    tone: 'info',
    text: 'Envoi en cours…',
  };
}

/**
 * Returns the list of player IDs that were previously claimed by this phone
 * and are no longer in the latest claims snapshot (e.g. released by the Host).
 */
export function findReleasedPlayerIds(prevClaimedIds = [], nextClaimedIds = []) {
  if (!Array.isArray(prevClaimedIds) || prevClaimedIds.length === 0) return [];
  const nextSet = new Set(Array.isArray(nextClaimedIds) ? nextClaimedIds : []);
  return prevClaimedIds.filter((id) => !nextSet.has(id));
}

/**
 * Validates and applies a single companion phone action onto the live Host race state.
 * Enforces:
 *   - race not paused
 *   - valid action_type ('ADVANCE' | 'VOMI')
 *   - bib claim ownership (when claimedByDevice map is provided)
 *   - rejects DNF / DOPÉ / finished players (or validated post-finish for VOMI)
 *   - 5-second anti-spam cooldown per player on ADVANCE
 */
export function processCompanionAction(
  state,
  action,
  stage,
  {
    paused = false,
    nowMs = Date.now(),
    lastAdvanceByPlayer = {},
    claimedByDevice = null,
    cooldownMs = COMPANION_ADVANCE_COOLDOWN_MS,
  } = {}
) {
  const safeLast = lastAdvanceByPlayer && typeof lastAdvanceByPlayer === 'object'
    ? lastAdvanceByPlayer
    : {};

  const reject = (reason, player = null, actionType = action?.action_type || 'ACTION') => ({
    accepted: false,
    status: 'rejected',
    reason,
    state,
    events: [],
    lastAdvanceByPlayer: safeLast,
    logEntry: player
      ? {
          id: action?.id ?? `${nowMs}-${player.id}`,
          time: formatClockTime(nowMs),
          playerName: player.name,
          actionType,
          label: actionType === 'VOMI' ? 'VOMI (refusé)' : '+1 LVL (refusé)',
          accepted: false,
          reason,
        }
      : null,
  });

  if (!state || !action || !stage) {
    return reject('Action ou état invalide.');
  }

  const actionType = action.action_type;
  const playerId = action.player_id;
  const deviceId = action.device_id;

  if (actionType !== 'ADVANCE' && actionType !== 'VOMI') {
    return reject(`Type d'action non reconnu : ${String(actionType)}`);
  }

  const player = (state.ps || []).find((p) => p.id === playerId);
  if (!player) {
    return reject('Coureur introuvable dans la course.');
  }

  if (claimedByDevice && typeof claimedByDevice === 'object') {
    const owner = claimedByDevice[playerId];
    if (!owner || (deviceId && owner !== deviceId)) {
      return reject('Ce dossard n’est pas attribué à cet appareil.', player, actionType);
    }
  }

  if (paused) {
    return reject('Course actuellement en pause.', player, actionType);
  }

  if (player.dnf) {
    return reject('Action refusée : coureur DNF (éliminé).', player, actionType);
  }

  if (player.dope) {
    return reject('Action refusée : coureur DOPÉ (disqualifié).', player, actionType);
  }

  if (actionType === 'ADVANCE') {
    if (player.f) {
      return reject('Action refusée : coureur déjà arrivé.', player, actionType);
    }

    const remainingMs = getRemainingCooldownMs(safeLast[playerId], nowMs, cooldownMs);
    if (remainingMs > 0) {
      const waitSec = Math.ceil(remainingMs / 1000);
      return reject(`Cooldown anti-spam actif (${waitSec}s).`, player, actionType);
    }

    const { state: nextState, events } = pressPlayer(state, playerId, stage);
    if (nextState === state) {
      return reject(
        state.spr && !state.isPifPafCompleted
          ? 'En attente du classement Pif Paf.'
          : 'Progression impossible pour le moment.',
        player,
        actionType
      );
    }

    const updatedPlayer = nextState.ps.find((p) => p.id === playerId);
    const nextLast = { ...safeLast, [playerId]: nowMs };
    const label = updatedPlayer?.f
      ? 'ARRIVÉE ✓'
      : `LVL ${String(updatedPlayer?.lvl ?? player.lvl).padStart(2, '0')} (+1)`;

    return {
      accepted: true,
      status: 'applied',
      reason: label,
      state: nextState,
      events,
      lastAdvanceByPlayer: nextLast,
      logEntry: {
        id: action.id ?? `${nowMs}-${playerId}`,
        time: formatClockTime(nowMs),
        playerName: player.name,
        actionType,
        label,
        accepted: true,
        reason: null,
      },
    };
  }

  // VOMI
  if (player.f && player.t <= 0) {
    return reject('Arrivée déjà validée définitivement.', player, actionType);
  }
  if (!player.f && player.lvl <= 1) {
    return reject('Déjà au niveau 1.', player, actionType);
  }

  const { state: nextState, events } = vomiPlayer(state, playerId, stage);
  if (nextState === state) {
    return reject('Pénalité Vomi impossible.', player, actionType);
  }

  const updatedPlayer = nextState.ps.find((p) => p.id === playerId);
  const label = updatedPlayer?.dope
    ? '🤮 DOPÉ (DISQ)'
    : `🤮 LVL ${String(updatedPlayer?.lvl ?? player.lvl).padStart(2, '0')}`;

  return {
    accepted: true,
    status: 'applied',
    reason: label,
    state: nextState,
    events,
    lastAdvanceByPlayer: safeLast,
    logEntry: {
      id: action.id ?? `${nowMs}-${playerId}`,
      time: formatClockTime(nowMs),
      playerName: player.name,
      actionType,
      label,
      accepted: true,
      reason: null,
    },
  };
}
