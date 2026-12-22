import { cloneState, getValidMoves, applyMove, undoMove } from '../engine.js';

/**
 * Pure Backtracking solver (no pruning).
 * Tries every valid direction recursively, applies the move, recurses, then undoes it.
 */
export function solveBacktracking(initialState) {
  const startTime = performance.now();
  const state = cloneState(initialState);

  let bestScore = state.score;
  let bestMoves = [];
  let positionsExplored = 0;
  const currentMoves = [];

  function dfs() {
    positionsExplored++;

    if (state.score > bestScore) {
      bestScore = state.score;
      bestMoves = [...currentMoves];
    }

    if (state.movesLeft <= 0) {
      return;
    }

    const validMoves = getValidMoves(state);
    for (const sim of validMoves) {
      applyMove(state, sim);
      currentMoves.push(sim.dirIndex);

      dfs();

      currentMoves.pop();
      undoMove(state);
    }
  }

  dfs();

  return {
    solverId: 'backtracking',
    solverName: 'Backtracking',
    bestScore,
    bestMoves,
    positionsExplored,
    branchesPruned: 0,
    timeMs: performance.now() - startTime,
  };
}
