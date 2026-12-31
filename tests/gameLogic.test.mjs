// tests/gameLogic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES } from '../src/data/StagesData.js';
import {
  PIF_PAF_DURATION,
  createInitialRaceState,
  tickRaceState,
  pressPlayer,
  vomiPlayer,
  revivePlayer,
  completePifPafRanking,
  getPositions,
  isRaceOver,
  areAllEliminated,
  formatTime,
  formatGlobalTime,
} from '../src/utils/gameLogic.js';

const stage = STAGES.la_soif; // 10 levels, ravitos at 3, 6, 9

const mkPlayers = (count) =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Joueur ${i + 1}`,
    photo: null,
  }));

test('Ravito triggers even in a 2-player game and never double-counts after vomi', () => {
  let state = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.99);
  // Advance p1 to lvl 3 (ravito)
  state = pressPlayer(state, 'p1', stage).state;
  let res = pressPlayer(state, 'p1', stage);
  state = res.state;
  assert.equal(res.events.some((e) => e.type === 'RAVITO'), false);

  // p1 vomits back to lvl 2 and re-enters lvl 3 -> must NOT trigger ravito alone!
  state = vomiPlayer(state, 'p1', stage).state;
  res = pressPlayer(state, 'p1', stage);
  state = res.state;
  assert.equal(res.events.some((e) => e.type === 'RAVITO'), false);

  // Now p2 reaches lvl 3 -> 2/2 players reached lvl 3 -> Ravito triggers!
  state = pressPlayer(state, 'p2', stage).state;
  res = pressPlayer(state, 'p2', stage);
  state = res.state;
  assert.equal(res.events.some((e) => e.type === 'RAVITO' && e.level === 3), true);
});

test('Puncture triggers only once per player even after vomi', () => {
  // randomFn = 0 -> punctureLvl = 4 on la_soif
  let state = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0);
  assert.equal(state.ps[0].punctureLvl, 4);

  state = pressPlayer(state, 'p1', stage).state; // lvl 2
  state = pressPlayer(state, 'p1', stage).state; // lvl 3
  let res = pressPlayer(state, 'p1', stage);     // lvl 4 -> puncture!
  state = res.state;
  assert.equal(res.events.some((e) => e.type === 'PUNCTURE' && e.player.id === 'p1'), true);
  assert.equal(state.ps[0].isPunctured, true);
  assert.equal(state.ps[0].puncturedOnce, true);

  // Vomi back to 3, press back to 4 -> must NOT puncture a second time
  state = vomiPlayer(state, 'p1', stage).state;
  res = pressPlayer(state, 'p1', stage);
  state = res.state;
  assert.equal(res.events.some((e) => e.type === 'PUNCTURE'), false);
  assert.equal(state.ps[0].isPunctured, false);
});

test('Pif Paf flow, vomi transfer of activator, and post-PifPaf player finish', () => {
  let state = createInitialRaceState(mkPlayers(3), 'la_soif', stage, () => 0.99);
  // Move p1 and p2 to lvl 10 (STAGE_LENGTH)
  for (let i = 0; i < 9; i++) {
    state = pressPlayer(state, 'p1', stage).state;
  }
  assert.equal(state.spr, true);
  assert.equal(state.sprintActivatorId, 'p1');
  assert.equal(state.st, PIF_PAF_DURATION);

  for (let i = 0; i < 9; i++) {
    state = pressPlayer(state, 'p2', stage).state;
  }

  // p1 vomits back to lvl 9 -> p2 is STILL at lvl 10, so PifPaf must NOT cancel!
  state = vomiPlayer(state, 'p1', stage).state;
  assert.equal(state.spr, true);
  assert.equal(state.sprintActivatorId, 'p2');

  // If p2 also vomits -> nobody at lvl 10 -> PifPaf cancels cleanly
  state = vomiPlayer(state, 'p2', stage).state;
  assert.equal(state.spr, false);
  assert.equal(state.st, PIF_PAF_DURATION);

  // Both return to lvl 10
  state = pressPlayer(state, 'p1', stage).state;
  state = pressPlayer(state, 'p2', stage).state;
  assert.equal(state.spr, true);

  // Tick 600s -> PifPaf countdown ends, pending ranking opens
  let tickRes = tickRaceState(state, PIF_PAF_DURATION, stage);
  state = tickRes.state;
  assert.equal(state.st, 0);
  assert.equal(state.pifPafPendingRanking, true);
  assert.equal(tickRes.events.some((e) => e.type === 'OPEN_PIF_PAF'), true);
  // p1 and p2 must NOT have gone DNF while waiting in PifPaf
  assert.equal(state.ps[0].dnf, false);
  assert.equal(state.ps[1].dnf, false);

  // Complete PifPaf ranking for p2 then p1
  const p2 = state.ps.find((p) => p.id === 'p2');
  const p1 = state.ps.find((p) => p.id === 'p1');
  // Revive p3 first since 600s elapsed made p3 DNF
  assert.equal(state.ps[2].dnf, true);
  state = revivePlayer(state, 'p3', stage);
  assert.equal(state.ps[2].dnf, false);

  const pifRes = completePifPafRanking(state, [p2, p1], stage);
  state = pifRes.state;
  assert.equal(pifRes.isGameOver, false);
  assert.deepEqual(state.ranking.map((r) => r.id), ['p2', 'p1']);
  assert.equal(state.isPifPafCompleted, true);
  assert.equal(state.pifPafPendingRanking, false);

  // Now p3 catches up to lvl 10 and finishes via pressPlayer -> MUST trigger PLAYER_FINISHED & isGameOver!
  for (let i = 0; i < 9; i++) {
    state = pressPlayer(state, 'p3', stage).state;
  }
  const finishRes = pressPlayer(state, 'p3', stage);
  state = finishRes.state;
  assert.equal(finishRes.events.length, 1);
  assert.equal(finishRes.events[0].type, 'PLAYER_FINISHED');
  assert.equal(finishRes.events[0].isGameOver, true);
  assert.deepEqual(state.ranking.map((r) => r.id), ['p2', 'p1', 'p3']);
  assert.equal(isRaceOver(state), true);
});

test('Vomi after finishing removes player from ranking and marks them DOPÉ', () => {
  let state = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.99);
  state = { ...state, isPifPafCompleted: true };
  for (let i = 0; i < 9; i++) state = pressPlayer(state, 'p1', stage).state;
  state = pressPlayer(state, 'p1', stage).state; // p1 finishes
  assert.deepEqual(state.ranking.map((r) => r.id), ['p1']);

  // p1 vomits during cooldown -> disqualified and removed from ranking!
  state = vomiPlayer(state, 'p1', stage).state;
  assert.equal(state.ps[0].dope, true);
  assert.equal(state.ps[0].f, false);
  assert.deepEqual(state.ranking, []);
});

test('Last runner expiring to DNF triggers RACE_OVER if others finished', () => {
  let state = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.99);
  state = { ...state, isPifPafCompleted: true };
  for (let i = 0; i < 10; i++) state = pressPlayer(state, 'p1', stage).state; // p1 finishes
  assert.equal(isRaceOver(state), false);

  // p2 times out -> RACE_OVER event fires
  const tickRes = tickRaceState(state, 400, stage);
  assert.equal(tickRes.state.ps[1].dnf, true);
  assert.equal(isRaceOver(tickRes.state), true);
  assert.equal(tickRes.events.some((e) => e.type === 'RACE_OVER'), true);
});

test('All players eliminated is detected cleanly without false race-over', () => {
  let state = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.99);
  state = tickRaceState(state, 500, stage).state;
  assert.equal(areAllEliminated(state), true);
  assert.equal(isRaceOver(state), false);
});

test('Position ranking & time formatters work accurately', () => {
  let state = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.99);
  state = pressPlayer(state, 'p2', stage).state;
  const { map, total } = getPositions(state.ps, state.ranking);
  assert.equal(total, 2);
  assert.equal(map.p2, 1);
  assert.equal(map.p1, 2);
  assert.equal(formatTime(65), '1:05');
  assert.equal(formatGlobalTime(3665), '1h 01:05');
});
