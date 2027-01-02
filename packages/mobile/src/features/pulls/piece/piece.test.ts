import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cubesOf } from '@/features/block/world/shape';
import { cellsOf, drawingOf } from './piece';

const pull = (title: string, lines: number, number = 12) => ({
  title,
  number,
  lines,
});

test('a piece has the cubes of its size, in one part, and it is always the same', () => {
  for (const title of ['feat: a', 'fix: b', 'refactor: c', 'chore: d', 'docs: e', 'test: f', 'g'])
    for (const lines of [0, 140, 900, 9_000]) {
      const cells = cellsOf(pull(title, lines));
      assert.equal(cells.length, cubesOf(lines), `${title} ${lines}`);
      assert.deepEqual(cellsOf(pull(title, lines)), cells);
      const near = (a: readonly number[], b: readonly number[]) =>
        a.reduce((sum, part, i) => sum + Math.abs(part - b[i]!), 0) === 1;
      const found = new Set([cells[0]!]);
      for (const cell of found) for (const other of cells) if (near(cell, other)) found.add(other);
      assert.equal(found.size, cells.length);
    }
  assert.equal(cellsOf({ title: 'a', number: 1 }).length, 4);
});

test('a cube shows three sides, and a large piece stays a small drawing', () => {
  const cube = drawingOf([[0, 0, 0]]);
  assert.deepEqual(cube.paths.map(({ shade }) => shade).sort(), ['left', 'right', 'top']);
  assert.ok(Math.abs(cube.width - (Math.cos(0.72) + Math.sin(0.72))) < 1e-9);
  for (let number = 1; number < 60; number++) {
    const { paths, width, height } = drawingOf(cellsOf(pull('feat: a', 9_000, number)));
    assert.ok(paths.length <= 14, `${paths.length} paths`);
    assert.ok(width > 1 && height > 1);
    for (const { d } of paths) assert.doesNotMatch(d, /NaN|-/);
  }
});

test('a side that touches another cube is not drawn', () => {
  const { paths } = drawingOf([
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
  ]);
  const count = paths.reduce((sum, { d }) => sum + d.split('M').length - 1, 0);
  // Three cubes have 9 sides to the camera, and two of them touch another cube.
  assert.equal(count, 7);
});
