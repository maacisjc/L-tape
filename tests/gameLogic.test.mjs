// tests/gameLogic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES } from '../src/data/StagesData.js';
import {
  PIF_PAF_DURATION,
  MAX_UNDO_STACK,
  MAX_REVIVES_PER_PLAYER,
  createInitialRaceState,
  tickRaceState,
  pressPlayer,
  vomiPlayer,
  revivePlayer,
  completePifPafRanking,
  canUndo,
  getLastUndoLabel,
  undoLastAction,
  areAllSurvivorsAtFinalLevel,
  triggerEarlyPifPafRanking,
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
  let state = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.99, PIF_PAF_DURATION, {
    ravitoEnabled: true,
  });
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

  // Vomi back to 3 -> puncture penalty MUST persist (cannot dodge X2 via vomi!)
  state = vomiPlayer(state, 'p1', stage).state;
  assert.equal(state.ps[0].lvl, 3);
  assert.equal(state.ps[0].isPunctured, true);
  assert.equal(state.ps[0].puncturedOnce, true);

  // Press back to 4 -> must NOT puncture a second time, and clears active puncture on advance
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

test('Ravito is muted by default (ravitoEnabled: false) and triggers when enabled', () => {
  // Default: ravitoEnabled is false
  let mutedState = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.99);
  assert.equal(mutedState.ravitoEnabled, false);

  // Both players reach lvl 3 (ravito)
  mutedState = pressPlayer(mutedState, 'p1', stage).state;
  mutedState = pressPlayer(mutedState, 'p1', stage).state;
  mutedState = pressPlayer(mutedState, 'p2', stage).state;
  const mutedRes = pressPlayer(mutedState, 'p2', stage);
  assert.equal(mutedRes.events.some((e) => e.type === 'RAVITO'), false);
  assert.deepEqual(mutedRes.state.ravitoTriggered, {});

  // Enabled: triggers normally
  let enabledState = createInitialRaceState(
    mkPlayers(2),
    'la_soif',
    stage,
    () => 0.99,
    PIF_PAF_DURATION,
    { ravitoEnabled: true }
  );
  enabledState = pressPlayer(enabledState, 'p1', stage).state;
  enabledState = pressPlayer(enabledState, 'p1', stage).state;
  enabledState = pressPlayer(enabledState, 'p2', stage).state;
  const enabledRes = pressPlayer(enabledState, 'p2', stage);
  assert.equal(enabledRes.events.some((e) => e.type === 'RAVITO' && e.level === 3), true);
});

test('Undo stack is capped at 5, compact (no undoStack/photo), and restores actions including post-DOPÉ', () => {
  const playersWithPhotos = [
    { id: 'p1', name: 'Alice', photo: 'data:image/jpeg;base64,/9j/4AAQ' },
    { id: 'p2', name: 'Bob', photo: null },
  ];
  let state = createInitialRaceState(playersWithPhotos, 'la_soif', stage, () => 0.99);
  assert.equal(canUndo(state), false);
  assert.equal(undoLastAction(state), state);

  // Perform 7 presses (> MAX_UNDO_STACK = 5)
  for (let i = 0; i < 7; i++) {
    state = pressPlayer(state, 'p1', stage).state;
  }
  assert.equal(state.ps[0].lvl, 8);
  assert.equal(state.undoStack.length, MAX_UNDO_STACK);
  // Compactness: no recursive undoStack and no duplicated photo inside snapshots
  for (const snap of state.undoStack) {
    assert.equal('undoStack' in snap, false);
    assert.equal('photo' in snap.ps[0], false);
  }

  // Undo restores level AND preserves player photo from current state
  state = undoLastAction(state);
  assert.equal(state.ps[0].lvl, 7);
  assert.equal(state.ps[0].photo, 'data:image/jpeg;base64,/9j/4AAQ');
  assert.equal(state.undoStack.length, 4);

  // Advance p1 to finish post-PifPaf, then vomit to DOPÉ, then Undo back to finished + ranked
  state = { ...state, isPifPafCompleted: true };
  state = pressPlayer(state, 'p1', stage).state; // 8
  state = pressPlayer(state, 'p1', stage).state; // 9
  state = pressPlayer(state, 'p1', stage).state; // 10
  state = pressPlayer(state, 'p1', stage).state; // finished
  assert.equal(state.ps[0].f, true);
  assert.deepEqual(state.ranking.map((r) => r.id), ['p1']);

  state = vomiPlayer(state, 'p1', stage).state; // DOPÉ by miss-click
  assert.equal(state.ps[0].dope, true);
  assert.equal(state.ps[0].f, false);
  assert.deepEqual(state.ranking, []);

  state = undoLastAction(state); // Restore finished + ranked!
  assert.equal(state.ps[0].dope, false);
  assert.equal(state.ps[0].f, true);
  assert.deepEqual(state.ranking.map((r) => r.id), ['p1']);
  assert.equal(state.ps[0].photo, 'data:image/jpeg;base64,/9j/4AAQ');

  // Undo of completePifPafRanking
  let pifState = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.99);
  for (let i = 0; i < 9; i++) {
    pifState = pressPlayer(pifState, 'p1', stage).state;
    pifState = pressPlayer(pifState, 'p2', stage).state;
  }
  pifState = { ...pifState, st: 0, pifPafPendingRanking: true };
  const afterPif = completePifPafRanking(pifState, [pifState.ps[1], pifState.ps[0]], stage).state;
  assert.equal(afterPif.isPifPafCompleted, true);
  assert.equal(afterPif.ranking.length, 2);
  const undonePif = undoLastAction(afterPif);
  assert.equal(undonePif.isPifPafCompleted, false);
  assert.equal(undonePif.pifPafPendingRanking, true);
  assert.deepEqual(undonePif.ranking, []);
});

test('areAllSurvivorsAtFinalLevel and triggerEarlyPifPafRanking work cleanly', () => {
  let state = createInitialRaceState(mkPlayers(3), 'la_soif', stage, () => 0.99);
  // Not in Pif Paf yet
  assert.equal(areAllSurvivorsAtFinalLevel(state), false);

  // p1 reaches final level -> Pif Paf starts, p2 and p3 still behind
  for (let i = 0; i < 9; i++) state = pressPlayer(state, 'p1', stage).state;
  assert.equal(state.spr, true);
  assert.equal(areAllSurvivorsAtFinalLevel(state), false);

  // p2 reaches final level, p3 goes DNF -> all remaining active survivors are at lvl 10!
  for (let i = 0; i < 9; i++) state = pressPlayer(state, 'p2', stage).state;
  state = {
    ...state,
    ps: state.ps.map((p) => (p.id === 'p3' ? { ...p, dnf: true, t: 0 } : p)),
  };
  assert.equal(areAllSurvivorsAtFinalLevel(state), true);

  // Trigger early photo-finish
  const prevSt = state.st;
  const early = triggerEarlyPifPafRanking(state);
  assert.equal(early.st, 0);
  assert.equal(early.pifPafPendingRanking, true);
  assert.equal(getLastUndoLabel(early), 'PIF PAF');
  // Once pending, helper returns false
  assert.equal(areAllSurvivorsAtFinalLevel(early), false);

  // Undo restores Pif Paf timer & pending flag
  const undoneEarly = undoLastAction(early);
  assert.equal(undoneEarly.st, prevSt);
  assert.equal(undoneEarly.pifPafPendingRanking, false);
  assert.equal(areAllSurvivorsAtFinalLevel(undoneEarly), true);
});

test('undoLastAction recovers cleanly after RACE_OVER triggered by accidental post-finish DOPÉ', () => {
  let state = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.99);
  state = { ...state, isPifPafCompleted: true };
  // p1 finishes, p2 finishes -> race is over (2/2)
  for (let i = 0; i < 10; i++) state = pressPlayer(state, 'p1', stage).state;
  assert.equal(isRaceOver(state), false);
  assert.equal(getLastUndoLabel(state), 'FINI Joueur 1');

  // p2 finishes -> RACE_OVER!
  for (let i = 0; i < 10; i++) state = pressPlayer(state, 'p2', stage).state;
  assert.equal(isRaceOver(state), true);
  assert.equal(getLastUndoLabel(state), 'FINI Joueur 2');

  // Undo last finish -> race is active again!
  const beforeLastFinish = undoLastAction(state);
  assert.equal(isRaceOver(beforeLastFinish), false);
  assert.equal(beforeLastFinish.ps[1].f, false);
  assert.deepEqual(beforeLastFinish.ranking.map((r) => r.id), ['p1']);

  // Now simulate p2 goes DOPÉ while p1 already finished -> RACE_OVER (1/1 survivors finished)
  let stateDope = pressPlayer(beforeLastFinish, 'p2', stage).state;
  // Re-test accidental DOPÉ on p2 when p1 finished and p2 finished
  assert.equal(isRaceOver(stateDope), true);
  const dopeRes = vomiPlayer(stateDope, 'p2', stage);
  assert.equal(dopeRes.state.ps[1].dope, true);
  assert.equal(isRaceOver(dopeRes.state), true);
  assert.equal(getLastUndoLabel(dopeRes.state), 'DOPÉ Joueur 2');

  const recovered = undoLastAction(dopeRes.state);
  assert.equal(recovered.ps[1].dope, false);
  assert.equal(recovered.ps[1].f, true);
  assert.deepEqual(recovered.ranking.map((r) => r.id), ['p1', 'p2']);
});

test('revivePlayer enforces max 1 revive per player, drops 1 level (floored at level 1), and clears isPunctured', () => {
  let state = createInitialRaceState(mkPlayers(2), 'la_soif', stage, () => 0.99);
  // Advance p1 to lvl 5 with an active puncture
  for (let i = 0; i < 4; i++) state = pressPlayer(state, 'p1', stage).state;
  assert.equal(state.ps[0].lvl, 5);

  // Force p1 DNF at lvl 5 while punctured
  state = {
    ...state,
    ps: state.ps.map((p) => (p.id === 'p1' ? { ...p, dnf: true, isPunctured: true, t: 0 } : p)),
  };
  state = revivePlayer(state, 'p1', stage);
  assert.equal(state.ps[0].dnf, false);
  assert.equal(state.ps[0].isPunctured, false);
  assert.equal(state.ps[0].lvl, 4); // dropped 1 level
  assert.equal(state.ps[0].t, stage.data[4].t);
  assert.equal(state.ps[0].revivesUsed, MAX_REVIVES_PER_PLAYER);
  assert.equal(getLastUndoLabel(state), 'REVIVE Joueur 1');

  // Undo revive restores DNF and revivesUsed = 0
  const undoneRevive = undoLastAction(state);
  assert.equal(undoneRevive.ps[0].dnf, true);
  assert.equal(undoneRevive.ps[0].lvl, 5);
  assert.equal(undoneRevive.ps[0].revivesUsed, 0);

  // Second DNF on p1 after revive used -> refused!
  state = {
    ...state,
    ps: state.ps.map((p) => (p.id === 'p1' ? { ...p, dnf: true, t: 0 } : p)),
  };
  const refused = revivePlayer(state, 'p1', stage);
  assert.equal(refused, state);
  assert.equal(refused.ps[0].dnf, true);

  // Floor at level 1 when reviving a lvl 1 rider (p2)
  let lvl1State = createInitialRaceState(mkPlayers(1), 'la_soif', stage, () => 0.99);
  lvl1State = tickRaceState(lvl1State, 400, stage).state;
  assert.equal(lvl1State.ps[0].dnf, true);
  assert.equal(lvl1State.ps[0].lvl, 1);
  lvl1State = revivePlayer(lvl1State, 'p1', stage);
  assert.equal(lvl1State.ps[0].dnf, false);
  assert.equal(lvl1State.ps[0].lvl, 1);
  assert.equal(lvl1State.ps[0].revivesUsed, 1);
});
