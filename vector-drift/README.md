# Vector Drift — DAA Case Study (Review 1)

A web puzzle game inspired by Simon Tatham's *Inertia*, built with plain HTML, CSS, and JavaScript (ES modules) with zero frameworks.

## Project Structure

- `index.html` — Main UI layout
- `css/styles.css` — Styling and smooth ball slide transitions
- `js/engine.js` — Pure game rules shared by UI and all solvers
- `js/levels.js` — 3 hand-made 10×8 (cols × rows) levels (Easy, Minefield, Boost-Pad Traps)
- `js/solvers/backtracking.js` — Pure Backtracking solver
- `js/solvers/branchAndBound.js` — Branch and Bound solver
- `js/solvers/registry.js` — Solver registry for future reviews
- `js/worker.js` — Web Worker for non-blocking solver execution
- `js/main.js` — UI controller
- `tests/engine.test.mjs` — Unit tests (`node --test`)

---

## Algorithms Explained

### 1. Backtracking
- **How it works:** Explores the entire search tree of valid 8-directional slides up to $M$ moves using depth-first search (DFS). For each valid direction, it applies the move, recurses, and then undoes the move. No branches are pruned.
- **Time Complexity:** $O(b^M)$ in the worst case, where $b \le 8$ is the branching factor (number of valid directions per state) and $M$ is the move budget (default $7$).
- **Space Complexity:** $O(M)$ for the recursion call stack and move history.
- **Merits:**
  - Simple to implement and verify.
  - Guaranteed to find the exact global optimum.
- **Demerits:**
  - Explores every reachable state regardless of whether it can beat the current best score, leading to high node counts as $M$ grows.

### 2. Branch and Bound
- **How it works:** Uses the same DFS structure as Backtracking, but computes a tight **upper bound** at each node using a **breadth-first search (BFS)** over ball positions:
  $$\text{upperBound} = \text{currentScore} + \sum_{g \in \text{BFS}(r, c, \text{movesLeft}) \setminus \text{collected}} \text{value}(g)$$
  The BFS uses the exact same slide rules (walls, stops, mines, boost pads), counting every slide as 1 move and ignoring extra mine penalties so the bound never underestimates. Results are cached by `(r, c, movesLeft)` as a set of reachable gem coordinates. If $\text{upperBound} \le \text{bestScore}$, the branch is **pruned** immediately. Valid moves are also ordered by highest immediate gem value first.
- **Time Complexity:** $O(b^M)$ worst-case, but typically explores far fewer nodes in practice due to pruning and move ordering.
- **Space Complexity:** $O(M)$ for the recursion stack and move history.
- **Merits:**
  - Guaranteed to return the exact same optimal score as Backtracking.
  - Significantly reduces positions explored and runtime when high-value paths are found early.
- **Demerits:**
  - Slight per-node overhead for computing the upper bound and sorting candidate moves.
  - In worst-case boards where all gems are unreachable or tied, pruning may be minimal.

---

## Running Locally & Testing

Start a local static server from the `vector-drift` directory:

```bash
npx serve .
```

Run the unit tests with Node.js (v18+):

```bash
node --test tests/engine.test.mjs
```
