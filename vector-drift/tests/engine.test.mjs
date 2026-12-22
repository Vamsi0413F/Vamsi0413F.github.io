import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CELL,
  createGameState,
  simulateSlide,
  applyMove,
  undoMove,
} from '../js/engine.js';
import { LEVELS } from '../js/levels.js';
import { solveBacktracking } from '../js/solvers/backtracking.js';
import { solveBranchAndBound } from '../js/solvers/branchAndBound.js';

function makeEmptyGrid(size = 5) {
  return Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({ type: CELL.EMPTY }))
  );
}

test('sliding stops before walls and grid boundaries, and on stop squares', () => {
  const grid = makeEmptyGrid(5);
  grid[0][3] = { type: CELL.WALL };
  grid[2][2] = { type: CELL.STOP };

  const state = createGameState({ size: 5, maxMoves: 7, start: { r: 0, c: 0 }, grid });

  // Slide East (dir 2) -> hits wall at (0,3), stops at (0,2)
  const simE = simulateSlide(state, 2);
  assert.equal(simE.valid, true);
  assert.deepEqual(simE.endBall, { r: 0, c: 2 });

  // Slide South (dir 4) from (0,2) -> lands on stop square at (2,2)
  applyMove(state, simE);
  const simS = simulateSlide(state, 4);
  assert.equal(simS.valid, true);
  assert.deepEqual(simS.endBall, { r: 2, c: 2 });
});

test('invalid move when ball cannot move in direction', () => {
  const grid = makeEmptyGrid(5);
  const state = createGameState({ size: 5, maxMoves: 7, start: { r: 0, c: 0 }, grid });
  const simN = simulateSlide(state, 0); // North from top edge
  assert.equal(simN.valid, false);
});

test('gems are collected once and mines cost 2 extra moves (clamped to 0)', () => {
  const grid = makeEmptyGrid(5);
  grid[0][1] = { type: CELL.GEM, value: 3 };
  grid[0][2] = { type: CELL.MINE };

  const state = createGameState({ size: 5, maxMoves: 2, start: { r: 0, c: 0 }, grid });
  const sim = applyMove(state, 2); // East
  assert.equal(sim.valid, true);
  assert.deepEqual(state.ball, { r: 0, c: 2 });
  assert.equal(state.score, 3);
  assert.equal(state.movesLeft, 0); // 2 - 3 clamped to 0
  assert.equal(state.grid[0][2].type, CELL.MINE); // mine stays on board
});

test('boost pad redirects slide and terminates on repeated (r, c, dir) loop', () => {
  const grid = makeEmptyGrid(5);
  // Loop: (0,1) -> E(2), (0,3) -> S(4), (2,3) -> W(6), (2,1) -> N(0)
  grid[0][1] = { type: CELL.BOOST, dir: 2 };
  grid[0][3] = { type: CELL.BOOST, dir: 4 };
  grid[2][3] = { type: CELL.BOOST, dir: 6 };
  grid[2][1] = { type: CELL.BOOST, dir: 0 };

  const state = createGameState({ size: 5, maxMoves: 7, start: { r: 0, c: 0 }, grid });
  const sim = simulateSlide(state, 2); // Slide East into (0,1)
  assert.equal(sim.valid, true);
  // Should loop back to (0,1) with dir 2 and stop there
  assert.deepEqual(sim.endBall, { r: 0, c: 1 });
  assert.equal(sim.moveCost, 1);
});

test('undo restores position, score, movesLeft, and uncollects gems', () => {
  const grid = makeEmptyGrid(5);
  grid[0][2] = { type: CELL.GEM, value: 5 };
  const state = createGameState({ size: 5, maxMoves: 7, start: { r: 0, c: 0 }, grid });

  applyMove(state, 2); // East to (0,4), collects gem at (0,2)
  assert.equal(state.score, 5);
  assert.equal(state.movesLeft, 6);

  const undone = undoMove(state);
  assert.equal(undone, true);
  assert.deepEqual(state.ball, { r: 0, c: 0 });
  assert.equal(state.score, 0);
  assert.equal(state.movesLeft, 7);
  assert.equal(state.collectedKeys.size, 0);
});

test('Backtracking and Branch & Bound return identical bestScore (> 0) on all 3 levels and BnB explores <= BT', () => {
  for (const level of LEVELS) {
    const state = createGameState(level);
    const bt = solveBacktracking(state);
    const bnb = solveBranchAndBound(state);

    assert.ok(bt.bestScore > 0, `Expected reachable gem on ${level.id}`);
    assert.equal(
      bnb.bestScore,
      bt.bestScore,
      `Mismatch on ${level.id}: BT=${bt.bestScore}, BnB=${bnb.bestScore}`
    );
    assert.ok(
      bnb.positionsExplored <= bt.positionsExplored,
      `Expected BnB (${bnb.positionsExplored}) <= BT (${bt.positionsExplored}) on ${level.id}`
    );
    assert.equal(bt.branchesPruned, 0);
  }
});
