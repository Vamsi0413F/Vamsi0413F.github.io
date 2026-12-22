import { solveBacktracking } from './backtracking.js';
import { solveBranchAndBound } from './branchAndBound.js';

/**
 * Registry of available solvers.
 * Future reviews can add DP, Greedy, Divide & Conquer here without changing UI.
 */
export const SOLVERS = [
  {
    id: 'backtracking',
    name: 'Backtracking',
    solve: solveBacktracking,
  },
  {
    id: 'branch-and-bound',
    name: 'Branch & Bound',
    solve: solveBranchAndBound,
  },
];

export function getSolverById(id) {
  return SOLVERS.find(s => s.id === id) || null;
}
