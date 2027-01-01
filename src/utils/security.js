// src/utils/security.js

export const MAX_PLAYERS = 14;
export const MAX_NAME_LENGTH = 24;
export const MAX_ID_LENGTH = 64;
export const MAX_STORAGE_BYTES = 2_500_000; // 2.5 MB hard ceiling on stored JSON
export const MAX_PHOTO_DATA_URI_LENGTH = 220_000; // ~165 KB binary after base64 overhead
export const MAX_TIMER_SECONDS = 86_400; // 24h per-level ceiling
export const MAX_GLOBAL_TIMER_SECONDS = 86_400 * 7; // 7 days ceiling

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Control characters (C0, DEL, C1) + Unicode bidirectional spoofing & zero-width chars
const UNSAFE_NAME_CHARS_RE =
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

// Strict safe data URI regex: ONLY raster images (jpeg/png/webp), NEVER svg+xml or html
const SAFE_DATA_IMAGE_RE =
  /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

// Safe native local file/media schemes (no path traversal)
const SAFE_NATIVE_URI_RE = /^(file|content|ph|assets-library):\/\/[^\s\u0000-\u001F]+$/i;

// Safe same-session browser blob URLs (never javascript: or external http(s):)
const SAFE_BLOB_URI_RE = /^blob:(https?:\/\/[^\s/]+|null)\/[A-Za-z0-9-]+$/i;

// Safe Supabase Storage public avatar URL (strictly scoped to the configured project bucket)
function isSafeSupabaseAvatarUrl(trimmed) {
  const configuredBase = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const allowedOrigin = configuredBase || 'https://ucqglcxhelctptcbivfg.supabase.co';
  const expectedPrefix = `${allowedOrigin}/storage/v1/object/public/avatars/`;
  if (!trimmed.startsWith(expectedPrefix)) return false;
  if (trimmed.length > 500 || trimmed.includes('..')) return false;
  const pathPart = trimmed.slice(expectedPrefix.length);
  return /^[A-Za-z0-9._/-]+(?:\?t=[0-9]+)?$/.test(pathPart);
}

export function hasOwn(obj, key) {
  return Boolean(obj) && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Cryptographically strong [0, 1) float when Web Crypto is available,
 * with clean fallback to Math.random().
 */
export function secureRandom() {
  try {
    const cryptoObj = globalThis?.crypto;
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      cryptoObj.getRandomValues(buf);
      return buf[0] / 4294967296;
    }
  } catch {
    // Fallback below
  }
  return Math.random();
}

/**
 * Generates an unpredictable player/session identifier.
 */
export function generateSecureId(prefix = 'p') {
  try {
    const cryptoObj = globalThis?.crypto;
    if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
      return `${prefix}_${cryptoObj.randomUUID()}`;
    }
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      const bytes = new Uint8Array(12);
      cryptoObj.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${prefix}_${hex}`;
    }
  } catch {
    // Fallback below
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Parses JSON safely: enforces size bounds and strips prototype-pollution keys.
 */
export function safeJsonParse(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_STORAGE_BYTES) {
    return null;
  }
  try {
    return JSON.parse(raw, (key, value) => {
      if (DANGEROUS_KEYS.has(key)) {
        return undefined;
      }
      return value;
    });
  } catch {
    return null;
  }
}

/**
 * Strips control/bidi-spoofing characters, collapses whitespace, and caps length.
 */
export function sanitizePlayerName(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(UNSAFE_NAME_CHARS_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
}

/**
 * Sanitizes an identifier to safe printable characters and bounded length.
 */
export function sanitizeId(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, MAX_ID_LENGTH);
  return cleaned;
}

/**
 * Strict allowlist for player portrait URIs.
 * Blocks javascript:, data:image/svg+xml, remote http(s) tracking URLs, and oversized payloads.
 */
export function isSafeImageUri(uri) {
  if (typeof uri !== 'string') return false;
  const trimmed = uri.trim();
  if (!trimmed || trimmed.length > MAX_PHOTO_DATA_URI_LENGTH) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;

  if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return true;
  }
  if (SAFE_BLOB_URI_RE.test(trimmed)) {
    return true;
  }
  if (SAFE_NATIVE_URI_RE.test(trimmed)) {
    // Reject path traversal attempts in file:// URIs
    if (trimmed.includes('..')) return false;
    return true;
  }
  if (isSafeSupabaseAvatarUrl(trimmed)) {
    return true;
  }
  return false;
}

export function sanitizePhotoUri(uri) {
  return isSafeImageUri(uri) ? uri.trim() : null;
}

function clampInt(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(num)));
}

export function sanitizeProfileId(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

/**
 * Sanitizes a single player profile for the startlist.
 */
export function sanitizePlayer(raw, fallbackIndex = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const name = sanitizePlayerName(raw.name);
  if (!name) return null;

  const id = sanitizeId(raw.id) || generateSecureId(`p${fallbackIndex + 1}`);
  const photo = sanitizePhotoUri(raw.photo);
  const profileId = sanitizeProfileId(raw.profileId);

  return profileId !== null ? { id, name, photo, profileId } : { id, name, photo };
}

/**
 * Sanitizes and deduplicates a player list (max MAX_PLAYERS).
 */
export function sanitizePlayersList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const result = [];

  for (let i = 0; i < rawList.length && result.length < MAX_PLAYERS; i++) {
    const clean = sanitizePlayer(rawList[i], i);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    result.push(clean);
  }

  return result;
}

/**
 * Validates and sanitizes a restored race state against known stages.
 * Returns null if the state is invalid or references an unknown stage.
 */
export function sanitizeRaceState(rawState, stagesMap) {
  if (!rawState || typeof rawState !== 'object') return null;

  const stageKey = typeof rawState.stageKey === 'string' ? rawState.stageKey.trim() : '';
  if (!stageKey || !hasOwn(stagesMap, stageKey)) {
    return null;
  }

  const stage = stagesMap[stageKey];
  const heightKeys = Object.keys(stage?.heights || {});
  const stageLength = heightKeys.length > 0 ? heightKeys.length : 20;

  if (!Array.isArray(rawState.ps) || rawState.ps.length === 0) {
    return null;
  }

  const seenIds = new Set();
  const cleanPs = [];

  for (let i = 0; i < rawState.ps.length && cleanPs.length < MAX_PLAYERS; i++) {
    const rawP = rawState.ps[i];
    const base = sanitizePlayer(rawP, i);
    if (!base || seenIds.has(base.id)) continue;
    seenIds.add(base.id);

    const lvl = clampInt(rawP.lvl, 1, stageLength, 1);
    const defaultT = stage?.data?.[lvl]?.t ?? 300;

    cleanPs.push({
      id: base.id,
      ...(base.profileId ? { profileId: base.profileId } : {}),
      name: base.name,
      photo: base.photo,
      lvl,
      t: clampInt(rawP.t, 0, MAX_TIMER_SECONDS, defaultT),
      n: clampInt(rawP.n, 1, MAX_PLAYERS, cleanPs.length + 1),
      f: Boolean(rawP.f),
      dnf: Boolean(rawP.dnf),
      dope: Boolean(rawP.dope),
      isPunctured: Boolean(rawP.isPunctured),
      puncturedOnce: Boolean(rawP.puncturedOnce),
      revivesUsed: clampInt(rawP.revivesUsed, 0, 10, 0),
      punctureLvl: clampInt(rawP.punctureLvl, 1, stageLength, Math.min(4, stageLength)),
    });
  }

  if (cleanPs.length === 0) return null;

  const playerById = new Map(cleanPs.map((p) => [p.id, p]));

  // Sanitize ranking: only keep players present in ps, deduplicated
  const cleanRanking = [];
  const rankedIds = new Set();
  if (Array.isArray(rawState.ranking)) {
    for (const r of rawState.ranking) {
      const rId = sanitizeId(r?.id);
      if (rId && playerById.has(rId) && !rankedIds.has(rId)) {
        rankedIds.add(rId);
        cleanRanking.push(playerById.get(rId));
      }
    }
  }

  // Sanitize ravito maps using clean objects and numeric level keys only
  const cleanRavitoVisited = {};
  if (rawState.ravitoVisited && typeof rawState.ravitoVisited === 'object') {
    for (let lvl = 1; lvl <= stageLength; lvl++) {
      const key = String(lvl);
      if (hasOwn(rawState.ravitoVisited, key) && Array.isArray(rawState.ravitoVisited[key])) {
        const validVisitors = Array.from(
          new Set(
            rawState.ravitoVisited[key]
              .map((id) => sanitizeId(id))
              .filter((id) => id && playerById.has(id))
          )
        );
        if (validVisitors.length > 0) {
          cleanRavitoVisited[lvl] = validVisitors;
        }
      }
    }
  }

  const cleanRavitoTriggered = {};
  if (rawState.ravitoTriggered && typeof rawState.ravitoTriggered === 'object') {
    for (let lvl = 1; lvl <= stageLength; lvl++) {
      const key = String(lvl);
      if (hasOwn(rawState.ravitoTriggered, key) && rawState.ravitoTriggered[key] === true) {
        cleanRavitoTriggered[lvl] = true;
      }
    }
  }

  const activatorId = sanitizeId(rawState.sprintActivatorId);
  const sprintActivatorId = activatorId && playerById.has(activatorId) ? activatorId : null;
  const raceUid = sanitizeId(rawState.raceUid) || generateSecureId('race');
  const rawPin = typeof rawState.joinCode === 'string' || typeof rawState.joinCode === 'number'
    ? String(rawState.joinCode).trim()
    : '';
  const joinCode = /^\d{4}$/.test(rawPin)
    ? rawPin
    : String(Math.floor(secureRandom() * 10000)).padStart(4, '0');
  const rawHostToken = typeof rawState.hostToken === 'string'
    ? rawState.hostToken.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 128)
    : '';
  const hostToken = rawHostToken.length >= 16 ? rawHostToken : generateSecureId('ht');

  return {
    raceUid,
    joinCode,
    hostToken,
    stageKey,
    stageLength,
    pifPafDuration: clampInt(rawState.pifPafDuration, 60, 3600, 600),
    ravitoEnabled: Boolean(rawState.ravitoEnabled),
    globalTimer: clampInt(rawState.globalTimer, 0, MAX_GLOBAL_TIMER_SECONDS, 0),
    ps: cleanPs,
    spr: Boolean(rawState.spr),
    st: clampInt(rawState.st, 0, 3600, 600),
    sprintActivatorId,
    isPifPafCompleted: Boolean(rawState.isPifPafCompleted),
    pifPafPendingRanking: Boolean(rawState.pifPafPendingRanking),
    ravitoVisited: cleanRavitoVisited,
    ravitoTriggered: cleanRavitoTriggered,
    ranking: cleanRanking,
    undoStack: [],
    savedAt: clampInt(rawState.savedAt, 0, Number.MAX_SAFE_INTEGER, Date.now()),
  };
}
