import { CELL } from './engine.js';

/**
 * Helper to parse a 10x8 (cols x rows) ASCII map into a grid.
 * Legend:
 *  . = empty
 *  # = wall
 *  S = stop square
 *  1, 3, 5 = gem with value 1, 3, 5
 *  M = mine
 *  ^ > v < = boost pad N, E, S, W
 */
function parseGrid(rows, overrides = {}) {
  const dirMap = {
    '^': 0, // N
    '>': 2, // E
    'v': 4, // S
    '<': 6, // W
  };

  return rows.map((rowStr, r) =>
    rowStr.split('').map((ch, c) => {
      const key = `${r},${c}`;
      if (overrides[key]) return { ...overrides[key] };
      if (ch === '#') return { type: CELL.WALL };
      if (ch === 'S') return { type: CELL.STOP };
      if (ch === 'M') return { type: CELL.MINE };
      if (ch === '1' || ch === '3' || ch === '5') {
        return { type: CELL.GEM, value: Number(ch) };
      }
      if (dirMap[ch] !== undefined) {
        return { type: CELL.BOOST, dir: dirMap[ch] };
      }
      return { type: CELL.EMPTY };
    })
  );
}

export const LEVELS = [
  {
    id: 'easy',
    name: 'Level 1: Easy Drift',
    description: 'Open 10×8 lanes with stop squares and gems. Grid edges act as walls.',
    rows: 8,
    cols: 10,
    maxMoves: 7,
    start: { r: 0, c: 0 },
    grid: parseGrid([
      '..1..S..3.',
      '.#..M.#...',
      '..S..5..1.',
      '...#M...#.',
      '.3..S..1..',
      '..#..M.#..',
      '.1..5..S..',
      '...#M.3...',
    ]),
  },
  {
    id: 'medium',
    name: 'Level 2: Minefield',
    description: 'Dense 10×8 grid (~20% walls, mines, gems, stops). Mines cost 2 extra moves.',
    rows: 8,
    cols: 10,
    maxMoves: 7,
    start: { r: 3, c: 4 },
    grid: parseGrid([
      '1#S.M3.#1S',
      '.M.1#S.M.5',
      'S.#5.M1#S.',
      '3M..S.#.M1',
      '.#1M.5S#..',
      'S.M#1.M.3S',
      '5#S.M3#S.M',
      '.M1#S..M5#',
    ]),
  },
  {
    id: 'boost-traps',
    name: 'Level 3: Boost-Pad Traps',
    description: 'Dense 10×8 grid with boost-pad redirects and loops.',
    rows: 8,
    cols: 10,
    maxMoves: 7,
    start: { r: 0, c: 0 },
    grid: parseGrid([
      '.1>S.M3#5S',
      '#M.v1#S.M.',
      'S.5.#.M<1S',
      '3M^S.5#..M',
      '.#1M>v.S3#',
      'S.M#^<.M1S',
      '5#S.M3#S.M',
      '.M1#S..M5#',
    ]),
  },
];
