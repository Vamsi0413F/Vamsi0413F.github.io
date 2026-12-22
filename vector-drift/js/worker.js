import { getSolverById } from './solvers/registry.js';

self.onmessage = (event) => {
  const { solverId, stateData } = event.data;
  const solver = getSolverById(solverId);
  if (!solver) {
    self.postMessage({ error: `Unknown solver: ${solverId}` });
    return;
  }

  // Rehydrate Set from serialized array
  const state = {
    ...stateData,
    collectedKeys: new Set(stateData.collectedKeys),
  };

  try {
    const result = solver.solve(state);
    self.postMessage({ result });
  } catch (err) {
    self.postMessage({ error: err.message || 'Solver failed' });
  }
};
