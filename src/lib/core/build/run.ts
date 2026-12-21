// Runs checked build ops against a grid without touching it: the result is the
// list of [index, color] writes, so the caller can apply them as one undo step.
// repeat and mirror are handled as transforms (shift and per-axis flip) applied
// to the cells each shape emits; shapes are clipped to the grid in their own space.
import type { Vec3, VoxelGrid } from '../grid';
import type { BuildOp, ShapeOp } from './ops';
import { contains, countCells, countCost, drawShape, intersect, shapeBounds, shapeCost, type Box3 } from './shapes';

/**
 * Cells one build may visit, rejected ones included. Checked before each shape is drawn, so a
 * runaway request (MCP runs on the UI thread) is refused at once instead of freezing the app.
 */
export const MAX_CELL_VISITS = 20_000_000;

export interface BuildResult {
  /** Final color per touched cell; later ops win. */
  pairs: [number, number][];
  /** Shapes that reached the grid, after repeat/mirror expansion. */
  runs: number;
  /** Shapes that lay entirely outside the grid and drew nothing. */
  skipped: number;
  /** One line per op that lost cells to the grid edge, with how many. */
  warnings: string[];
}

/** How the copies of one op (several under repeat/mirror) met the grid edge. */
interface EdgeStats {
  name: ShapeOp['op'];
  copies: number;
  /** Copies that put no cell in the grid. */
  outside: number;
  /** Copies that put some cells in the grid and lost others. */
  cut: number;
  /** Cells the cut copies lost. */
  dropped: number;
}

/** Maps a shape's own coordinates to grid coordinates: grid = sign·local + shift, per axis. */
interface Transform {
  sign: Vec3;
  shift: Vec3;
}

const IDENTITY: Transform = { sign: [1, 1, 1], shift: [0, 0, 0] };
const AXIS_INDEX = { x: 0, y: 1 } as const;
/** Staged value of a cell no op has written. */
const UNSET = -1;

interface RunState {
  grid: VoxelGrid;
  staged: Int16Array;
  visits: number;
  runs: number;
  skipped: number;
  /** Per op path, in the order ops first ran. */
  edges: Map<string, EdgeStats>;
}

function shifted(t: Transform, offset: Vec3): Transform {
  const [s, h] = [t.sign, t.shift];
  return { sign: s, shift: [h[0] + s[0] * offset[0], h[1] + s[1] * offset[1], h[2] + s[2] * offset[2]] };
}

function mirrored(t: Transform, axis: number, at: number): Transform {
  const sign: Vec3 = [...t.sign];
  const shift: Vec3 = [...t.shift];
  sign[axis] = -t.sign[axis];
  shift[axis] = t.shift[axis] + t.sign[axis] * 2 * at;
  return { sign, shift };
}

/** The grid's extent in the shape's own coordinates. */
function localClip(grid: VoxelGrid, t: Transform): Box3 {
  const ends = grid.dims.map((size, k) => [t.sign[k] * (0 - t.shift[k]), t.sign[k] * (size - 1 - t.shift[k])]);
  return {
    lo: [Math.min(...ends[0]), Math.min(...ends[1]), Math.min(...ends[2])],
    hi: [Math.max(...ends[0]), Math.max(...ends[1]), Math.max(...ends[2])],
  };
}

function edgeStats(state: RunState, op: ShapeOp): EdgeStats {
  let stats = state.edges.get(op.path);
  if (!stats) {
    stats = { name: op.op, copies: 0, outside: 0, cut: 0, dropped: 0 };
    state.edges.set(op.path, stats);
  }
  return stats;
}

function cells(n: number): string {
  return n === 1 ? '1 cell' : `${n} cells`;
}

/** One warning per op that lost cells, saying how many of its copies were cut or missed the grid. */
function edgeWarning(path: string, s: EdgeStats): string | null {
  const parts: string[] = [];
  if (s.outside > 0) {
    parts.push(
      s.copies === 1
        ? 'lies entirely outside the grid; nothing was drawn'
        : `${s.outside} of ${s.copies} copies lie entirely outside the grid and drew nothing`,
    );
  }
  if (s.cut > 0) {
    if (s.copies === 1) parts.push(`${cells(s.dropped)} outside the grid ${s.dropped === 1 ? 'was' : 'were'} dropped`);
    else {
      const which = s.cut === s.copies ? `all ${s.copies}` : `${s.cut} of ${s.copies}`;
      parts.push(`${which} copies were cut at the grid edge, dropping ${cells(s.dropped)}`);
    }
  }
  return parts.length ? `${path} (${s.name}): ${parts.join('; ')}.` : null;
}

function charge(state: RunState, visits: number): void {
  state.visits += visits;
  if (state.visits > MAX_CELL_VISITS) {
    throw new Error(`This build would visit more than ${MAX_CELL_VISITS} cells. Split it into smaller build calls.`);
  }
}

/** Draws one copy of a shape into the staged writes and returns how many of its cells landed in the grid. */
function stage(op: ShapeOp, t: Transform, clip: Box3, state: RunState): number {
  const { grid, staged } = state;
  const [sx, sy, sz] = t.sign;
  const [tx, ty, tz] = t.shift;
  let inside = 0;
  drawShape(op, clip, (x, y, z) => {
    staged[grid.index(sx * x + tx, sy * y + ty, sz * z + tz)] = op.color;
    inside++;
  });
  return inside;
}

function drawLeaf(op: ShapeOp, t: Transform, state: RunState): void {
  const clip = localClip(state.grid, t);
  const bounds = shapeBounds(op);
  const stats = edgeStats(state, op);
  stats.copies++;
  const isOverlapping = intersect(bounds, clip) !== null;
  if (isOverlapping) charge(state, shapeCost(op, clip));
  // A shape whose box overlaps the grid can still miss it, like a hollow cylinder wider than the grid.
  const inside = isOverlapping ? stage(op, t, clip, state) : 0;
  if (inside === 0) {
    stats.outside++;
    state.skipped++;
    return;
  }
  state.runs++;
  if (contains(clip, bounds)) return;
  // Counting the cells outside means drawing the whole shape again, so it is charged like drawing.
  charge(state, countCost(op));
  const dropped = countCells(op) - inside;
  if (dropped > 0) {
    stats.cut++;
    stats.dropped += dropped;
  }
}

function runList(ops: BuildOp[], t: Transform, state: RunState): void {
  for (const op of ops) {
    if (op.op === 'repeat') {
      for (let i = 0; i < op.count; i++) {
        runList(op.ops, shifted(t, [op.offset[0] * i, op.offset[1] * i, op.offset[2] * i]), state);
      }
    } else if (op.op === 'mirror') {
      runList(op.ops, t, state);
      runList(op.ops, mirrored(t, AXIS_INDEX[op.axis], op.at), state);
    } else {
      drawLeaf(op, t, state);
    }
  }
}

/** The writes `ops` make on `grid`, in order, without changing the grid. */
export function runBuild(grid: VoxelGrid, ops: BuildOp[]): BuildResult {
  const state: RunState = {
    grid,
    staged: new Int16Array(grid.data.length).fill(UNSET),
    visits: 0,
    runs: 0,
    skipped: 0,
    edges: new Map(),
  };
  runList(ops, IDENTITY, state);
  const pairs: [number, number][] = [];
  state.staged.forEach((color, i) => {
    if (color !== UNSET) pairs.push([i, color]);
  });
  const warnings: string[] = [];
  for (const [path, stats] of state.edges) {
    const warning = edgeWarning(path, stats);
    if (warning) warnings.push(warning);
  }
  return { pairs, runs: state.runs, skipped: state.skipped, warnings };
}
