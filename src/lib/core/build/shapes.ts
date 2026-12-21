// Cells of each build shape. Pure functions: a shape reports its bounding box
// and emits only the cells inside a clip box, so a shape far bigger than the
// grid costs no more than the part that lands in it.
import type { Vec3 } from '../grid';
import type { ShapeOp } from './ops';

/** Inclusive axis-aligned box. */
export interface Box3 {
  lo: Vec3;
  hi: Vec3;
}

export type Emit = (x: number, y: number, z: number) => void;

type Op<K extends ShapeOp['op']> = Extract<ShapeOp, { op: K }>;

function span(a: Vec3, b: Vec3): Box3 {
  return {
    lo: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
    hi: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
  };
}

export function intersect(a: Box3, b: Box3): Box3 | null {
  const lo: Vec3 = [Math.max(a.lo[0], b.lo[0]), Math.max(a.lo[1], b.lo[1]), Math.max(a.lo[2], b.lo[2])];
  const hi: Vec3 = [Math.min(a.hi[0], b.hi[0]), Math.min(a.hi[1], b.hi[1]), Math.min(a.hi[2], b.hi[2])];
  return lo.every((v, k) => v <= hi[k]) ? { lo, hi } : null;
}

export function contains(outer: Box3, inner: Box3): boolean {
  return [0, 1, 2].every((k) => outer.lo[k] <= inner.lo[k] && inner.hi[k] <= outer.hi[k]);
}

/** Emits every cell of `box` that lies inside `clip`, filtered by `keep` when given. */
function fillBox(box: Box3, clip: Box3, emit: Emit, keep?: (x: number, y: number, z: number) => boolean): void {
  const b = intersect(box, clip);
  if (!b) return;
  for (let z = b.lo[2]; z <= b.hi[2]; z++)
    for (let y = b.lo[1]; y <= b.hi[1]; y++)
      for (let x = b.lo[0]; x <= b.hi[0]; x++) if (!keep || keep(x, y, z)) emit(x, y, z);
}

/**
 * The faces of a shell as boxes that never overlap, so a big shell never visits its inside and
 * every cell is emitted once (needed to count the cells dropped at the grid edge).
 */
function hollowFaces(op: Op<'hollow_box'>): Box3[] {
  const { lo, hi } = span(op.from, op.to);
  // A one-layer box is its own top and bottom: opening either side leaves just the walls.
  const isFlat = lo[2] === hi[2];
  const hasBottom = isFlat ? op.open.length === 0 : !op.open.includes('bottom');
  const hasTop = !isFlat && !op.open.includes('top');
  const faces: Box3[] = [];
  if (hasBottom) faces.push({ lo: [...lo], hi: [hi[0], hi[1], lo[2]] });
  if (hasTop) faces.push({ lo: [lo[0], lo[1], hi[2]], hi: [...hi] });
  const z0 = hasBottom ? lo[2] + 1 : lo[2];
  const z1 = hasTop ? hi[2] - 1 : hi[2];
  if (z0 > z1) return faces;
  faces.push({ lo: [lo[0], lo[1], z0], hi: [lo[0], hi[1], z1] });
  if (hi[0] > lo[0]) faces.push({ lo: [hi[0], lo[1], z0], hi: [hi[0], hi[1], z1] });
  if (hi[0] - lo[0] >= 2) {
    faces.push({ lo: [lo[0] + 1, lo[1], z0], hi: [hi[0] - 1, lo[1], z1] });
    if (hi[1] > lo[1]) faces.push({ lo: [lo[0] + 1, hi[1], z0], hi: [hi[0] - 1, hi[1], z1] });
  }
  return faces;
}

/**
 * Cells from a to b where each step moves along one axis only, so consecutive
 * cells share a face and the line prints as one piece. At each step the axis
 * whose next cell boundary comes first is advanced (ties go to x, then y).
 */
export function lineCells(a: Vec3, b: Vec3): Vec3[] {
  const d = [0, 1, 2].map((k) => Math.abs(b[k] - a[k]));
  const dir = [0, 1, 2].map((k) => Math.sign(b[k] - a[k]));
  const done = [0, 0, 0];
  const cur: Vec3 = [...a];
  const out: Vec3[] = [[...cur]];
  for (let step = d[0] + d[1] + d[2]; step > 0; step--) {
    let best = -1;
    for (let k = 0; k < 3; k++) {
      if (done[k] === d[k]) continue;
      // Axis k crosses its next boundary at t = (2·done+1) / (2·d); compare without dividing.
      if (best < 0 || (2 * done[k] + 1) * d[best] < (2 * done[best] + 1) * d[k]) best = k;
    }
    done[best]++;
    cur[best] += dir[best];
    out.push([...cur]);
  }
  return out;
}

/**
 * Half-width of each disc row: the cell (dx, dy) is in the disc when |dx| <= halfWidth(dy), and a
 * row with no cells gives -1. Uses dx² + dy² <= r² + r so small circles come out round, not diamond-shaped.
 */
function discHalfWidths(r: number): (dy: number) => number {
  const widths: number[] = [];
  for (let dy = -r; dy <= r; dy++) {
    const limit = r * r + r - dy * dy;
    let w = Math.floor(Math.sqrt(limit));
    // Guard the float square root so the edge is exact for every radius.
    while ((w + 1) * (w + 1) <= limit) w++;
    while (w * w > limit) w--;
    widths.push(w);
  }
  return (dy) => (Math.abs(dy) <= r ? widths[dy + r] : -1);
}

function cylinderBounds(op: Op<'cylinder'>): Box3 {
  const [cx, cy] = op.center;
  const r = op.radius;
  return span([cx - r, cy - r, op.zFrom], [cx + r, cy + r, op.zTo]);
}

/**
 * Walks each disc row as spans, so a cell is visited only when it is drawn. A hollow cylinder keeps
 * the cells with any of their 8 neighbours outside the disc: with only the 4 face neighbours, the
 * ring's diagonal steps would touch by an edge and print as separate pieces.
 */
function drawCylinder(op: Op<'cylinder'>, clip: Box3, emit: Emit): void {
  const b = intersect(cylinderBounds(op), clip);
  if (!b) return;
  const [cx, cy] = op.center;
  const halfWidth = discHalfWidths(op.radius);
  const spanX = (y: number, z: number, from: number, to: number) => {
    for (let x = Math.max(from, b.lo[0]); x <= Math.min(to, b.hi[0]); x++) emit(x, y, z);
  };
  for (let z = b.lo[2]; z <= b.hi[2]; z++)
    for (let y = b.lo[1]; y <= b.hi[1]; y++) {
      const dy = y - cy;
      const w = halfWidth(dy);
      // Cells with |dx| < inner have all 8 neighbours in the disc.
      const inner = op.isHollow ? Math.min(halfWidth(dy - 1), w, halfWidth(dy + 1)) : 0;
      if (inner <= 0) spanX(y, z, cx - w, cx + w);
      else {
        spanX(y, z, cx - w, cx - inner);
        spanX(y, z, cx + inner, cx + w);
      }
    }
}

function sphereBounds(op: Op<'sphere'>): Box3 {
  const [cx, cy, cz] = op.center;
  const r = op.radius;
  const zLo = op.half === 'top' ? cz : cz - r;
  const zHi = op.half === 'bottom' ? cz : cz + r;
  return span([cx - r, cy - r, zLo], [cx + r, cy + r, zHi]);
}

function drawSphere(op: Op<'sphere'>, clip: Box3, emit: Emit): void {
  const [cx, cy, cz] = op.center;
  const r = op.radius;
  fillBox(sphereBounds(op), clip, emit, (x, y, z) => (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2 <= r * r + r);
}

/** Footprint inset per layer for each roof style; every layer sits inside the one below. */
function roofInsets(op: Op<'roof'>, w: number, d: number): [number, number][] {
  const out: [number, number][] = [];
  if (op.style === 'flat') return [[0, 0]];
  if (op.style === 'gable') {
    const ridge = op.ridge ?? (w >= d ? 'x' : 'y');
    const across = ridge === 'x' ? d : w;
    for (let k = 0; 2 * k < across; k++) out.push(ridge === 'x' ? [0, k] : [k, 0]);
    return out;
  }
  const short = Math.min(w, d);
  if (op.style === 'hip') {
    for (let k = 0; 2 * k < short; k++) out.push([k, k]);
    return out;
  }
  // Pyramid: the long side shrinks faster so both sides close together. Each side keeps its parity, so
  // the top is 1 or 2 cells across the short side and at most one cell more along the long side.
  const top = Math.floor((short - 1) / 2);
  const topWidth = short - 2 * top;
  const inset = (len: number, k: number) => (top === 0 ? 0 : Math.floor((k * Math.floor((len - topWidth) / 2)) / top));
  for (let k = 0; k <= top; k++) out.push([inset(w, k), inset(d, k)]);
  return out;
}

function roofLayers(op: Op<'roof'>): Box3[] {
  const x0 = Math.min(op.from[0], op.to[0]) - op.overhang;
  const x1 = Math.max(op.from[0], op.to[0]) + op.overhang;
  const y0 = Math.min(op.from[1], op.to[1]) - op.overhang;
  const y1 = Math.max(op.from[1], op.to[1]) + op.overhang;
  return roofInsets(op, x1 - x0 + 1, y1 - y0 + 1).map(([ix, iy], k) => ({
    lo: [x0 + ix, y0 + iy, op.z + k],
    hi: [x1 - ix, y1 - iy, op.z + k],
  }));
}

/** The stairs box, cut down to the top step: a box taller than the run leaves its upper layers empty. */
function stairsBounds(op: Op<'stairs'>): Box3 {
  const box = span(op.from, op.to);
  const axis = op.dir.endsWith('x') ? 0 : 1;
  const topStep = box.lo[2] + box.hi[axis] - box.lo[axis];
  return { lo: box.lo, hi: [box.hi[0], box.hi[1], Math.min(box.hi[2], topStep)] };
}

function drawStairs(op: Op<'stairs'>, clip: Box3, emit: Emit): void {
  const box = stairsBounds(op);
  const axis = op.dir.endsWith('x') ? 0 : 1;
  const isRising = op.dir.startsWith('+');
  fillBox(box, clip, emit, (x, y, z) => {
    const c = axis === 0 ? x : y;
    const run = isRising ? c - box.lo[axis] : box.hi[axis] - c;
    return z - box.lo[2] <= run;
  });
}

export function shapeBounds(op: ShapeOp): Box3 {
  switch (op.op) {
    case 'box':
    case 'hollow_box':
    case 'line':
      return span(op.from, op.to);
    case 'stairs':
      return stairsBounds(op);
    case 'cylinder':
      return cylinderBounds(op);
    case 'sphere':
      return sphereBounds(op);
    case 'roof': {
      const layers = roofLayers(op);
      return { lo: layers[0].lo, hi: [layers[0].hi[0], layers[0].hi[1], layers[layers.length - 1].hi[2]] };
    }
  }
}

function volume(box: Box3 | null): number {
  return box ? (box.hi[0] - box.lo[0] + 1) * (box.hi[1] - box.lo[1] + 1) * (box.hi[2] - box.lo[2] + 1) : 0;
}

/**
 * Upper bound on the cells `drawShape` visits inside `clip`, counting the cells a shape tests and
 * rejects (a sphere visits its whole bounding box). Cheap to compute, so a build can be refused
 * before it does the work.
 */
export function shapeCost(op: ShapeOp, clip: Box3): number {
  switch (op.op) {
    case 'line':
      return [0, 1, 2].reduce((n, k) => n + Math.abs(op.to[k] - op.from[k]), 1);
    case 'hollow_box':
      return hollowFaces(op).reduce((n, f) => n + volume(intersect(f, clip)), 0);
    case 'roof':
      return roofLayers(op).reduce((n, layer) => n + volume(intersect(layer, clip)), 0);
    default:
      return volume(intersect(shapeBounds(op), clip));
  }
}

/** All of the shape's cells, grid or not. A box is counted directly; other shapes are drawn unclipped. */
export function countCells(op: ShapeOp): number {
  if (op.op === 'box') return volume(span(op.from, op.to));
  let n = 0;
  drawShape(op, shapeBounds(op), () => n++);
  return n;
}

/** The cells `countCells` visits, to charge against the same limit as drawing. */
export function countCost(op: ShapeOp): number {
  return op.op === 'box' ? 0 : shapeCost(op, shapeBounds(op));
}

/** Emits the shape's cells that lie inside `clip` once each, in a fixed order. */
export function drawShape(op: ShapeOp, clip: Box3, emit: Emit): void {
  switch (op.op) {
    case 'box':
      return fillBox(span(op.from, op.to), clip, emit);
    case 'hollow_box':
      return hollowFaces(op).forEach((f) => fillBox(f, clip, emit));
    case 'line':
      return lineCells(op.from, op.to).forEach((c) => fillBox({ lo: c, hi: c }, clip, emit));
    case 'cylinder':
      return drawCylinder(op, clip, emit);
    case 'sphere':
      return drawSphere(op, clip, emit);
    case 'roof':
      return roofLayers(op).forEach((layer) => fillBox(layer, clip, emit));
    case 'stairs':
      return drawStairs(op, clip, emit);
  }
}
