import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import {
  CELL,
  DIRECTIONS,
  createGameState,
  simulateSlide,
  applyMove,
  undoMove,
} from './engine.js';
import { LEVELS } from './levels.js';
import { SOLVERS } from './solvers/registry.js';

// DOM Elements
const container = document.getElementById('canvas-container');
const levelSelect = document.getElementById('level-select');
const levelDesc = document.getElementById('level-desc');
const scoreEl = document.getElementById('score-value');
const optimalEl = document.getElementById('optimal-value');
const movesEl = document.getElementById('moves-value');
const undoBtn = document.getElementById('undo-btn');
const dpadUndoBtn = document.getElementById('dpad-undo-btn');
const restartBtn = document.getElementById('restart-btn');
const topViewBtn = document.getElementById('top-view-btn');
const resetCamBtn = document.getElementById('reset-cam-btn');
const dpadEl = document.getElementById('dpad');
const solverSelect = document.getElementById('solver-select');
const solveBtn = document.getElementById('solve-btn');
const cancelBtn = document.getElementById('cancel-btn');
const replayBtn = document.getElementById('replay-btn');
const solverStatusEl = document.getElementById('solver-status');
const comparisonBody = document.getElementById('comparison-body');

// Game State
let currentLevel = LEVELS[0];
let state = createGameState(currentLevel);
let isAnimating = false;
let activeWorker = null;
let lastSolution = null;
const comparisonResults = new Map();

// Populate dropdowns
for (const lvl of LEVELS) {
  const opt = document.createElement('option');
  opt.value = lvl.id;
  opt.textContent = lvl.name;
  levelSelect.appendChild(opt);
}
for (const solver of SOLVERS) {
  const opt = document.createElement('option');
  opt.value = solver.id;
  opt.textContent = solver.name;
  solverSelect.appendChild(opt);
}

// ==========================================
// Three.js Scene Setup
// ==========================================
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x040711);

const camera = new THREE.PerspectiveCamera(
  45,
  window.innerWidth / window.innerHeight,
  0.1,
  200
);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI / 2 - 0.05;
controls.minDistance = 6;
controls.maxDistance = 30;

// Lighting
const ambientLight = new THREE.AmbientLight(0xbbe6ff, 0.85);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 1.3);
dirLight.position.set(8, 16, 10);
scene.add(dirLight);

const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.6);
rimLight.position.set(-10, 6, -8);
scene.add(rimLight);

// Subtle space starfield
{
  const starGeo = new THREE.BufferGeometry();
  const starCount = 450;
  const positions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount * 3; i++) {
    positions[i] = (Math.random() - 0.5) * 120;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const starMat = new THREE.PointsMaterial({ color: 0x94a3b8, size: 0.18, transparent: true, opacity: 0.65 });
  scene.add(new THREE.Points(starGeo, starMat));
}

// Groups
const boardGroup = new THREE.Group();
const solutionGroup = new THREE.Group();
const effectsGroup = new THREE.Group();
scene.add(boardGroup);
scene.add(solutionGroup);
scene.add(effectsGroup);

// Dynamic scene references
let ballMesh = null;
let gemMeshes = new Map(); // "r,c" -> { group, baseScale }
let mineMeshes = [];
let boostMeshes = [];
let trailPoints = [];
let trailLine = null;
const particles = [];

const CELL_SIZE = 1.0;

function cellToWorld(r, c) {
  const x = (c - (state.cols - 1) / 2) * CELL_SIZE;
  const z = (r - (state.rows - 1) / 2) * CELL_SIZE;
  return new THREE.Vector3(x, 0, z);
}

function createTextSprite(text, color = '#ffffff', scale = 0.45) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 74px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillText(text, 66, 68);
  ctx.fillStyle = color;
  ctx.fillText(text, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scale, scale, 1);
  return sprite;
}

function buildBoard3D() {
  boardGroup.clear();
  gemMeshes.clear();
  mineMeshes = [];
  boostMeshes = [];

  const { rows, cols, grid } = state;
  const width = cols * CELL_SIZE;
  const depth = rows * CELL_SIZE;

  // Frosted-ice slab
  const slabGeo = new THREE.BoxGeometry(width + 0.3, 0.36, depth + 0.3);
  const slabMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f2942,
    roughness: 0.18,
    metalness: 0.1,
    clearcoat: 0.9,
    clearcoatRoughness: 0.15,
    transparent: true,
    opacity: 0.92,
  });
  const slab = new THREE.Mesh(slabGeo, slabMat);
  slab.position.y = -0.19;
  slab.name = 'board-slab';
  boardGroup.add(slab);

  // Glowing edge frame
  const edgesGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(width + 0.32, 0.38, depth + 0.32));
  const edgesMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
  const edgeLines = new THREE.LineSegments(edgesGeo, edgesMat);
  edgeLines.position.y = -0.19;
  boardGroup.add(edgeLines);

  // Subtle grid lines
  const gridPoints = [];
  for (let r = 0; r <= rows; r++) {
    const z = (r - rows / 2) * CELL_SIZE;
    gridPoints.push(new THREE.Vector3(-width / 2, 0.005, z));
    gridPoints.push(new THREE.Vector3(width / 2, 0.005, z));
  }
  for (let c = 0; c <= cols; c++) {
    const x = (c - cols / 2) * CELL_SIZE;
    gridPoints.push(new THREE.Vector3(x, 0.005, -depth / 2));
    gridPoints.push(new THREE.Vector3(x, 0.005, depth / 2));
  }
  const gridGeo = new THREE.BufferGeometry().setFromPoints(gridPoints);
  const gridMat = new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.2 });
  boardGroup.add(new THREE.LineSegments(gridGeo, gridMat));

  // Shared geometries
  const wallGeo = new THREE.BoxGeometry(0.88, 0.55, 0.88);
  const wallMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    roughness: 0.2,
    metalness: 0.05,
    transparent: true,
    opacity: 0.78,
    clearcoat: 0.8,
  });

  const stopGeo = new THREE.TorusGeometry(0.32, 0.04, 12, 28);
  const stopMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

  // Cells
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = grid[r][c];
      const pos = cellToWorld(r, c);

      if (cell.type === CELL.WALL) {
        const wall = new THREE.Mesh(wallGeo, wallMat);
        wall.position.set(pos.x, 0.275, pos.z);
        boardGroup.add(wall);
      } else if (cell.type === CELL.STOP) {
        const ring = new THREE.Mesh(stopGeo, stopMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(pos.x, 0.02, pos.z);
        boardGroup.add(ring);
      } else if (cell.type === CELL.GEM) {
        const gemGroup = new THREE.Group();
        gemGroup.position.set(pos.x, 0.32, pos.z);

        const colorMap = { 1: 0x22d3ee, 3: 0xc084fc, 5: 0xfbbf24 };
        const scaleMap = { 1: 0.22, 3: 0.28, 5: 0.35 };
        const color = colorMap[cell.value] || 0x22d3ee;
        const size = scaleMap[cell.value] || 0.25;

        const crystalGeo = new THREE.OctahedronGeometry(size, 0);
        const crystalMat = new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.55,
          roughness: 0.15,
          metalness: 0.3,
        });
        const crystal = new THREE.Mesh(crystalGeo, crystalMat);
        gemGroup.add(crystal);

        const label = createTextSprite(String(cell.value), '#ffffff', 0.42);
        label.position.set(0, size + 0.25, 0);
        gemGroup.add(label);

        boardGroup.add(gemGroup);
        gemMeshes.set(`${r},${c}`, { group: gemGroup, crystal });
      } else if (cell.type === CELL.MINE) {
        const mineGroup = new THREE.Group();
        mineGroup.position.set(pos.x, 0.26, pos.z);

        const core = new THREE.Mesh(
          new THREE.SphereGeometry(0.24, 16, 16),
          new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.4, metalness: 0.6 })
        );
        mineGroup.add(core);

        const spikeGeo = new THREE.ConeGeometry(0.06, 0.2, 8);
        const spikeMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.7 });
        const dirs = [
          [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0],
          [0, 0, 1], [0, 0, -1],
        ];
        for (const [dx, dy, dz] of dirs) {
          const spike = new THREE.Mesh(spikeGeo, spikeMat);
          spike.position.set(dx * 0.24, dy * 0.24, dz * 0.24);
          spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz));
          mineGroup.add(spike);
        }

        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.08, 10, 10),
          new THREE.MeshBasicMaterial({ color: 0xef4444 })
        );
        beacon.position.y = 0.22;
        mineGroup.add(beacon);

        boardGroup.add(mineGroup);
        mineMeshes.push({ group: mineGroup, beacon });
      } else if (cell.type === CELL.BOOST) {
        const boostGroup = new THREE.Group();
        boostGroup.position.set(pos.x, 0.03, pos.z);

        const arrowShape = new THREE.Shape();
        arrowShape.moveTo(0, 0.3);
        arrowShape.lineTo(0.22, -0.05);
        arrowShape.lineTo(0.08, -0.05);
        arrowShape.lineTo(0.08, -0.28);
        arrowShape.lineTo(-0.08, -0.28);
        arrowShape.lineTo(-0.08, -0.05);
        arrowShape.lineTo(-0.22, -0.05);
        arrowShape.closePath();

        const arrowGeo = new THREE.ShapeGeometry(arrowShape);
        const arrowMat = new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
        });
        const arrow = new THREE.Mesh(arrowGeo, arrowMat);
        arrow.rotation.x = -Math.PI / 2;

        const d = DIRECTIONS[cell.dir];
        const angle = Math.atan2(d.dc, -d.dr);
        boostGroup.rotation.y = -angle;
        boostGroup.add(arrow);

        boardGroup.add(boostGroup);
        boostMeshes.push({ group: boostGroup, dir: d, basePos: pos.clone() });
      }
    }
  }

  // Metallic Ball
  const ballGeo = new THREE.SphereGeometry(0.3, 24, 24);
  const ballMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.88,
    roughness: 0.14,
    emissive: 0x0284c7,
    emissiveIntensity: 0.25,
  });
  ballMesh = new THREE.Mesh(ballGeo, ballMat);
  const startPos = cellToWorld(state.ball.r, state.ball.c);
  ballMesh.position.set(startPos.x, 0.3, startPos.z);
  boardGroup.add(ballMesh);

  // Trail line
  trailPoints = [ballMesh.position.clone()];
  const trailGeo = new THREE.BufferGeometry().setFromPoints(trailPoints);
  const trailMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7 });
  trailLine = new THREE.Line(trailGeo, trailMat);
  boardGroup.add(trailLine);

  syncCollectedGems();
}

function syncCollectedGems() {
  for (const [key, obj] of gemMeshes.entries()) {
    obj.group.visible = !state.collectedKeys.has(key);
  }
}

function spawnBurst(pos, color, count = 16) {
  const geo = new THREE.SphereGeometry(0.06, 6, 6);
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(geo, mat.clone());
    mesh.position.copy(pos);
    const vel = new THREE.Vector3(
      (Math.random() - 0.5) * 0.12,
      Math.random() * 0.12 + 0.03,
      (Math.random() - 0.5) * 0.12
    );
    effectsGroup.add(mesh);
    particles.push({ mesh, vel, life: 1.0 });
  }
}

function setCameraAngled() {
  camera.position.set(0, 9.5, 10.5);
  controls.target.set(0, 0, 0);
  controls.update();
}

function setCameraTop() {
  camera.position.set(0, 14, 0.01);
  controls.target.set(0, 0, 0);
  controls.update();
}

setCameraAngled();

// ==========================================
// Game Actions & Animation
// ==========================================
function updateHUD() {
  scoreEl.textContent = state.score;
  movesEl.textContent = state.movesLeft;
  const noHistory = state.history.length === 0;
  undoBtn.disabled = isAnimating || noHistory;
  dpadUndoBtn.disabled = isAnimating || noHistory;
  restartBtn.disabled = isAnimating;
}

function clearSolutionVisuals() {
  solutionGroup.clear();
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function handleMove(dirIndex, isReplay = false) {
  if (isAnimating) return;
  if (!isReplay) {
    clearSolutionVisuals();
  }
  const sim = simulateSlide(state, dirIndex);
  if (!sim.valid) return;

  isAnimating = true;
  updateHUD();

  trailPoints = [ballMesh.position.clone()];
  const collectedDuringSlide = new Set();

  for (let i = 1; i < sim.path.length; i++) {
    const prev = cellToWorld(sim.path[i - 1].r, sim.path[i - 1].c);
    const next = cellToWorld(sim.path[i].r, sim.path[i].c);
    const stepVec = next.clone().sub(prev);
    const rollAxis = new THREE.Vector3(stepVec.z, 0, -stepVec.x).normalize();

    const subSteps = 4;
    for (let s = 1; s <= subSteps; s++) {
      const t = s / subSteps;
      ballMesh.position.set(
        prev.x + stepVec.x * t,
        0.3,
        prev.z + stepVec.z * t
      );
      if (rollAxis.lengthSq() > 0) {
        ballMesh.rotateOnWorldAxis(rollAxis, (stepVec.length() / 0.3) / subSteps);
      }
      trailPoints.push(ballMesh.position.clone());
      trailLine.geometry.setFromPoints(trailPoints);
      await sleep(16);
    }

    const key = `${sim.path[i].r},${sim.path[i].c}`;
    if (gemMeshes.has(key) && !state.collectedKeys.has(key) && !collectedDuringSlide.has(key)) {
      collectedDuringSlide.add(key);
      gemMeshes.get(key).group.visible = false;
      spawnBurst(next.clone().setY(0.35), 0x38bdf8, 18);
    }
  }

  if (sim.hitMine) {
    const endPos = cellToWorld(sim.endBall.r, sim.endBall.c);
    spawnBurst(endPos.setY(0.35), 0xef4444, 24);
  }

  applyMove(state, sim);
  isAnimating = false;
  syncCollectedGems();
  updateHUD();
}

function loadLevel(levelId) {
  cancelSolver();
  clearSolutionVisuals();
  currentLevel = LEVELS.find(l => l.id === levelId) || LEVELS[0];
  levelDesc.textContent = currentLevel.description;
  state = createGameState(currentLevel);
  lastSolution = null;
  comparisonResults.clear();
  optimalEl.textContent = '—';
  replayBtn.disabled = true;
  solverStatusEl.textContent = 'Ready';
  renderComparisonTable();
  buildBoard3D();
  updateHUD();
}

function cancelSolver() {
  if (activeWorker) {
    activeWorker.terminate();
    activeWorker = null;
    solveBtn.disabled = false;
    cancelBtn.disabled = true;
    solverStatusEl.textContent = 'Cancelled';
  }
}

function runSolver() {
  if (activeWorker || isAnimating) return;

  const selectedId = solverSelect.value;
  const queue = [selectedId];
  for (const s of SOLVERS) {
    if (s.id !== selectedId && !comparisonResults.has(s.id)) {
      queue.push(s.id);
    }
  }

  solveBtn.disabled = true;
  cancelBtn.disabled = false;

  const startState = createGameState(currentLevel);
  const stateData = {
    ...startState,
    collectedKeys: Array.from(startState.collectedKeys),
  };

  function runNext(index) {
    if (index >= queue.length) {
      activeWorker = null;
      solveBtn.disabled = false;
      cancelBtn.disabled = true;
      return;
    }

    const solverId = queue[index];
    solverStatusEl.textContent = `Solving (${solverId})...`;
    activeWorker = new Worker('js/worker.js', { type: 'module' });

    activeWorker.onmessage = (event) => {
      const { result, error } = event.data;
      activeWorker.terminate();
      activeWorker = null;

      if (error) {
        solveBtn.disabled = false;
        cancelBtn.disabled = true;
        solverStatusEl.textContent = `Error: ${error}`;
        return;
      }

      if (solverId === selectedId) {
        lastSolution = result;
        optimalEl.textContent = result.bestScore;
        replayBtn.disabled = result.bestMoves.length === 0;
      }
      comparisonResults.set(result.solverId, result);
      renderComparisonTable();
      solverStatusEl.textContent = `Done (${result.timeMs.toFixed(1)} ms)`;
      runNext(index + 1);
    };

    activeWorker.onerror = (err) => {
      activeWorker.terminate();
      activeWorker = null;
      solveBtn.disabled = false;
      cancelBtn.disabled = true;
      solverStatusEl.textContent = `Worker error: ${err.message}`;
    };

    activeWorker.postMessage({ solverId, stateData });
  }

  runNext(0);
}

function renderComparisonTable() {
  if (comparisonResults.size === 0) {
    comparisonBody.innerHTML =
      '<tr><td colspan="5" class="empty-row">Run a solver to compare</td></tr>';
    return;
  }

  comparisonBody.innerHTML = '';
  for (const res of comparisonResults.values()) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${res.solverName}</td>
      <td><strong>${res.bestScore}</strong></td>
      <td>${res.positionsExplored.toLocaleString()}</td>
      <td>${res.branchesPruned.toLocaleString()}</td>
      <td>${res.timeMs.toFixed(1)}</td>
    `;
    comparisonBody.appendChild(tr);
  }
}

async function replaySolution() {
  if (!lastSolution || isAnimating) return;
  clearSolutionVisuals();
  state = createGameState(currentLevel);
  buildBoard3D();
  updateHUD();
  await sleep(250);

  const linePoints = [cellToWorld(state.ball.r, state.ball.c).setY(0.12)];
  const lineGeo = new THREE.BufferGeometry().setFromPoints(linePoints);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xfbbf24, linewidth: 2 });
  const solLine = new THREE.Line(lineGeo, lineMat);
  solutionGroup.add(solLine);

  let stepNum = 1;
  for (const dirIndex of lastSolution.bestMoves) {
    const sim = simulateSlide(state, dirIndex);
    await handleMove(dirIndex, true);

    for (let i = 1; i < sim.path.length; i++) {
      linePoints.push(cellToWorld(sim.path[i].r, sim.path[i].c).setY(0.12));
    }
    solLine.geometry.setFromPoints(linePoints);

    const markerPos = cellToWorld(sim.endBall.r, sim.endBall.c).setY(0.72);
    const badge = createTextSprite(`M${stepNum++}`, '#fbbf24', 0.34);
    badge.position.copy(markerPos);
    solutionGroup.add(badge);

    await sleep(160);
  }
}

// ==========================================
// Camera-Relative Numpad & Click-to-Move
// ==========================================
const KEY_SCREEN_DIR = {
  '8': { sx: 0, sy: 1 },   'w': { sx: 0, sy: 1 },   'ArrowUp': { sx: 0, sy: 1 },
  '9': { sx: 1, sy: 1 },   'e': { sx: 1, sy: 1 },
  '6': { sx: 1, sy: 0 },   'd': { sx: 1, sy: 0 },   'ArrowRight': { sx: 1, sy: 0 },
  '3': { sx: 1, sy: -1 },  'c': { sx: 1, sy: -1 },
  '2': { sx: 0, sy: -1 },  'x': { sx: 0, sy: -1 },  'ArrowDown': { sx: 0, sy: -1 },
  '1': { sx: -1, sy: -1 }, 'z': { sx: -1, sy: -1 },
  '4': { sx: -1, sy: 0 },  'a': { sx: -1, sy: 0 },  'ArrowLeft': { sx: -1, sy: 0 },
  '7': { sx: -1, sy: 1 },  'q': { sx: -1, sy: 1 },
};

function screenDirToGridDir(sx, sy) {
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  forward.y = 0;
  if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
  forward.normalize();

  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();

  // Desired world vector on XZ plane
  const worldVec = new THREE.Vector3()
    .addScaledVector(right, sx)
    .addScaledVector(forward, sy)
    .normalize();

  let bestDir = 0;
  let bestDot = -Infinity;
  for (const d of DIRECTIONS) {
    // Grid: dr -> +z, dc -> +x
    const dirVec = new THREE.Vector3(d.dc, 0, d.dr).normalize();
    const dot = worldVec.dot(dirVec);
    if (dot > bestDot) {
      bestDot = dot;
      bestDir = d.id;
    }
  }
  return bestDir;
}

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let pointerDownPos = { x: 0, y: 0 };

renderer.domElement.addEventListener('pointerdown', (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY };
});

renderer.domElement.addEventListener('pointerup', (e) => {
  const dx = e.clientX - pointerDownPos.x;
  const dy = e.clientY - pointerDownPos.y;
  if (Math.hypot(dx, dy) > 5) return; // Ignore orbit drags

  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const hit = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(boardPlane, hit)) {
    const c = Math.round(hit.x / CELL_SIZE + (state.cols - 1) / 2);
    const r = Math.round(hit.z / CELL_SIZE + (state.rows - 1) / 2);
    if (r >= 0 && r < state.rows && c >= 0 && c < state.cols) {
      const dr = Math.sign(r - state.ball.r);
      const dc = Math.sign(c - state.ball.c);
      if (dr !== 0 || dc !== 0) {
        const dir = DIRECTIONS.find(d => d.dr === dr && d.dc === dc);
        if (dir) handleMove(dir.id);
      }
    }
  }
});

// Event Listeners
levelSelect.addEventListener('change', (e) => loadLevel(e.target.value));
topViewBtn.addEventListener('click', setCameraTop);
resetCamBtn.addEventListener('click', setCameraAngled);

function performUndo() {
  if (isAnimating) return;
  clearSolutionVisuals();
  if (undoMove(state)) {
    const pos = cellToWorld(state.ball.r, state.ball.c);
    ballMesh.position.set(pos.x, 0.3, pos.z);
    syncCollectedGems();
    updateHUD();
  }
}

function performRestart() {
  if (isAnimating) return;
  clearSolutionVisuals();
  state = createGameState(currentLevel);
  buildBoard3D();
  updateHUD();
}

undoBtn.addEventListener('click', performUndo);
dpadUndoBtn.addEventListener('click', performUndo);
restartBtn.addEventListener('click', performRestart);

dpadEl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-dir]');
  if (!btn) return;
  const dirInfo = DIRECTIONS[Number(btn.dataset.dir)];
  if (!dirInfo) return;
  handleMove(screenDirToGridDir(dirInfo.dc, -dirInfo.dr));
});

document.addEventListener('keydown', (e) => {
  if (e.repeat || isAnimating) return;
  if (e.target.tagName === 'SELECT') return;

  const keyLower = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (keyLower === 's') {
    e.preventDefault();
    performUndo();
    return;
  }
  if (keyLower === 'r') {
    e.preventDefault();
    performRestart();
    return;
  }
  if (keyLower === 't') {
    e.preventDefault();
    setCameraTop();
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    runSolver();
    return;
  }

  const screenDir = KEY_SCREEN_DIR[keyLower];
  if (screenDir) {
    e.preventDefault();
    handleMove(screenDirToGridDir(screenDir.sx, screenDir.sy));
  }
});

solveBtn.addEventListener('click', runSolver);
cancelBtn.addEventListener('click', cancelSolver);
replayBtn.addEventListener('click', replaySolution);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Render Loop
function animate(time) {
  requestAnimationFrame(animate);
  const t = time * 0.001;

  for (const { group, crystal } of gemMeshes.values()) {
    if (group.visible) {
      crystal.rotation.y = t * 1.6;
      group.position.y = 0.32 + Math.sin(t * 2.5) * 0.04;
    }
  }

  for (const { beacon } of mineMeshes) {
    const pulse = 0.7 + 0.5 * Math.sin(t * 6);
    beacon.scale.setScalar(pulse);
  }

  for (const { group, dir, basePos } of boostMeshes) {
    const offset = ((t * 1.4) % 1) * 0.14 - 0.07;
    group.position.x = basePos.x + dir.dc * offset;
    group.position.z = basePos.z + dir.dr * offset;
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.mesh.position.add(p.vel);
    p.vel.y -= 0.004;
    p.life -= 0.03;
    p.mesh.material.opacity = Math.max(0, p.life);
    if (p.life <= 0) {
      effectsGroup.remove(p.mesh);
      particles.splice(i, 1);
    }
  }

  controls.update();
  renderer.render(scene, camera);
}

loadLevel(currentLevel.id);
requestAnimationFrame(animate);
