// tests/adminLogic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES, STAGES_LIST } from '../src/data/StagesData.js';
import { createInitialRaceState } from '../src/utils/gameLogic.js';
import { computeResultPoints, buildRaceResultRows } from '../src/utils/scoreboardLogic.js';
import {
  normalizeGameSettings,
  resolveStageConfig,
  resolveStagesList,
  formatPointsScaleLegend,
} from '../src/utils/gameConfig.js';
import { applyAdminRaceCommand } from '../src/utils/adminRaceCommands.js';

const stage = STAGES.la_soif;
const mkPlayers = () => [
  { id: 'p1', name: 'Alice', photo: null },
  { id: 'p2', name: 'Bob', photo: null },
  { id: 'p3', name: 'Charlie', photo: null },
];

test('normalizeGameSettings clamps values and sanitizes stage_overrides', () => {
  const settings = normalizeGameSettings({
    points_by_rank: { 1: 25, 2: 18, 3: 15, 4: 12, 5: 10, default: 2 },
    pif_paf_duration: 99999,
    global_banner_text: '  SOIRÉE FINALE  ',
    global_banner_color: 'invalid-color',
    global_banner_active: true,
    stage_overrides: {
      la_soif: { title: 'Apéro Turbo', timerMultiplier: 0.5, enabled: true },
      unknown_stage: { title: 'Hack' },
    },
  });

  assert.equal(settings.points_by_rank[1], 25);
  assert.equal(settings.pif_paf_duration, 3600);
  assert.equal(settings.ravito_enabled, false);
  assert.equal(settings.global_banner_text, 'SOIRÉE FINALE');
  assert.equal(settings.global_banner_color, '#F7E300');
  assert.equal(settings.stage_overrides.la_soif.timerMultiplier, 0.5);
  assert.equal(settings.stage_overrides.unknown_stage, undefined);

  // ravito_enabled boolean coercion & fallback from stage_overrides._flags without leaking
  const fromFlags = normalizeGameSettings({
    stage_overrides: {
      la_soif: { title: 'Test' },
      _flags: { ravito_enabled: true },
    },
  });
  assert.equal(fromFlags.ravito_enabled, true);
  assert.equal(fromFlags.stage_overrides._flags, undefined);

  const explicitOverride = normalizeGameSettings({
    ravito_enabled: false,
    stage_overrides: { _flags: { ravito_enabled: true } },
  });
  assert.equal(explicitOverride.ravito_enabled, false);
  assert.equal(normalizeGameSettings(null).ravito_enabled, false);

  assert.equal(computeResultPoints({ status: 'finished', rank: 1 }, settings.points_by_rank), 25);
  assert.equal(computeResultPoints({ status: 'finished', rank: 8 }, settings.points_by_rank), 2);
  assert.equal(computeResultPoints({ status: 'dnf', rank: null }, settings.points_by_rank), 0);
  assert.match(formatPointsScaleLegend(settings.points_by_rank), /1ER = 25 PTS/);

  const rows = buildRaceResultRows({
    ranking: [{ id: 'p1', name: 'Alice', lvl: 10 }],
    eliminated: [],
    allPlayers: [{ id: 'p1', name: 'Alice', lvl: 10 }],
    pointsByRank: settings.points_by_rank,
  });
  assert.equal(rows[0].points, 25);
});

test('resolveStageConfig and resolveStagesList apply overrides without mutating base STAGES', () => {
  const settings = normalizeGameSettings({
    stage_overrides: {
      la_soif: { title: 'Sprint Spécial', timerMultiplier: 0.5, difficulty: 'Extrême', enabled: true },
      everest: { enabled: false },
    },
  });

  const resolved = resolveStageConfig('la_soif', STAGES.la_soif, settings);
  assert.equal(resolved.title, 'SPRINT SPÉCIAL');
  assert.equal(resolved.data[1].t, 150); // 300 * 0.5
  assert.equal(STAGES.la_soif.data[1].t, 300); // Original untouched!

  const list = resolveStagesList(STAGES_LIST, settings, { hideDisabled: true });
  assert.equal(list.some((s) => s.id === 'everest'), false);
  const soifItem = list.find((s) => s.id === 'la_soif');
  assert.equal(soifItem.name, 'Sprint Spécial');
  assert.equal(soifItem.difficulty, 'Extrême');
});

test('applyAdminRaceCommand handles pause, resume, rider adjustments, puncture, ravito, pif paf, and force finish', () => {
  let state = createInitialRaceState(mkPlayers(), 'la_soif', stage, () => 0.99, 480);
  assert.equal(state.pifPafDuration, 480);

  // Pause & Resume
  let res = applyAdminRaceCommand(state, { command_type: 'PAUSE', payload: {} }, stage, { paused: false });
  assert.equal(res.paused, true);
  res = applyAdminRaceCommand(res.state, { command_type: 'RESUME', payload: {} }, stage, { paused: true });
  assert.equal(res.paused, false);

  // Advance player & adjust timer
  res = applyAdminRaceCommand(state, { command_type: 'ADVANCE_PLAYER', payload: { playerId: 'p1' } }, stage);
  state = res.state;
  assert.equal(state.ps[0].lvl, 2);

  res = applyAdminRaceCommand(state, { command_type: 'ADJUST_PLAYER_TIMER', payload: { playerId: 'p1', deltaSeconds: 60 } }, stage);
  state = res.state;
  assert.equal(state.ps[0].t, 240); // 180 + 60

  // Direct level set
  res = applyAdminRaceCommand(state, { command_type: 'SET_PLAYER_LEVEL', payload: { playerId: 'p2', level: 5 } }, stage);
  state = res.state;
  assert.equal(state.ps[1].lvl, 5);

  // Trigger & clear puncture
  res = applyAdminRaceCommand(state, { command_type: 'TRIGGER_PUNCTURE', payload: { playerId: 'p2' } }, stage);
  state = res.state;
  assert.equal(state.ps[1].isPunctured, true);
  assert.equal(res.events.some((e) => e.type === 'PUNCTURE'), true);

  res = applyAdminRaceCommand(state, { command_type: 'CLEAR_PUNCTURE', payload: { playerId: 'p2' } }, stage);
  state = res.state;
  assert.equal(state.ps[1].isPunctured, false);

  // DNF then revive via SET_PLAYER_STATUS (unlimited even if revivesUsed === 1, keeps level)
  state = {
    ...state,
    ps: state.ps.map((p) => (p.id === 'p3' ? { ...p, lvl: 4, revivesUsed: 1 } : p)),
  };
  res = applyAdminRaceCommand(state, { command_type: 'SET_PLAYER_STATUS', payload: { playerId: 'p3', status: 'dnf' } }, stage);
  state = res.state;
  assert.equal(state.ps[2].dnf, true);

  res = applyAdminRaceCommand(state, { command_type: 'SET_PLAYER_STATUS', payload: { playerId: 'p3', status: 'active' } }, stage);
  state = res.state;
  assert.equal(state.ps[2].dnf, false);
  assert.equal(state.ps[2].lvl, 4);

  // Restore p3 to lvl 1 for the remaining Force Finish assertion
  state = applyAdminRaceCommand(state, { command_type: 'SET_PLAYER_LEVEL', payload: { playerId: 'p3', level: 1 } }, stage).state;

  // Trigger Ravito & Announcement
  res = applyAdminRaceCommand(state, { command_type: 'TRIGGER_RAVITO', payload: { level: 3 } }, stage);
  assert.equal(res.events.some((e) => e.type === 'RAVITO' && e.level === 3), true);

  res = applyAdminRaceCommand(state, { command_type: 'ANNOUNCEMENT', payload: { message: 'Pause 2 min', tone: 'cyan' } }, stage);
  assert.equal(res.events[0].type, 'ADMIN_ANNOUNCEMENT');
  assert.equal(res.events[0].message, 'Pause 2 min');

  // Start Pif Paf then end immediately
  res = applyAdminRaceCommand(state, { command_type: 'ADJUST_PIF_PAF', payload: { action: 'start', seconds: 300 } }, stage);
  state = res.state;
  assert.equal(state.spr, true);
  assert.equal(state.st, 300);

  res = applyAdminRaceCommand(state, { command_type: 'ADJUST_PIF_PAF', payload: { action: 'end_now' } }, stage);
  state = res.state;
  assert.equal(state.st, 0);
  assert.equal(state.pifPafPendingRanking, true);
  assert.equal(res.events.some((e) => e.type === 'OPEN_PIF_PAF'), true);

  // Force Finish ranks riders by current position (p2 at lvl 5, p1 at lvl 2, p3 at lvl 1)
  res = applyAdminRaceCommand(state, { command_type: 'FORCE_FINISH', payload: { rankRemaining: true } }, stage);
  assert.equal(res.forceAction, 'FORCE_FINISH');
  assert.deepEqual(res.state.ranking.map((r) => r.id), ['p2', 'p1', 'p3']);

  // Force Abort
  res = applyAdminRaceCommand(state, { command_type: 'FORCE_ABORT', payload: {} }, stage);
  assert.equal(res.forceAction, 'FORCE_ABORT');
});
