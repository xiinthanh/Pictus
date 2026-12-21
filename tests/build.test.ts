import { describe, expect, it } from 'vitest';
import { findParts, findThinContacts } from '../src/lib/core/analysis';
import { COORD_LIMIT, MAX_DEPTH, MAX_OPS, MAX_RUNS, parseBuild } from '../src/lib/core/build/ops';
import { MAX_CELL_VISITS, runBuild } from '../src/lib/core/build/run';
import { lineCells } from '../src/lib/core/build/shapes';
import { MAX_DIM, VoxelGrid, type Vec3 } from '../src/lib/core/grid';

/** Default palette size: index 0 (empty) plus 16 colors. */
const PALETTE_LENGTH = 17;

/** Parses and runs `ops` on an empty grid, applies the writes and returns the grid plus the build result. */
function build(ops: unknown[], size: Vec3 = [8, 8, 8]) {
  const grid = new VoxelGrid(...size);
  const result = runBuild(grid, parseBuild(ops, PALETTE_LENGTH));
  for (const [i, color] of result.pairs) grid.data[i] = color;
  return { grid, ...result };
}

function filledCells(grid: VoxelGrid): Vec3[] {
  const out: Vec3[] = [];
  grid.data.forEach((v, i) => {
    if (v !== 0) out.push(grid.coords(i));
  });
  return out;
}

/** The parse error message for `ops`, or '' when they are valid. */
function problems(ops: unknown): string {
  try {
    parseBuild(ops, PALETTE_LENGTH);
    return '';
  } catch (e) {
    return (e as Error).message;
  }
}

describe('parseBuild', () => {
  it('accepts one valid op of every kind', () => {
    const ops = [
      { op: 'box', from: [0, 0, 0], to: [1, 1, 1], color: 1 },
      { op: 'hollow_box', from: [0, 0, 0], to: [3, 3, 3], color: 1, open: ['top'] },
      { op: 'line', from: [0, 0, 0], to: [3, 2, 1], color: 1 },
      { op: 'cylinder', center: [3, 3], radius: 2, z_from: 0, z_to: 3, color: 1, hollow: true },
      { op: 'sphere', center: [3, 3, 3], radius: 2, color: 1, half: 'top' },
      { op: 'roof', from: [0, 0], to: [5, 3], z: 4, style: 'gable', color: 1, overhang: 1, ridge: 'y' },
      { op: 'stairs', from: [0, 0, 0], to: [3, 1, 3], dir: '-y', color: 1 },
      { op: 'repeat', offset: [1, 0, 0], count: 2, ops: [{ op: 'box', from: [0, 0, 0], to: [0, 0, 0], color: 1 }] },
      { op: 'mirror', axis: 'x', at: 3.5, ops: [{ op: 'box', from: [0, 0, 0], to: [0, 0, 0], color: 1 }] },
    ];
    expect(problems(ops)).toBe('');
  });

  it('rejects a ridge on a roof style that has none', () => {
    const ops = [{ op: 'roof', from: [0, 0], to: [5, 3], z: 0, style: 'hip', ridge: 'y', color: 1 }];
    expect(problems(ops)).toContain('ops[0].ridge: only applies to style "gable" (got style "hip")');
  });

  it('shows the op limit first when an oversized request is also full of mistakes', () => {
    const ops = Array.from({ length: MAX_OPS * 2 }, () => ({ op: 'cube' }));
    expect(problems(ops)).toContain(`the limit is ${MAX_OPS}`);
  });

  it('rejects an empty list', () => {
    expect(problems([])).toContain('ops: must be a non-empty list');
  });

  it('rejects input that is not a list', () => {
    expect(problems({ op: 'box' })).toContain('ops: must be a non-empty list');
  });

  it('names an unknown op and lists the known ones', () => {
    expect(problems([{ op: 'cube' }])).toMatch(/ops\[0\]\.op: must be one of "box".*\(got "cube"\)/);
  });

  it('rejects a field the op does not have', () => {
    expect(problems([{ op: 'box', from: [0, 0, 0], to: [0, 0, 0], color: 1, mat: 'stone' }])).toContain(
      'ops[0].mat: is not a field of "box"',
    );
  });

  it('reports every problem with its nested path in one error', () => {
    const msg = problems([
      { op: 'box', from: [0, 0], to: [0, 0, 0], color: 1 },
      { op: 'repeat', offset: [1, 0, 0], count: 0, ops: [{ op: 'sphere', center: [0, 0, 0], radius: -2, color: 1 }] },
    ]);
    expect(msg).toContain('Nothing was built');
    expect(msg).toContain('ops[0].from: must be [x, y, z] (got [0,0])');
    expect(msg).toContain('ops[1].count: must be a whole number from 1');
    expect(msg).toContain('ops[1].ops[0].radius: must be a whole number from 0 to 128 (got -2)');
  });

  it('rejects a color past the end of the palette', () => {
    expect(problems([{ op: 'box', from: [0, 0, 0], to: [0, 0, 0], color: PALETTE_LENGTH }])).toContain(
      `ops[0].color: must be a whole number from 0 to ${PALETTE_LENGTH - 1}`,
    );
  });

  it('rejects a coordinate beyond the allowed distance from the grid', () => {
    expect(problems([{ op: 'box', from: [COORD_LIMIT + 1, 0, 0], to: [0, 0, 0], color: 1 }])).toContain(
      'ops[0].from[0]: must be a whole number',
    );
  });

  it('rejects a mirror plane that is neither whole nor x.5', () => {
    const ops = [{ op: 'mirror', axis: 'x', at: 3.3, ops: [{ op: 'box', from: [0, 0, 0], to: [0, 0, 0], color: 1 }] }];
    expect(problems(ops)).toContain('ops[0].at: must be a whole number or x.5');
  });

  it(`rejects repeat/mirror nested deeper than ${MAX_DEPTH} levels`, () => {
    let ops: unknown[] = [{ op: 'box', from: [0, 0, 0], to: [0, 0, 0], color: 1 }];
    for (let i = 0; i <= MAX_DEPTH; i++) ops = [{ op: 'repeat', offset: [0, 0, 0], count: 1, ops }];
    expect(problems(ops)).toContain(`may nest at most ${MAX_DEPTH} levels deep`);
  });

  it(`rejects more than ${MAX_OPS} ops`, () => {
    const ops = Array.from({ length: MAX_OPS + 1 }, () => ({ op: 'box', from: [0, 0, 0], to: [0, 0, 0], color: 1 }));
    expect(problems(ops)).toContain(`the limit is ${MAX_OPS}`);
  });

  it(`rejects a request that expands to more than ${MAX_RUNS} shapes`, () => {
    const inner = [{ op: 'box', from: [0, 0, 0], to: [0, 0, 0], color: 1 }];
    const ops = [
      {
        op: 'repeat',
        offset: [0, 0, 0],
        count: 100,
        ops: [{ op: 'repeat', offset: [0, 0, 0], count: 100, ops: inner }],
      },
    ];
    expect(problems(ops)).toContain(`expands to 10000 shapes after repeat/mirror; the limit is ${MAX_RUNS}`);
  });
});

describe('runBuild shapes', () => {
  it('fills a box between corners given in any order, both ends included', () => {
    const { grid } = build([{ op: 'box', from: [3, 2, 1], to: [2, 0, 4], color: 5 }]);
    expect(grid.count()).toBe(2 * 3 * 4);
    expect(grid.get(2, 0, 1)).toBe(5);
  });

  it('makes a hollow box a one-cell shell', () => {
    const { grid } = build([{ op: 'hollow_box', from: [0, 0, 0], to: [3, 3, 3], color: 1 }]);
    expect([grid.count(), grid.get(1, 1, 1)]).toEqual([64 - 8, 0]);
  });

  it('leaves just the walls of a one-layer hollow box with an open face', () => {
    const { grid } = build([{ op: 'hollow_box', from: [0, 0, 0], to: [3, 3, 0], color: 1, open: ['top'] }]);
    expect([grid.count(), grid.get(1, 1, 0)]).toEqual([12, 0]);
  });

  it('fills a one-layer hollow box with no open face', () => {
    expect(build([{ op: 'hollow_box', from: [0, 0, 0], to: [3, 3, 0], color: 1 }]).grid.count()).toBe(16);
  });

  it('leaves the open faces of a hollow box empty', () => {
    const { grid } = build([{ op: 'hollow_box', from: [0, 0, 0], to: [3, 3, 3], color: 1, open: ['top', 'bottom'] }]);
    expect([grid.count(), grid.get(1, 1, 3), grid.get(1, 1, 0), grid.get(0, 1, 3)]).toEqual([48, 0, 0, 1]);
  });

  it('draws a line through face-sharing cells from end to end', () => {
    const cells = lineCells([0, 0, 0], [5, -3, 2]);
    expect(cells[0]).toEqual([0, 0, 0]);
    expect(cells[cells.length - 1]).toEqual([5, -3, 2]);
    const steps = cells.slice(1).map((c, i) => c.reduce((s, v, k) => s + Math.abs(v - cells[i][k]), 0));
    expect(steps.every((s) => s === 1)).toBe(true);
  });

  it('draws a single cell for a zero-length line', () => {
    expect(lineCells([2, 2, 2], [2, 2, 2])).toEqual([[2, 2, 2]]);
  });

  it('draws a diagonal line that prints as one piece without thin contacts', () => {
    const { grid } = build([{ op: 'line', from: [0, 0, 0], to: [7, 5, 6], color: 1 }]);
    expect([findParts(grid).length, findThinContacts(grid).length]).toEqual([1, 0]);
  });

  it('makes a radius-0 cylinder a one-cell post', () => {
    const { grid } = build([{ op: 'cylinder', center: [3, 3], radius: 0, z_from: 5, z_to: 1, color: 1 }]);
    expect([grid.count(), grid.get(3, 3, 1), grid.get(3, 3, 5)]).toEqual([5, 1, 1]);
  });

  it('makes a cylinder cross-section symmetric about its center', () => {
    const { grid } = build([{ op: 'cylinder', center: [4, 4], radius: 3, z_from: 0, z_to: 0, color: 1 }], [9, 9, 1]);
    const mirrored = filledCells(grid).every(([x, y]) => grid.get(8 - x, y, 0) && grid.get(x, 8 - y, 0));
    expect(mirrored).toBe(true);
  });

  it('makes a hollow cylinder a closed ring with an empty middle and no thin contacts', () => {
    const { grid } = build(
      [{ op: 'cylinder', center: [8, 8], radius: 6, z_from: 0, z_to: 2, color: 1, hollow: true }],
      [17, 17, 3],
    );
    expect([grid.get(8, 8, 1), findParts(grid).length, findThinContacts(grid).length]).toEqual([0, 1, 0]);
  });

  it('makes a radius-0 sphere a single cell', () => {
    const { grid } = build([{ op: 'sphere', center: [2, 2, 2], radius: 0, color: 1 }]);
    expect(filledCells(grid)).toEqual([[2, 2, 2]]);
  });

  it('keeps only the upper half of a sphere with half "top"', () => {
    const { grid } = build([{ op: 'sphere', center: [4, 4, 4], radius: 3, color: 1, half: 'top' }], [9, 9, 9]);
    const zs = filledCells(grid).map((c) => c[2]);
    expect([Math.min(...zs), Math.max(...zs)]).toEqual([4, 7]);
  });

  it('runs a gable ridge along the longer side by default, narrowing each layer by one per side', () => {
    const { grid } = build([{ op: 'roof', from: [0, 0], to: [9, 3], z: 0, style: 'gable', color: 1 }], [10, 4, 4]);
    expect([grid.count(), grid.get(0, 0, 1), grid.get(9, 1, 1), grid.get(0, 1, 2)]).toEqual([40 + 20, 0, 1, 0]);
  });

  it('turns a gable ridge when ridge is given', () => {
    const { grid } = build(
      [{ op: 'roof', from: [0, 0], to: [9, 3], z: 0, style: 'gable', ridge: 'y', color: 1 }],
      [10, 4, 6],
    );
    expect([grid.get(4, 0, 4), grid.get(0, 0, 1), grid.get(4, 0, 5)]).toEqual([1, 0, 0]);
  });

  it('extends the roof footprint by the overhang on every side', () => {
    const { grid } = build([{ op: 'roof', from: [2, 2], to: [5, 5], z: 0, style: 'flat', color: 1, overhang: 2 }]);
    expect([grid.count(), grid.get(0, 0, 0), grid.get(7, 7, 0)]).toEqual([64, 1, 1]);
  });

  it('closes a hip roof to a ridge and a pyramid roof to a point', () => {
    const roof = (style: string) =>
      build([{ op: 'roof', from: [0, 0], to: [9, 5], z: 0, style, color: 1 }], [10, 6, 4]).grid;
    const topLayer = (g: VoxelGrid) => filledCells(g).filter((c) => c[2] === 2).length;
    expect([topLayer(roof('hip')), topLayer(roof('pyramid'))]).toEqual([6 * 2, 2 * 2]);
  });

  it('keeps each side of a pyramid roof at its parity, so a 4 × 5 footprint ends in a 2 × 3 top', () => {
    const { grid } = build([{ op: 'roof', from: [0, 0], to: [3, 4], z: 0, style: 'pyramid', color: 1 }], [4, 5, 3]);
    const top = filledCells(grid).filter((c) => c[2] === 1);
    expect(top).toEqual([
      [1, 1, 1],
      [2, 1, 1],
      [1, 2, 1],
      [2, 2, 1],
      [1, 3, 1],
      [2, 3, 1],
    ]);
  });

  it('stacks every roof style without thin contacts', () => {
    for (const style of ['gable', 'hip', 'pyramid', 'flat']) {
      const { grid } = build([{ op: 'roof', from: [1, 1], to: [12, 8], z: 0, style, color: 1 }], [14, 10, 8]);
      expect([style, findParts(grid).length, findThinContacts(grid).length]).toEqual([style, 1, 0]);
    }
  });

  it('raises stairs one cell per cell along dir', () => {
    const up = build([{ op: 'stairs', from: [0, 0, 0], to: [3, 0, 3], dir: '+x', color: 1 }]).grid;
    const down = build([{ op: 'stairs', from: [0, 0, 0], to: [3, 0, 3], dir: '-x', color: 1 }]).grid;
    expect([up.count(), up.get(0, 0, 1), up.get(3, 0, 3), down.get(0, 0, 3), down.get(3, 0, 1)]).toEqual([
      10, 0, 1, 1, 0,
    ]);
  });
});

describe('runBuild order, groups and clipping', () => {
  it('lets a later op overwrite an earlier one and color 0 erase', () => {
    const { grid } = build([
      { op: 'box', from: [0, 0, 0], to: [2, 2, 2], color: 1 },
      { op: 'box', from: [1, 1, 1], to: [1, 1, 2], color: 0 },
      { op: 'box', from: [0, 0, 0], to: [0, 0, 0], color: 4 },
    ]);
    expect([grid.count(), grid.get(1, 1, 1), grid.get(0, 0, 0)]).toEqual([25, 0, 4]);
  });

  it('repeats ops count times, shifting by offset each time', () => {
    const { grid, runs } = build([
      { op: 'repeat', offset: [2, 0, 1], count: 3, ops: [{ op: 'box', from: [0, 0, 0], to: [0, 0, 0], color: 1 }] },
    ]);
    expect([runs, filledCells(grid)]).toEqual([
      3,
      [
        [0, 0, 0],
        [2, 0, 1],
        [4, 0, 2],
      ],
    ]);
  });

  it('mirrors across a plane between two cells when at ends in .5', () => {
    const { grid } = build([
      { op: 'mirror', axis: 'x', at: 3.5, ops: [{ op: 'box', from: [0, 1, 0], to: [1, 1, 0], color: 1 }] },
    ]);
    expect(filledCells(grid).map((c) => c[0])).toEqual([0, 1, 6, 7]);
  });

  it('mirrors across a cell when at is whole, flipping stairs with it', () => {
    const { grid } = build([
      { op: 'mirror', axis: 'y', at: 4, ops: [{ op: 'stairs', from: [0, 0, 0], to: [0, 2, 2], dir: '+y', color: 1 }] },
    ]);
    expect([grid.get(0, 2, 2), grid.get(0, 6, 2), grid.get(0, 7, 1), grid.get(0, 7, 2)]).toEqual([1, 1, 1, 0]);
  });

  it('applies nested repeat and mirror in the right order', () => {
    const { grid } = build([
      {
        op: 'mirror',
        axis: 'x',
        at: 3.5,
        ops: [
          { op: 'repeat', offset: [0, 2, 0], count: 2, ops: [{ op: 'box', from: [0, 0, 0], to: [0, 0, 0], color: 1 }] },
        ],
      },
    ]);
    expect(filledCells(grid)).toEqual([
      [0, 0, 0],
      [7, 0, 0],
      [0, 2, 0],
      [7, 2, 0],
    ]);
  });

  it('drops cells outside the grid and warns once per op with the number dropped', () => {
    const { grid, warnings } = build([
      { op: 'repeat', offset: [0, 0, 1], count: 3, ops: [{ op: 'box', from: [-2, 0, 0], to: [1, 0, 0], color: 1 }] },
    ]);
    expect(grid.count()).toBe(6);
    expect(warnings).toEqual(['ops[0].ops[0] (box): all 3 copies were cut at the grid edge, dropping 6 cells.']);
  });

  it('says how many cells a single shape lost at the grid edge', () => {
    const { warnings } = build([{ op: 'line', from: [-1, 0, 0], to: [3, 0, 0], color: 1 }]);
    expect(warnings).toEqual(['ops[0] (line): 1 cell outside the grid was dropped.']);
  });

  it('counts the dropped cells of a round shape exactly, not by its bounding box', () => {
    // Radius 1 is the centre plus its 18 face and edge neighbours; 5 of them have x = -1.
    const { warnings } = build([{ op: 'sphere', center: [0, 4, 4], radius: 1, color: 1 }]);
    expect(warnings).toEqual(['ops[0] (sphere): 5 cells outside the grid were dropped.']);
  });

  it('counts a shape whose cells all miss the grid as outside, even when its box overlaps it', () => {
    // A hollow cylinder wider than the grid has its whole rim outside.
    const { runs, skipped, warnings } = build([
      { op: 'cylinder', center: [4, 4], radius: 20, z_from: 0, z_to: 2, color: 1, hollow: true },
    ]);
    expect([runs, skipped, warnings]).toEqual([
      0,
      1,
      ['ops[0] (cylinder): lies entirely outside the grid; nothing was drawn.'],
    ]);
  });

  it('does not warn about the empty top of a stairs box that the steps never reach', () => {
    expect(build([{ op: 'stairs', from: [0, 0, 0], to: [3, 0, 10], dir: '+x', color: 1 }]).warnings).toEqual([]);
  });

  it('warns when a shape lands entirely outside the grid', () => {
    const { pairs, warnings } = build([{ op: 'sphere', center: [-10, 0, 0], radius: 2, color: 1 }]);
    expect([pairs.length, warnings]).toEqual([
      0,
      ['ops[0] (sphere): lies entirely outside the grid; nothing was drawn.'],
    ]);
  });

  it('gives no warnings for a shape inside the grid', () => {
    expect(build([{ op: 'box', from: [0, 0, 0], to: [7, 7, 7], color: 1 }]).warnings).toEqual([]);
  });

  it('leaves the grid itself unchanged', () => {
    const grid = new VoxelGrid(4, 4, 4);
    runBuild(grid, parseBuild([{ op: 'box', from: [0, 0, 0], to: [3, 3, 3], color: 1 }], PALETTE_LENGTH));
    expect(grid.count()).toBe(0);
  });

  it(`refuses a build that would write more than ${MAX_CELL_VISITS} cells`, () => {
    const full = { op: 'box', from: [0, 0, 0], to: [MAX_DIM - 1, MAX_DIM - 1, MAX_DIM - 1], color: 1 };
    const writesPerBox = MAX_DIM ** 3;
    const ops = [
      { op: 'repeat', offset: [0, 0, 0], count: Math.ceil(MAX_CELL_VISITS / writesPerBox) + 1, ops: [full] },
    ];
    const grid = new VoxelGrid(MAX_DIM, MAX_DIM, MAX_DIM);
    expect(() => runBuild(grid, parseBuild(ops, PALETTE_LENGTH))).toThrow(/more than 20000000 cells/);
  });

  it('refuses a build that would visit too many cells even when it draws none', () => {
    // A hollow cylinder wider than the grid keeps only its rim, which lies outside: it visits every
    // cell of the grid and draws nothing. Enough of them could freeze the app if only drawn cells counted.
    const c = MAX_DIM / 2;
    const ring = {
      op: 'cylinder',
      center: [c, c],
      radius: MAX_DIM,
      z_from: 0,
      z_to: MAX_DIM - 1,
      color: 1,
      hollow: true,
    };
    const count = Math.ceil(MAX_CELL_VISITS / MAX_DIM ** 3) + 1;
    const ops = [{ op: 'repeat', offset: [0, 0, 0], count, ops: [ring] }];
    const grid = new VoxelGrid(MAX_DIM, MAX_DIM, MAX_DIM);
    expect(() => runBuild(grid, parseBuild(ops, PALETTE_LENGTH))).toThrow(/more than 20000000 cells/);
  });

  it('counts a long line by its cells, not its bounding box, so many of them still fit', () => {
    const line = { op: 'line', from: [0, 0, 0], to: [MAX_DIM - 1, MAX_DIM - 1, MAX_DIM - 1], color: 1 };
    const ops = [
      {
        op: 'repeat',
        offset: [0, 0, 0],
        count: 60,
        ops: [{ op: 'repeat', offset: [0, 0, 0], count: 60, ops: [line] }],
      },
    ];
    const grid = new VoxelGrid(MAX_DIM, MAX_DIM, MAX_DIM);
    expect(runBuild(grid, parseBuild(ops, PALETTE_LENGTH)).runs).toBe(3600);
  });

  it('counts only shapes that reach the grid and says how many repeat copies fell outside', () => {
    const { runs, warnings } = build([
      { op: 'repeat', offset: [3, 0, 0], count: 5, ops: [{ op: 'box', from: [0, 0, 0], to: [2, 0, 0], color: 1 }] },
    ]);
    expect([runs, warnings]).toEqual([
      3,
      [
        'ops[0].ops[0] (box): 2 of 5 copies lie entirely outside the grid and drew nothing; 1 of 5 copies were cut at the grid edge, dropping 1 cell.',
      ],
    ]);
  });
});
