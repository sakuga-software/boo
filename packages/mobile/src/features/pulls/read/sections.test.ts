import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LINES_AT_ONCE, piecesOf, sectionsOf } from './sections';

const file = (path: string, patch: string | null = '+a', cut = false) => ({
  path,
  patch,
  cut,
  additions: 1,
  deletions: 0,
  status: 'modified',
});
const files = [file('a.ts'), file('pnpm-lock.yaml'), file('db/migrations/1.sql'), file('b.ts')];
const pieces = new Map(files.map((one) => [one.path, piecesOf(one)]));
const open = (toggled: string[]) =>
  sectionsOf(files, pieces, new Set(toggled))
    .filter(({ folded }) => !folded)
    .map(({ key }) => key);

test('each file is open, but the ones that a tool made', () => {
  const sections = sectionsOf(files, pieces, new Set());
  assert.deepEqual(
    sections.map(({ key, folded, title }) => [key, folded, title?.text]),
    [
      ['db/migrations/1.sql', false, 'Look here first'],
      ['a.ts', false, 'Code'],
      ['b.ts', false, undefined],
      ['pnpm-lock.yaml', true, 'Made by a tool'],
    ],
  );
  assert.equal(sections[3]!.made, 'Lockfile');
  assert.equal(sections[3]!.data.length, 0);
});

test('a fold changes one file only', () => {
  assert.deepEqual(open(['a.ts']), ['db/migrations/1.sql', 'b.ts']);
  assert.deepEqual(open(['pnpm-lock.yaml']), ['db/migrations/1.sql', 'a.ts', 'b.ts', 'pnpm-lock.yaml']);
});

test('a long diff comes in small parts with all its lines, and a cut is said', () => {
  const patch = Array.from({ length: 100 }, (_, index) => `+line ${index}`).join('\n');
  const parts = piecesOf(file('a.ts', patch, true));
  const rows = parts.flatMap((part) => ('rows' in part ? part.rows : []));
  assert.equal(rows.length, 100);
  assert.ok(parts.every((part) => !('rows' in part) || part.rows.length <= LINES_AT_ONCE));
  assert.match((parts.at(-1) as { note: string }).note, /cuts/);
  assert.equal(new Set(parts.map(({ key }) => key)).size, parts.length);
  assert.deepEqual(piecesOf(file('a.png', null)).length, 1);
});
