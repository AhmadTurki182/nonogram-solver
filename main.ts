// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Written from scratch in this session (after the competition opened).
// Approach: exact line solving by forward/backward DP over block
// placements, propagated to a fixed point, then depth-first search that
// branches on a cell of the most-constrained line. All work budgets are
// counted in search nodes and line solves, never by the wall clock, so
// two executions write byte-identical output. A puzzle whose search
// budget runs out is answered with its partial grid (unknowns empty):
// always a valid-format answer, worth 0 for that instance instead of
// breaking the whole set.
// Reads /input/<id>/puzzle.txt, writes /output/<id>/solution.txt.
// Node 22, plain JavaScript (erasable syntax only), no dependencies.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0, FILLED = 1, EMPTY = 2;

// Deterministic work budgets (counts, never the clock).
const NODES_PER_PUZZLE = 60000;   // search nodes allowed per puzzle
const NODES_TOTAL = 200000;       // search nodes allowed across the set
const LINE_SOLVES_TOTAL = 600000; // line solves allowed across the set
// Per-puzzle line-solve cap by size: the big loose puzzles (60-70 a side)
// cannot be solved by cell/line search at all (a single guess cascades
// to ~1 cell and never contradicts), so they get a small cap to keep the
// whole set well inside the 60 s wall; the medium puzzles get room to
// finish their probing + search.
function lineSolveCapFor(W, H) {
  const cells = W * H;
  if (cells <= 1200) return 200000;
  if (cells <= 2500) return 150000;
  return 60000;
}

let nodesUsed = 0;
let lineSolvesUsed = 0;
let lineSolvesHere = 0;
let lineSolvesCapHere = 60000;

function outOfWork() {
  return lineSolvesUsed >= LINE_SOLVES_TOTAL || lineSolvesHere >= lineSolvesCapHere;
}

// ---- scratch buffers, grown on demand ----
let _F = new Uint8Array(0);
let _B = new Uint8Array(0);
let _pref = new Int32Array(0);
let _diff = new Int32Array(0);

function ensureScratch(n, k) {
  const need = (n + 1) * (k + 1);
  if (_F.length < need) { _F = new Uint8Array(need); _B = new Uint8Array(need); }
  if (_pref.length < n + 1) { _pref = new Int32Array(n + 1); _diff = new Int32Array(n + 1); }
}

// Solve one line exactly.
// cells: Int8Array length n (UNKNOWN/FILLED/EMPTY). clue: number[].
// out: Int8Array length n; forced cells written as FILLED/EMPTY, the rest 0.
// Returns 1 when the line is consistent, 0 on contradiction.
function solveLine(cells, clue, n, out) {
  const k = clue.length;
  const W = k + 1;
  ensureScratch(n, k);
  const F = _F, B = _B, pref = _pref, diff = _diff;
  lineSolvesUsed++;
  lineSolvesHere++;
  const canF = (i) => cells[i] !== EMPTY;
  const canE = (i) => cells[i] !== FILLED;
  pref[0] = 0;
  for (let i = 0; i < n; i++) pref[i + 1] = pref[i] + (canF(i) ? 1 : 0);
  // Zero the cells the recurrences never write: F[0][j>=1] and B[n][j<k]
  // (the scratch buffers are reused across lines of different sizes).
  for (let j = 1; j <= k; j++) F[j] = 0;
  for (let j = 0; j < k; j++) B[n * W + j] = 0;
  // Forward: F[i][j] = first j blocks fit in the first i cells.
  F[0] = 1;
  for (let i = 1; i <= n; i++) F[i * W] = (F[(i - 1) * W] && canE(i - 1)) ? 1 : 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= k; j++) {
      let v = 0;
      if (canE(i - 1) && F[(i - 1) * W + j]) v = 1;
      else {
        const b = clue[j - 1];
        // Block j-1 ends at i-1; the prefix before its separator is the
        // first max(0, i-b-1) cells (0 when the block starts at cell 0).
        const p = i - b - 1 < 0 ? 0 : i - b - 1;
        if (i >= b && (i - b === 0 || canE(i - b - 1)) && F[p * W + (j - 1)] && pref[i] - pref[i - b] === b) v = 1;
      }
      F[i * W + j] = v;
    }
  }
  // Backward: B[i][j] = blocks j.. fit in cells i..n-1.
  B[n * W + k] = 1;
  for (let i = n - 1; i >= 0; i--) B[i * W + k] = (canE(i) && B[(i + 1) * W + k]) ? 1 : 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = k - 1; j >= 0; j--) {
      let v = 0;
      if (canE(i) && B[(i + 1) * W + j]) v = 1;
      else {
        const b = clue[j];
        if (i + b <= n && pref[i + b] - pref[i] === b) {
          if (i + b === n) { if (j + 1 === k) v = 1; }
          else if (canE(i + b) && B[(i + b + 1) * W + (j + 1)]) v = 1;
        }
      }
      B[i * W + j] = v;
    }
  }
  if (!F[n * W + k]) return 0;
  // Cells that can be empty: some split point j with F[i][j] and B[i+1][j].
  // Cells that can be filled: some valid block placement covers them.
  for (let i = 0; i <= n; i++) diff[i] = 0;
  for (let j = 0; j < k; j++) {
    const b = clue[j];
    for (let s = 0; s + b <= n; s++) {
      // Block j starts at s: the first j blocks must fit strictly before
      // the separator cell s-1, i.e. in the first s-1 cells (0 when s==0).
      const pre = s === 0 ? 0 : s - 1;
      if (!F[pre * W + j] || (s !== 0 && !canE(s - 1)) || pref[s + b] - pref[s] !== b) continue;
      if (s + b === n) { if (j + 1 !== k) continue; }
      else if (!canE(s + b) || !B[(s + b + 1) * W + (j + 1)]) continue;
      diff[s]++; diff[s + b]--;
    }
  }
  let run = 0;
  for (let i = 0; i < n; i++) {
    run += diff[i];
    const fillable = run > 0;
    let emptyable = false;
    if (canE(i)) {
      for (let j = 0; j <= k; j++) {
        if (F[i * W + j] && B[(i + 1) * W + j]) { emptyable = true; break; }
      }
    }
    if (!fillable && !emptyable) return 0;
    out[i] = fillable ? (emptyable ? 0 : FILLED) : EMPTY;
  }
  return 1;
}

// ---- placement counting (for branching decisions) ----
// Counts, capped at CCAP, how many consistent placements put each cell
// filled vs empty. Same recurrences as solveLine, but summing instead of
// OR-ing. fillOut/emptyOut are Float64Arrays of length n.
const CCAP = 1e6;
let _CF = new Float64Array(0);
let _CB = new Float64Array(0);
let _fdiff = new Float64Array(0);

function lineCounts(cells, clue, n, fillOut, emptyOut) {
  const k = clue.length;
  const W = k + 1;
  const need = (n + 1) * W;
  if (_CF.length < need) { _CF = new Float64Array(need); _CB = new Float64Array(need); }
  if (_fdiff.length < n + 1) _fdiff = new Float64Array(n + 1);
  if (_pref.length < n + 1) _pref = new Int32Array(n + 1);
  const CF = _CF, CB = _CB, pref = _pref, fdiff = _fdiff;
  const canF = (i) => cells[i] !== EMPTY;
  const canE = (i) => cells[i] !== FILLED;
  pref[0] = 0;
  for (let i = 0; i < n; i++) pref[i + 1] = pref[i] + (canF(i) ? 1 : 0);
  for (let j = 1; j <= k; j++) CF[j] = 0;
  for (let j = 0; j < k; j++) CB[n * W + j] = 0;
  CF[0] = 1;
  for (let i = 1; i <= n; i++) CF[i * W] = canE(i - 1) ? CF[(i - 1) * W] : 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= k; j++) {
      let v = 0;
      if (canE(i - 1)) v += CF[(i - 1) * W + j];
      const b = clue[j - 1];
      const p = i - b - 1 < 0 ? 0 : i - b - 1;
      if (i >= b && (i - b === 0 || canE(i - b - 1)) && pref[i] - pref[i - b] === b) v += CF[p * W + (j - 1)];
      CF[i * W + j] = v > CCAP ? CCAP : v;
    }
  }
  CB[n * W + k] = 1;
  for (let i = n - 1; i >= 0; i--) CB[i * W + k] = canE(i) ? CB[(i + 1) * W + k] : 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = k - 1; j >= 0; j--) {
      let v = 0;
      if (canE(i)) v += CB[(i + 1) * W + j];
      const b = clue[j];
      if (i + b <= n && pref[i + b] - pref[i] === b) {
        if (i + b === n) { if (j + 1 === k) v += 1; }
        else if (canE(i + b)) v += CB[(i + b + 1) * W + (j + 1)];
      }
      CB[i * W + j] = v > CCAP ? CCAP : v;
    }
  }
  const total = CF[n * W + k];
  for (let i = 0; i <= n; i++) fdiff[i] = 0;
  for (let j = 0; j < k; j++) {
    const b = clue[j];
    for (let s = 0; s + b <= n; s++) {
      const pre = s === 0 ? 0 : s - 1;
      if (!CF[pre * W + j] || (s !== 0 && !canE(s - 1)) || pref[s + b] - pref[s] !== b) continue;
      let ways;
      if (s + b === n) { if (j + 1 !== k) continue; ways = CF[pre * W + j]; }
      else {
        if (!canE(s + b)) continue;
        ways = CF[pre * W + j] * CB[(s + b + 1) * W + (j + 1)];
      }
      if (ways > CCAP) ways = CCAP;
      fdiff[s] += ways; fdiff[s + b] -= ways;
    }
  }
  let run = 0;
  for (let i = 0; i < n; i++) {
    run += fdiff[i];
    fillOut[i] = canF(i) ? (run > CCAP ? CCAP : run) : 0;
    let e = 0;
    if (canE(i)) {
      for (let j = 0; j <= k; j++) {
        e += CF[i * W + j] * CB[(i + 1) * W + j];
        if (e > CCAP) { e = CCAP; break; }
      }
    }
    emptyOut[i] = e;
  }
  return total;
}

// ---- placement enumeration (for line-placement branching) ----
// Enumerate the consistent placements of a line, stopping after cap+1
// (returns null when there are more than cap, so the caller falls back
// to cell branching). A placement is an Int8Array of FILLED/EMPTY.
function enumPlacements(cells, clue, n, cap) {
  const k = clue.length;
  const W = k + 1;
  ensureScratch(n, k);
  const B = _B, pref = _pref;
  const canF = (i) => cells[i] !== EMPTY;
  const canE = (i) => cells[i] !== FILLED;
  pref[0] = 0;
  for (let i = 0; i < n; i++) pref[i + 1] = pref[i] + (canF(i) ? 1 : 0);
  // Backward table only, for pruning dead branches.
  for (let j = 0; j < k; j++) B[n * W + j] = 0;
  B[n * W + k] = 1;
  for (let i = n - 1; i >= 0; i--) B[i * W + k] = canE(i) ? B[(i + 1) * W + k] : 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = k - 1; j >= 0; j--) {
      let v = 0;
      if (canE(i) && B[(i + 1) * W + j]) v = 1;
      else {
        const b = clue[j];
        if (i + b <= n && pref[i + b] - pref[i] === b) {
          if (i + b === n) { if (j + 1 === k) v = 1; }
          else if (canE(i + b) && B[(i + b + 1) * W + (j + 1)]) v = 1;
        }
      }
      B[i * W + j] = v;
    }
  }
  if (!B[0]) return [];
  const out = [];
  const line = new Int8Array(n);
  function dfs(j, pos) {
    if (out.length > cap) return;
    if (j === k) {
      for (let i = pos; i < n; i++) { if (!canE(i)) return; line[i] = EMPTY; }
      out.push(line.slice());
      for (let i = pos; i < n; i++) line[i] = 0;
      return;
    }
    const b = clue[j];
    for (let s = pos; s + b <= n; s++) {
      let ok = true;
      for (let i = pos; i < s; i++) if (!canE(i)) { ok = false; break; }
      if (!ok) break; // a filled cell in the gap blocks every later start
      if (pref[s + b] - pref[s] !== b) continue;
      if (s + b < n && !canE(s + b)) continue;
      if (s + b === n) { if (j + 1 !== k) continue; }
      else if (!B[(s + b + 1) * W + (j + 1)]) continue;
      for (let i = pos; i < s; i++) line[i] = EMPTY;
      for (let i = s; i < s + b; i++) line[i] = FILLED;
      if (s + b < n) line[s + b] = EMPTY;
      dfs(j + 1, s + b + 1);
      for (let i = pos; i <= s + b && i < n; i++) line[i] = 0;
      if (out.length > cap) return;
    }
  }
  dfs(0, 0);
  return out.length > cap ? null : out;
}

// ---- puzzle-level solver ----
function makeSolver(W, H, rowClues, colClues) {
  const N = Math.max(W, H);
  const line = new Int8Array(N);
  const forced = new Int8Array(N);
  const queue = [];
  const inQ = new Uint8Array(W + H);
  let nodesHere = 0;

  // Propagate one grid to a fixed point. seeds: line ids to start from
  // (null = all lines; a child call seeds only the row and column of the
  // cell that changed, since the parent was already at a fixed point).
  // Returns 0 contradiction, 1 solved, 2 stalled with unknowns left.
  function propagate(grid, seeds) {
    queue.length = 0;
    inQ.fill(0);
    if (seeds) { for (const l of seeds) { queue.push(l); inQ[l] = 1; } }
    else { for (let l = 0; l < W + H; l++) { queue.push(l); inQ[l] = 1; } }
    let head = 0;
    let unknowns = 0;
    for (let i = 0; i < W * H; i++) if (grid[i] === UNKNOWN) unknowns++;
    while (head < queue.length) {
      const l = queue[head++];
      inQ[l] = 0;
      let n, clue, base, stride;
      if (l < H) { n = W; clue = rowClues[l]; base = l * W; stride = 1; }
      else { n = H; clue = colClues[l - H]; base = l - H; stride = W; }
      for (let i = 0; i < n; i++) line[i] = grid[base + i * stride];
      if (outOfWork()) return 2; // out of work: stop cleanly
      if (!solveLine(line, clue, n, forced)) return 0;
      for (let i = 0; i < n; i++) {
        const f = forced[i];
        if (f !== 0 && line[i] === UNKNOWN) {
          const pos = base + i * stride;
          grid[pos] = f;
          unknowns--;
          // Enqueue the crossing line.
          const cross = l < H ? H + i : i;
          if (!inQ[cross]) { queue.push(cross); inQ[cross] = 1; }
        }
      }
    }
    return unknowns === 0 ? 1 : 2;
  }

  // The most-constrained line (fewest unknowns > 0) with its unknown cells.
  function mostConstrainedLine(grid) {
    let best = null, bestCount = Infinity;
    for (let y = 0; y < H; y++) {
      const cells = [];
      for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) cells.push(x);
      if (cells.length > 0 && cells.length < bestCount) { bestCount = cells.length; best = { isRow: true, index: y, cells }; }
    }
    for (let x = 0; x < W; x++) {
      const cells = [];
      for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) cells.push(y);
      if (cells.length > 0 && cells.length < bestCount) { bestCount = cells.length; best = { isRow: false, index: x, cells }; }
    }
    return best;
  }

  // Full probing: for EVERY unknown cell, try both values (propagating
  // each on a copy); a value that contradicts forces the other. Repeat
  // until a full pass forces nothing. Returns null on contradiction, a
  // solved grid when a test completes one, or false when stalled (the grid
  // keeps whatever cells probing forced). Runs only at the root: it is
  // strong but expensive, and per-node probing burned the work budget.
  function probe(grid) {
    for (let round = 0; round < 10; round++) {
      if (outOfWork()) return false;
      let forcedAny = false;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const at = y * W + x;
          if (grid[at] !== UNKNOWN) continue;
          const seeds = [y, H + x];
          const g1 = grid.slice(); g1[at] = FILLED;
          const s1 = propagate(g1, seeds);
          let forced = 0;
          if (s1 === 1) return g1; // the test itself solved the puzzle
          if (s1 === 0) forced = EMPTY;
          else {
            const g2 = grid.slice(); g2[at] = EMPTY;
            const s2 = propagate(g2, seeds);
            if (s2 === 1) return g2;
            if (s2 === 0) forced = FILLED;
          }
          if (forced) {
            grid[at] = forced;
            const st = propagate(grid, seeds);
            if (st === 0) return null;
            if (st === 1) return grid;
            forcedAny = true;
          }
          if (outOfWork()) return false;
        }
      }
      if (!forcedAny) return false;
    }
    return false;
  }

  // Branch cell: the unknown cell of the most-constrained line whose
  // fill/empty placement counts are most balanced, trying the majority
  // value first. fillBuf/emptyBuf are scratch Float64Arrays.
  const fillBuf = new Float64Array(128);
  const emptyBuf = new Float64Array(128);
  function branchChoice(grid) {
    const L = mostConstrainedLine(grid);
    if (!L) return null;
    const n = L.isRow ? W : H;
    const clue = L.isRow ? rowClues[L.index] : colClues[L.index];
    for (let i = 0; i < n; i++) line[i] = L.isRow ? grid[L.index * W + i] : grid[i * W + L.index];
    lineCounts(line, clue, n, fillBuf, emptyBuf);
    let bestPos = -1, bestScore = -1, bestFirst = FILLED;
    for (const pos of L.cells) {
      const f = fillBuf[pos], e = emptyBuf[pos];
      const score = f < e ? f : e; // balanced split = most informative
      if (score > bestScore) {
        bestScore = score;
        bestPos = pos;
        bestFirst = f >= e ? FILLED : EMPTY;
      }
    }
    if (bestPos < 0) return null;
    const x = L.isRow ? bestPos : L.index;
    const y = L.isRow ? L.index : bestPos;
    return { x, y, first: bestFirst };
  }

  // Find a line with few (2..24) consistent placements, trying the
  // most-constrained lines first. Returns { cand, placements } or null.
  function choosePlacementBranch(grid) {
    const cands = [];
    for (let y = 0; y < H; y++) {
      let c = 0;
      for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) c++;
      if (c > 0) cands.push({ isRow: true, index: y, unknowns: c });
    }
    for (let x = 0; x < W; x++) {
      let c = 0;
      for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) c++;
      if (c > 0) cands.push({ isRow: false, index: x, unknowns: c });
    }
    cands.sort((a, b) => a.unknowns - b.unknowns);
    for (const cand of cands.slice(0, 5)) {
      const n = cand.isRow ? W : H;
      const clue = cand.isRow ? rowClues[cand.index] : colClues[cand.index];
      for (let i = 0; i < n; i++) line[i] = cand.isRow ? grid[cand.index * W + i] : grid[i * W + cand.index];
      const pls = enumPlacements(line, clue, n, 24);
      if (pls && pls.length >= 2) return { cand, placements: pls };
    }
    return null;
  }

  // Apply a placement to a grid copy; returns the copy and the crossing
  // lines that changed, for seeded propagation.
  function applyPlacement(grid, cand, placement) {
    const g = grid.slice();
    const seeds = [];
    if (cand.isRow) {
      const y = cand.index;
      for (let x = 0; x < W; x++) {
        if (g[y * W + x] === UNKNOWN) { g[y * W + x] = placement[x]; seeds.push(H + x); }
      }
    } else {
      const x = cand.index;
      for (let y = 0; y < H; y++) {
        if (g[y * W + x] === UNKNOWN) { g[y * W + x] = placement[y]; seeds.push(y); }
      }
    }
    return { g, seeds };
  }

  // The grid passed in is already propagated to a fixed point.
  // Probing runs only at the root: it is strong but expensive, and per-node
  // probing burned the whole work budget on the hard practice puzzles.
  function search(grid, depth) {
    nodesUsed++;
    nodesHere++;
    if (nodesHere > NODES_PER_PUZZLE || nodesUsed > NODES_TOTAL) return null;
    if (depth === 0) {
      const pr = probe(grid);
      if (pr === null) return null;
      if (pr !== false) return pr; // solved grid
    }
    // Branch on a whole line's placements when a line has few of them:
    // each branch decides the whole line at once.
    const pb = choosePlacementBranch(grid);
    if (pb) {
      const { cand, placements } = pb;
      const n = cand.isRow ? W : H;
      const clue = cand.isRow ? rowClues[cand.index] : colClues[cand.index];
      for (let i = 0; i < n; i++) line[i] = cand.isRow ? grid[cand.index * W + i] : grid[i * W + cand.index];
      lineCounts(line, clue, n, fillBuf, emptyBuf);
      const score = (p) => {
        let s = 0;
        for (let i = 0; i < n; i++) s += p[i] === FILLED ? fillBuf[i] : emptyBuf[i];
        return s;
      };
      placements.sort((a, b) => score(b) - score(a));
      for (const p of placements) {
        const { g, seeds } = applyPlacement(grid, cand, p);
        const st = propagate(g, seeds);
        if (st === 0) continue;
        if (st === 1) return g;
        if (outOfWork()) return null;
        const r = search(g, depth + 1);
        if (r) return r;
        if (nodesHere > NODES_PER_PUZZLE || nodesUsed > NODES_TOTAL) return null;
      }
      return null;
    }
    const bc = branchChoice(grid);
    if (!bc) return grid; // no unknowns left
    const { x, y, first } = bc;
    const second = first === FILLED ? EMPTY : FILLED;
    for (const v of [first, second]) {
      const g2 = grid.slice();
      g2[y * W + x] = v;
      const st = propagate(g2, [y, H + x]);
      if (st === 0) continue;
      if (st === 1) return g2;
      if (outOfWork()) return null;
      const r = search(g2, depth + 1);
      if (r) return r;
      if (nodesHere > NODES_PER_PUZZLE || nodesUsed > NODES_TOTAL) return null;
    }
    return null;
  }

  return {
    solve() {
      lineSolvesHere = 0;
      lineSolvesCapHere = lineSolveCapFor(W, H);
      nodesHere = 0;
      const g = new Int8Array(W * H);
      const st = propagate(g, null);
      if (st === 1) return g;
      const fallback = g.slice(); // best partial grid so far
      const r = search(g, 0);
      return r || fallback;
    },
  };
}

// ---- puzzle text ----
function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].trim().split(/\s+/).map(Number);
  const clue = (l) => (l.trim() === '0' || l.trim() === '' ? [] : l.trim().split(/\s+/).map(Number));
  return {
    W: width, H: height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

function gridText(grid, W, H) {
  const out = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) row += grid[y * W + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// ---- driver ----
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const solver = makeSolver(puzzle.W, puzzle.H, puzzle.rows, puzzle.cols);
  let grid = solver.solve();
  if (!grid) {
    // Budget exhausted without a solution: answer the propagated
    // partial grid (unknowns empty) so the instance stays answered.
    grid = new Int8Array(puzzle.W * puzzle.H);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(grid, puzzle.W, puzzle.H));
}
