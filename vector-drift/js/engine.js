/**
 * Vector Drift - Pure Game Engine
 * Shared by the UI and all solvers.
 */

export const CELL = {
  EMPTY: 'empty',
  WALL: 'wall',
  STOP: 'stop',
  GEM: 'gem',
  MINE: 'mine',
  BOOST: 'boost',
};

// 8 directions: N, NE, E, SE, S, SW, W, NW
export const DIRECTIONS = [
  { id: 0, name: 'N',  dr: -1, dc:  0, arrow: '↑', numpad: '8' },
  { id: 1, name: 'NE', dr: -1, dc:  1, arrow: '↗', numpad: '9' },
  { id: 2, name: 'E',  dr:  0, dc:  1, arrow: '→', numpad: '6' },
  { id: 3, name: 'SE', dr:  1, dc:  1, arrow: '↘', numpad: '3' },
  { id: 4, name: 'S',  dr:  1, dc:  0, arrow: '↓', numpad: '2' },
  { id: 5, name: 'SW', dr:  1, dc: -1, arrow: '↙', numpad: '1' },
  { id: 6, name: 'W',  dr:  0, dc: -1, arrow: '←', numpad: '4' },
  { id: 7, name: 'NW', dr: -1, dc: -1, arrow: '↖', numpad: '7' },
];

/**
 * Creates a fresh game state from a level definition.
 * @param {object} level
 * @returns {object} state
 */
export function createGameState(level) {
  const rows = level.rows ?? level.size ?? 8;
  const cols = level.cols ?? level.size ?? 10;
  const grid = level.grid.map(row =>
    row.map(cell => ({ ...cell }))
  );

  let totalGemValue = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c].type === CELL.GEM) {
        totalGemValue += grid[r][c].value;
      }
    }
  }

  return {
    rows,
    cols,
    grid,
    ball: { r: level.start.r, c: level.start.c },
    movesLeft: level.maxMoves ?? 7,
    maxMoves: level.maxMoves ?? 7,
    score: 0,
    totalGemValue,
    collectedKeys: new Set(),
    history: [],
  };
}

/**
 * Clones a game state (used when passing state to workers or snapshots).
 */
export function cloneState(state) {
  return {
    rows: state.rows,
    cols: state.cols,
    grid: state.grid.map(row => row.map(cell => ({ ...cell }))),
    ball: { r: state.ball.r, c: state.ball.c },
    movesLeft: state.movesLeft,
    maxMoves: state.maxMoves,
    score: state.score,
    totalGemValue: state.totalGemValue,
    collectedKeys: new Set(state.collectedKeys),
    history: state.history.map(h => ({
      ...h,
      ball: { ...h.ball },
      collectedNow: [...h.collectedNow],
    })),
  };
}

/**
 * Simulates a slide in `dirIndex` without mutating `state`.
 * Returns { valid, path, endBall, gainedScore, collectedNow, hitMine, moveCost }.
 */
export function simulateSlide(state, dirIndex) {
  if (state.movesLeft <= 0) {
    return { valid: false };
  }

  const { rows, cols, grid, ball, collectedKeys } = state;
  let r = ball.r;
  let c = ball.c;
  let dir = dirIndex;

  const path = [{ r, c }];
  const visitedBoostStates = new Set();
  const collectedNow = [];
  const collectedNowSet = new Set();
  let gainedScore = 0;
  let hitMine = false;

  while (true) {
    const { dr, dc } = DIRECTIONS[dir];
    const nr = r + dr;
    const nc = c + dc;

    // Outside grid or wall -> stop before it
    if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) {
      break;
    }
    const nextCell = grid[nr][nc];
    if (nextCell.type === CELL.WALL) {
      break;
    }

    // Move into (nr, nc)
    r = nr;
    c = nc;
    path.push({ r, c });

    // Collect gem if present and not already collected
    if (nextCell.type === CELL.GEM) {
      const key = `${r},${c}`;
      if (!collectedKeys.has(key) && !collectedNowSet.has(key)) {
        collectedNowSet.add(key);
        collectedNow.push(key);
        gainedScore += nextCell.value;
      }
    }

    // Stop square -> end slide
    if (nextCell.type === CELL.STOP) {
      break;
    }

    // Mine -> end slide, extra 2 moves
    if (nextCell.type === CELL.MINE) {
      hitMine = true;
      break;
    }

    // Boost pad -> change direction immediately; if (r, c, dir) repeats, end slide
    if (nextCell.type === CELL.BOOST) {
      dir = nextCell.dir;
      const boostKey = `${r},${c},${dir}`;
      if (visitedBoostStates.has(boostKey)) {
        break;
      }
      visitedBoostStates.add(boostKey);
    }
  }

  // A direction that does not move the ball is invalid
  if (r === ball.r && c === ball.c) {
    return { valid: false };
  }

  const moveCost = hitMine ? 3 : 1;

  return {
    valid: true,
    dirIndex,
    path,
    endBall: { r, c },
    gainedScore,
    collectedNow,
    hitMine,
    moveCost,
  };
}

/**
 * Applies a simulated move (or dirIndex) to `state` in-place and pushes to history.
 * Returns the simulation result, or null if invalid.
 */
export function applyMove(state, dirIndexOrSim) {
  const sim = typeof dirIndexOrSim === 'number'
    ? simulateSlide(state, dirIndexOrSim)
    : dirIndexOrSim;

  if (!sim || !sim.valid) return null;

  state.history.push({
    ball: { r: state.ball.r, c: state.ball.c },
    movesLeft: state.movesLeft,
    score: state.score,
    collectedNow: sim.collectedNow,
  });

  state.ball.r = sim.endBall.r;
  state.ball.c = sim.endBall.c;
  state.score += sim.gainedScore;
  state.movesLeft = Math.max(0, state.movesLeft - sim.moveCost);

  for (const key of sim.collectedNow) {
    state.collectedKeys.add(key);
  }

  return sim;
}

/**
 * Undoes the last move in-place. Returns true if undone, false if history is empty.
 */
export function undoMove(state) {
  if (state.history.length === 0) return false;
  const prev = state.history.pop();
  state.ball.r = prev.ball.r;
  state.ball.c = prev.ball.c;
  state.movesLeft = prev.movesLeft;
  state.score = prev.score;
  for (const key of prev.collectedNow) {
    state.collectedKeys.delete(key);
  }
  return true;
}

/**
 * Returns all valid move simulations from the current state.
 */
export function getValidMoves(state) {
  if (state.movesLeft <= 0) return [];
  const moves = [];
  for (let d = 0; d < 8; d++) {
    const sim = simulateSlide(state, d);
    if (sim.valid) {
      moves.push(sim);
    }
  }
  return moves;
}

/**
 * Returns the total value of uncollected gems remaining on the board.
 */
export function getRemainingGemValue(state) {
  let collectedValue = 0;
  for (const key of state.collectedKeys) {
    const [rStr, cStr] = key.split(',');
    const r = Number(rStr);
    const c = Number(cStr);
    collectedValue += state.grid[r][c].value;
  }
  return state.totalGemValue - collectedValue;
}
