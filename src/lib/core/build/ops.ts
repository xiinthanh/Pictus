// Shape commands for the `build` tool and the checks that turn untrusted JSON
// from the AI into typed commands. Every problem is collected with its path
// (like "ops[3].ops[0].radius") so the AI can fix them all in one retry.
import { MAX_DIM, type Vec3 } from '../grid';

export type Vec2 = [number, number];
export type Axis2 = 'x' | 'y';
export type Face = 'top' | 'bottom';
export type RoofStyle = 'gable' | 'hip' | 'pyramid' | 'flat';
export type StairDir = '+x' | '-x' | '+y' | '-y';

/** Where the op sits in the request, so warnings can point at it. */
interface Located {
  path: string;
}

export type ShapeOp = Located &
  (
    | { op: 'box'; from: Vec3; to: Vec3; color: number }
    | { op: 'hollow_box'; from: Vec3; to: Vec3; color: number; open: Face[] }
    | { op: 'line'; from: Vec3; to: Vec3; color: number }
    | { op: 'cylinder'; center: Vec2; radius: number; zFrom: number; zTo: number; color: number; isHollow: boolean }
    | { op: 'sphere'; center: Vec3; radius: number; color: number; half: Face | null }
    | {
        op: 'roof';
        from: Vec2;
        to: Vec2;
        z: number;
        style: RoofStyle;
        color: number;
        overhang: number;
        ridge: Axis2 | null;
      }
    | { op: 'stairs'; from: Vec3; to: Vec3; dir: StairDir; color: number }
  );

export type GroupOp = Located &
  (
    | { op: 'repeat'; ops: BuildOp[]; offset: Vec3; count: number }
    | { op: 'mirror'; axis: Axis2; at: number; ops: BuildOp[] }
  );

export type BuildOp = ShapeOp | GroupOp;

/** Coordinates may leave the grid (cells outside are dropped) but not by more than this. */
export const COORD_LIMIT = 2 * MAX_DIM;
/** Ops in one request, nested ones included. */
export const MAX_OPS = 500;
/** How deep repeat/mirror may nest. */
export const MAX_DEPTH = 4;
/** Shapes drawn once repeat and mirror are expanded. */
export const MAX_RUNS = 5000;
/** A long list of problems buries the first one; the AI fixes these and retries. */
const MAX_REPORTED_PROBLEMS = 20;

const FACES: readonly Face[] = ['top', 'bottom'];
const AXES2: readonly Axis2[] = ['x', 'y'];
const ROOF_STYLES: readonly RoofStyle[] = ['gable', 'hip', 'pyramid', 'flat'];
const STAIR_DIRS: readonly StairDir[] = ['+x', '-x', '+y', '-y'];

/** Allowed fields per op, besides "op" itself. */
const FIELDS = {
  box: ['from', 'to', 'color'],
  hollow_box: ['from', 'to', 'color', 'open'],
  line: ['from', 'to', 'color'],
  cylinder: ['center', 'radius', 'z_from', 'z_to', 'color', 'hollow'],
  sphere: ['center', 'radius', 'color', 'half'],
  roof: ['from', 'to', 'z', 'style', 'color', 'overhang', 'ridge'],
  stairs: ['from', 'to', 'dir', 'color'],
  repeat: ['ops', 'offset', 'count'],
  mirror: ['axis', 'at', 'ops'],
} as const;

export type OpName = keyof typeof FIELDS;
export const OP_NAMES = Object.keys(FIELDS) as OpName[];

function shown(v: unknown): string {
  return JSON.stringify(v) ?? 'nothing';
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isOpName(v: unknown): v is OpName {
  return typeof v === 'string' && Object.hasOwn(FIELDS, v);
}

/** Reads fields, recording each problem and returning a placeholder so checking can go on. */
class Reader {
  /** The first problems found, up to MAX_REPORTED_PROBLEMS; `problemCount` counts them all. */
  readonly problems: string[] = [];
  problemCount = 0;
  opCount = 0;
  /** Reading stops at MAX_OPS, so an oversized request is refused without walking all of it. */
  isOverOpLimit = false;

  constructor(readonly paletteLength: number) {}

  fail(path: string, message: string): void {
    this.problemCount++;
    if (this.problems.length < MAX_REPORTED_PROBLEMS) this.problems.push(`${path}: ${message}`);
  }

  int(v: unknown, path: string, min: number, max: number): number {
    if (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max) return v;
    this.fail(path, `must be a whole number from ${min} to ${max} (got ${shown(v)})`);
    return min;
  }

  coord(v: unknown, path: string): number {
    return this.int(v, path, -COORD_LIMIT, COORD_LIMIT);
  }

  vec2(v: unknown, path: string): Vec2 {
    if (!Array.isArray(v) || v.length !== 2) {
      this.fail(path, `must be [x, y] (got ${shown(v)})`);
      return [0, 0];
    }
    return [this.coord(v[0], `${path}[0]`), this.coord(v[1], `${path}[1]`)];
  }

  vec3(v: unknown, path: string): Vec3 {
    if (!Array.isArray(v) || v.length !== 3) {
      this.fail(path, `must be [x, y, z] (got ${shown(v)})`);
      return [0, 0, 0];
    }
    return [this.coord(v[0], `${path}[0]`), this.coord(v[1], `${path}[1]`), this.coord(v[2], `${path}[2]`)];
  }

  color(v: unknown, path: string): number {
    return this.int(v, path, 0, this.paletteLength - 1);
  }

  choice<T extends string>(v: unknown, path: string, options: readonly T[]): T {
    const match = options.find((o) => o === v);
    if (match !== undefined) return match;
    this.fail(path, `must be one of ${options.map((o) => `"${o}"`).join(', ')} (got ${shown(v)})`);
    return options[0];
  }

  bool(v: unknown, path: string): boolean {
    if (typeof v === 'boolean') return v;
    this.fail(path, `must be true or false (got ${shown(v)})`);
    return false;
  }

  /** A whole or half-whole number (x.5 mirrors between two cells). */
  half(v: unknown, path: string): number {
    if (typeof v === 'number' && Number.isInteger(v * 2) && Math.abs(v) <= COORD_LIMIT) return v;
    this.fail(path, `must be a whole number or x.5 from ${-COORD_LIMIT} to ${COORD_LIMIT} (got ${shown(v)})`);
    return 0;
  }
}

function readFaces(r: Reader, v: unknown, path: string): Face[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    r.fail(path, `must be a list of "top" and/or "bottom" (got ${shown(v)})`);
    return [];
  }
  return v.map((f, k) => r.choice(f, `${path}[${k}]`, FACES));
}

type Fields = Record<string, unknown>;

function readCylinder(r: Reader, f: Fields, path: string): ShapeOp {
  return {
    op: 'cylinder',
    path,
    center: r.vec2(f.center, `${path}.center`),
    radius: r.int(f.radius, `${path}.radius`, 0, MAX_DIM),
    zFrom: r.coord(f.z_from, `${path}.z_from`),
    zTo: r.coord(f.z_to, `${path}.z_to`),
    color: r.color(f.color, `${path}.color`),
    isHollow: f.hollow === undefined ? false : r.bool(f.hollow, `${path}.hollow`),
  };
}

function readSphere(r: Reader, f: Fields, path: string): ShapeOp {
  return {
    op: 'sphere',
    path,
    center: r.vec3(f.center, `${path}.center`),
    radius: r.int(f.radius, `${path}.radius`, 0, MAX_DIM),
    color: r.color(f.color, `${path}.color`),
    half: f.half === undefined ? null : r.choice(f.half, `${path}.half`, FACES),
  };
}

function readRoof(r: Reader, f: Fields, path: string): ShapeOp {
  const style = r.choice(f.style, `${path}.style`, ROOF_STYLES);
  const ridge = f.ridge === undefined ? null : r.choice(f.ridge, `${path}.ridge`, AXES2);
  // Only a gable has a ridge to turn; ignoring it on other styles would hide the AI's mistake.
  // (An invalid style is already reported, so only a valid non-gable style is checked here.)
  const isValidStyle = style === f.style;
  if (ridge !== null && isValidStyle && style !== 'gable') {
    r.fail(`${path}.ridge`, `only applies to style "gable" (got style "${style}")`);
  }
  return {
    op: 'roof',
    path,
    from: r.vec2(f.from, `${path}.from`),
    to: r.vec2(f.to, `${path}.to`),
    z: r.coord(f.z, `${path}.z`),
    style,
    color: r.color(f.color, `${path}.color`),
    overhang: f.overhang === undefined ? 0 : r.int(f.overhang, `${path}.overhang`, 0, MAX_DIM),
    ridge,
  };
}

function readShape(r: Reader, name: Exclude<OpName, 'repeat' | 'mirror'>, f: Fields, path: string): ShapeOp {
  if (name === 'cylinder') return readCylinder(r, f, path);
  if (name === 'sphere') return readSphere(r, f, path);
  if (name === 'roof') return readRoof(r, f, path);
  const from = r.vec3(f.from, `${path}.from`);
  const to = r.vec3(f.to, `${path}.to`);
  const color = r.color(f.color, `${path}.color`);
  if (name === 'hollow_box') return { op: name, path, from, to, color, open: readFaces(r, f.open, `${path}.open`) };
  if (name === 'stairs') return { op: name, path, from, to, color, dir: r.choice(f.dir, `${path}.dir`, STAIR_DIRS) };
  return { op: name, path, from, to, color };
}

function readGroup(r: Reader, name: 'repeat' | 'mirror', f: Fields, path: string, depth: number): GroupOp | null {
  if (depth >= MAX_DEPTH) {
    r.fail(path, `repeat/mirror may nest at most ${MAX_DEPTH} levels deep`);
    return null;
  }
  const ops = readList(r, f.ops, `${path}.ops`, depth + 1);
  if (name === 'repeat') {
    const offset = r.vec3(f.offset, `${path}.offset`);
    return { op: name, path, ops, offset, count: r.int(f.count, `${path}.count`, 1, MAX_DIM) };
  }
  return { op: name, path, ops, axis: r.choice(f.axis, `${path}.axis`, AXES2), at: r.half(f.at, `${path}.at`) };
}

function readOp(r: Reader, v: unknown, path: string, depth: number): BuildOp | null {
  r.opCount++;
  if (!isRecord(v)) {
    r.fail(path, `must be an object like {"op": "box", ...} (got ${shown(v)})`);
    return null;
  }
  if (!isOpName(v.op)) {
    r.fail(`${path}.op`, `must be one of ${OP_NAMES.map((n) => `"${n}"`).join(', ')} (got ${shown(v.op)})`);
    return null;
  }
  const name = v.op;
  const allowed: readonly string[] = FIELDS[name];
  for (const key of Object.keys(v)) {
    if (key !== 'op' && !allowed.includes(key)) {
      r.fail(`${path}.${key}`, `is not a field of "${name}" (fields: ${allowed.join(', ')})`);
    }
  }
  if (name === 'repeat' || name === 'mirror') return readGroup(r, name, v, path, depth);
  return readShape(r, name, v, path);
}

function readList(r: Reader, v: unknown, path: string, depth: number): BuildOp[] {
  if (!Array.isArray(v) || v.length === 0) {
    r.fail(path, `must be a non-empty list of ops (got ${shown(v)})`);
    return [];
  }
  const ops: BuildOp[] = [];
  for (let i = 0; i < v.length && !r.isOverOpLimit; i++) {
    if (r.opCount === MAX_OPS) {
      r.isOverOpLimit = true;
      break;
    }
    const op = readOp(r, v[i], `${path}[${i}]`, depth);
    if (op) ops.push(op);
  }
  return ops;
}

/** Shapes drawn once every repeat and mirror is expanded. */
export function countRuns(ops: BuildOp[]): number {
  let runs = 0;
  for (const op of ops) {
    if (op.op === 'repeat') runs += op.count * countRuns(op.ops);
    else if (op.op === 'mirror') runs += 2 * countRuns(op.ops);
    else runs++;
  }
  return runs;
}

/**
 * Checks the `ops` argument of a build request and returns it typed. Throws one
 * Error listing every problem found (up to a limit), each with its path.
 */
export function parseBuild(input: unknown, paletteLength: number): BuildOp[] {
  const r = new Reader(paletteLength);
  const ops = readList(r, input, 'ops', 0);
  if (r.problemCount === 0 && !r.isOverOpLimit) {
    const runs = countRuns(ops);
    if (runs > MAX_RUNS) {
      r.fail('ops', `expands to ${runs} shapes after repeat/mirror; the limit is ${MAX_RUNS}`);
    }
  }
  if (r.problemCount > 0 || r.isOverOpLimit) {
    // The op limit goes first: it is the problem to fix first, and the rest come from a partial read.
    const limit = r.isOverOpLimit
      ? [`- ops: has more than ${MAX_OPS} ops including nested ones; the limit is ${MAX_OPS}`]
      : [];
    const listed = [...limit, ...r.problems.map((p) => `- ${p}`)];
    const more = r.problemCount - r.problems.length;
    if (more > 0) listed.push(`- …and ${more} more`);
    throw new Error(`Nothing was built. Fix these problems and call build again:\n${listed.join('\n')}`);
  }
  return ops;
}
