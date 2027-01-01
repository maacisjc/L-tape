// src/utils/gameConfig.js
// Pure helpers for normalizing dynamic game settings & applying stage overrides.
import { POINTS_BY_RANK } from './scoreboardLogic.js';

export const DEFAULT_POINTS_BY_RANK = {
  1: POINTS_BY_RANK[1] ?? 10,
  2: POINTS_BY_RANK[2] ?? 6,
  3: POINTS_BY_RANK[3] ?? 4,
  4: POINTS_BY_RANK[4] ?? 3,
  5: POINTS_BY_RANK[5] ?? 2,
  default: 1,
};

export const DEFAULT_GAME_SETTINGS = {
  id: 1,
  points_by_rank: { ...DEFAULT_POINTS_BY_RANK },
  pif_paf_duration: 600,
  ravito_enabled: false,
  global_banner_text: '',
  global_banner_color: '#F7E300',
  global_banner_active: false,
  maintenance_mode: false,
  maintenance_message: '',
  stage_overrides: {},
  updated_at: null,
};

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function clampInt(value, min, max, fallback) {
  return Math.floor(clampNumber(value, min, max, fallback));
}

export function normalizePointsByRank(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    1: clampInt(src['1'] ?? src[1], 0, 100, DEFAULT_POINTS_BY_RANK[1]),
    2: clampInt(src['2'] ?? src[2], 0, 100, DEFAULT_POINTS_BY_RANK[2]),
    3: clampInt(src['3'] ?? src[3], 0, 100, DEFAULT_POINTS_BY_RANK[3]),
    4: clampInt(src['4'] ?? src[4], 0, 100, DEFAULT_POINTS_BY_RANK[4]),
    5: clampInt(src['5'] ?? src[5], 0, 100, DEFAULT_POINTS_BY_RANK[5]),
    default: clampInt(src.default, 0, 100, DEFAULT_POINTS_BY_RANK.default),
  };
}

export function normalizeStageOverrides(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const allowedIds = ['enfer_du_nord', 'everest', 'la_soif', 'mont_ventoux'];
  const clean = {};

  for (const id of allowedIds) {
    const entry = raw[id];
    if (!entry || typeof entry !== 'object') continue;
    const next = {};
    if (typeof entry.enabled === 'boolean') next.enabled = entry.enabled;
    if (typeof entry.title === 'string' && entry.title.trim()) {
      next.title = entry.title.trim().slice(0, 48);
    }
    if (typeof entry.difficulty === 'string' && ['Facile', 'Moyen', 'Difficile', 'Extrême'].includes(entry.difficulty)) {
      next.difficulty = entry.difficulty;
    }
    if (typeof entry.desc === 'string' && entry.desc.trim()) {
      next.desc = entry.desc.trim().slice(0, 180);
    }
    if (entry.timerMultiplier !== undefined && entry.timerMultiplier !== null) {
      next.timerMultiplier = Number(clampNumber(entry.timerMultiplier, 0.25, 3, 1).toFixed(2));
    }
    if (entry.levelTimers && typeof entry.levelTimers === 'object') {
      const cleanTimers = {};
      for (const [k, v] of Object.entries(entry.levelTimers)) {
        const lvl = parseInt(k, 10);
        if (Number.isInteger(lvl) && lvl >= 1 && lvl <= 30) {
          cleanTimers[lvl] = clampInt(v, 30, 3600, 300);
        }
      }
      if (Object.keys(cleanTimers).length > 0) {
        next.levelTimers = cleanTimers;
      }
    }
    if (Object.keys(next).length > 0) {
      clean[id] = next;
    }
  }
  return clean;
}

export function normalizeGameSettings(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_GAME_SETTINGS,
      points_by_rank: { ...DEFAULT_POINTS_BY_RANK },
      stage_overrides: {},
    };
  }

  const rawRavito =
    raw.ravito_enabled !== undefined
      ? raw.ravito_enabled
      : raw.stage_overrides?._flags?.ravito_enabled;

  return {
    id: 1,
    points_by_rank: normalizePointsByRank(raw.points_by_rank),
    pif_paf_duration: clampInt(raw.pif_paf_duration, 60, 3600, DEFAULT_GAME_SETTINGS.pif_paf_duration),
    ravito_enabled: Boolean(rawRavito),
    global_banner_text: typeof raw.global_banner_text === 'string'
      ? raw.global_banner_text.trim().slice(0, 200)
      : '',
    global_banner_color: typeof raw.global_banner_color === 'string' && HEX_COLOR_RE.test(raw.global_banner_color.trim())
      ? raw.global_banner_color.trim()
      : DEFAULT_GAME_SETTINGS.global_banner_color,
    global_banner_active: Boolean(raw.global_banner_active),
    maintenance_mode: Boolean(raw.maintenance_mode),
    maintenance_message: typeof raw.maintenance_message === 'string'
      ? raw.maintenance_message.trim().slice(0, 240)
      : '',
    stage_overrides: normalizeStageOverrides(raw.stage_overrides),
    updated_at: raw.updated_at || null,
  };
}

/**
 * Applies admin stage_overrides onto a base STAGES[stageKey] object without mutating it.
 */
export function resolveStageConfig(stageKey, baseStage, settings) {
  if (!baseStage) return null;
  const normalized = normalizeGameSettings(settings);
  const override = normalized.stage_overrides?.[stageKey];
  if (!override) return baseStage;

  const multiplier = override.timerMultiplier ?? 1;
  const nextData = {};
  for (const [lvlKey, cfg] of Object.entries(baseStage.data || {})) {
    const lvlNum = parseInt(lvlKey, 10);
    const baseT = cfg?.t ?? 300;
    const explicitT = override.levelTimers?.[lvlNum];
    const scaledT = explicitT !== undefined
      ? explicitT
      : Math.max(30, Math.round((baseT * multiplier) / 10) * 10);
    nextData[lvlKey] = {
      ...cfg,
      t: scaledT,
    };
  }

  return {
    ...baseStage,
    title: override.title ? override.title.toUpperCase() : baseStage.title,
    data: nextData,
    enabled: override.enabled !== false,
  };
}

/**
 * Applies admin stage_overrides onto STAGES_LIST (filtering disabled stages if hideDisabled=true).
 */
export function resolveStagesList(baseStagesList, settings, { hideDisabled = true } = {}) {
  const normalized = normalizeGameSettings(settings);
  const mapped = (baseStagesList || []).map((st) => {
    const override = normalized.stage_overrides?.[st.id];
    if (!override) return { ...st, enabled: true };
    return {
      ...st,
      name: override.title || st.name,
      difficulty: override.difficulty || st.difficulty,
      desc: override.desc || st.desc,
      timerMultiplier: override.timerMultiplier ?? 1,
      enabled: override.enabled !== false,
    };
  });

  if (hideDisabled) {
    const visible = mapped.filter((st) => st.enabled !== false);
    return visible.length > 0 ? visible : mapped;
  }
  return mapped;
}

/**
 * Formats the active points legend text for the Scoreboard.
 */
export function formatPointsScaleLegend(pointsByRank) {
  const pts = normalizePointsByRank(pointsByRank);
  return `BARÈME : 1ER = ${pts[1]} PTS • 2E = ${pts[2]} PTS • 3E = ${pts[3]} PTS • 4E = ${pts[4]} PTS • 5E = ${pts[5]} PTS • FINISSEUR = ${pts.default} PT${pts.default > 1 ? 'S' : ''}`;
}
