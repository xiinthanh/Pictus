// The hand-built sample models from phase 1 of the AI build plan: each must stay
// short, print as one piece and fit the grid, so they remain good examples.
import { describe, expect, it } from 'vitest';
import house from '../eval/dsl-samples/house.json';
import tower from '../eval/dsl-samples/tower.json';
import tree from '../eval/dsl-samples/tree.json';
import { findParts, findThinContacts } from '../src/lib/core/analysis';
import { parseBuild, type BuildOp } from '../src/lib/core/build/ops';
import { runBuild } from '../src/lib/core/build/run';
import { VoxelGrid } from '../src/lib/core/grid';
import { defaultPalette } from '../src/lib/core/palette';

/** Phase-1 goal: a recognisable model in at most this many ops, nested ones included. */
const MAX_SAMPLE_OPS = 50;

function countOps(ops: BuildOp[]): number {
  return ops.reduce((n, op) => n + 1 + (op.op === 'repeat' || op.op === 'mirror' ? countOps(op.ops) : 0), 0);
}

describe.each([
  ['house', house],
  ['tower', tower],
  ['tree', tree],
])('DSL sample %s', (_name, sample) => {
  const ops = parseBuild(sample.ops, defaultPalette().length);
  const [sx, sy, sz] = sample.grid;
  const grid = new VoxelGrid(sx, sy, sz);
  const result = runBuild(grid, ops);
  for (const [i, color] of result.pairs) grid.data[i] = color;

  it(`uses at most ${MAX_SAMPLE_OPS} ops`, () => {
    expect(countOps(ops)).toBeLessThanOrEqual(MAX_SAMPLE_OPS);
  });

  it('fits the grid without dropped cells', () => {
    expect(result.warnings).toEqual([]);
  });

  it('prints as one piece without thin contacts', () => {
    expect([findParts(grid).length, findThinContacts(grid).length]).toEqual([1, 0]);
  });
});
