import {
  cloneState,
  getValidMoves,
  applyMove,
  undoMove,
  simulateSlide,
} from '../engine.js';

/**
 * Branch and Bound solver.
 * Upper bound = currentScore + value of uncollected gems reachable within
 * `movesLeft` slides (computed via BFS over ball positions, counting every
 * slide as 1 move and ignoring extra mine cost, cached by (r, c, movesLeft)).
 * Prunes when upperBound <= bestScore.
 * Orders valid moves by highest immediate gem value first.
 */
export function solveBranchAndBound(initialState) {
  const startTime = performance.now();
  const state = cloneState(initialState);

  let bestScore = state.score;
  let bestMoves = [];
  let positionsExplored = 0;
  let branchesPruned = 0;
  const currentMoves = [];

  // Cache: `${r},${c},${movesLeft}` -> Set<string> of reachable gem keys ("gr,gc")
  const bfsCache = new Map();
  const emptySet = new Set();

  function getReachableGems(startR, startC, maxDepth) {
    const cacheKey = `${startR},${startC},${maxDepth}`;
    const cached = bfsCache.get(cacheKey);
    if (cached) return cached;

    const reachableGems = new Set();
    const visited = new Set([`${startR},${startC}`]);
    const queue = [{ r: startR, c: startC, depth: 0 }];
    let head = 0;

    // Lightweight state for simulateSlide (1 move per slide, no mine penalty)
    const probeState = {
      rows: state.rows,
      cols: state.cols,
      grid: state.grid,
      ball: { r: 0, c: 0 },
      movesLeft: 1,
      collectedKeys: emptySet,
    };

    while (head < queue.length) {
      const { r, c, depth } = queue[head++];
      if (depth >= maxDepth) continue;

      probeState.ball.r = r;
      probeState.ball.c = c;

      for (let d = 0; d < 8; d++) {
        const sim = simulateSlide(probeState, d);
        if (!sim.valid) continue;

        for (const gemKey of sim.collectedNow) {
          reachableGems.add(gemKey);
        }

        const endKey = `${sim.endBall.r},${sim.endBall.c}`;
        if (!visited.has(endKey)) {
          visited.add(endKey);
          queue.push({ r: sim.endBall.r, c: sim.endBall.c, depth: depth + 1 });
        }
      }
    }

    bfsCache.set(cacheKey, reachableGems);
    return reachableGems;
  }

  function computeUpperBound() {
    const reachableGems = getReachableGems(
      state.ball.r,
      state.ball.c,
      state.movesLeft
    );
    let potential = 0;
    for (const key of reachableGems) {
      if (!state.collectedKeys.has(key)) {
        const [rStr, cStr] = key.split(',');
        potential += state.grid[Number(rStr)][Number(cStr)].value;
      }
    }
    return state.score + potential;
  }

  function dfs() {
    positionsExplored++;

    if (state.score > bestScore) {
      bestScore = state.score;
      bestMoves = [...currentMoves];
    }

    if (state.movesLeft <= 0) {
      return;
    }

    if (computeUpperBound() <= bestScore) {
      branchesPruned++;
      return;
    }

    const validMoves = getValidMoves(state);
    // Try moves with the highest immediate gem value first
    validMoves.sort((a, b) => b.gainedScore - a.gainedScore);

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
    solverId: 'branch-and-bound',
    solverName: 'Branch & Bound',
    bestScore,
    bestMoves,
    positionsExplored,
    branchesPruned,
    timeMs: performance.now() - startTime,
  };
}
