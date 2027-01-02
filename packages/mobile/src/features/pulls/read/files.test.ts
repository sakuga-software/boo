import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileGroups, partOf, riskOf } from './files';

const file = (path: string, additions = 1) => ({
  path,
  additions,
  deletions: 0,
  status: 'modified',
  patch: '',
  cut: false,
});

test('each path goes to the part where a person looks for it', () => {
  const parts = {
    first: ['db/migrations/0012_tokens.sql', 'migration/test/a.ts', '.github/workflows/ci.yml'],
    made: ['pnpm-lock.yaml', 'ios/Podfile.lock', 'src/__snapshots__/a.test.ts.snap', 'src/api.generated.ts'],
    tests: ['src/a.test.ts', 'tests/setup.ts', 'e2e/login.ts', 'pkg/a_test.go'],
    docs: ['README.md', 'docs/schema.json'],
    code: ['src/latest/a.ts', 'src/contest.ts', 'src/block.tsx', 'assets/a.png', 'package.json'],
  } as const;
  for (const [part, paths] of Object.entries(parts)) for (const path of paths) assert.equal(partOf(path), part, path);
  assert.equal(riskOf('a.sql'), 'Database migration');
  assert.equal(riskOf('a.ts'), undefined);
});

test('the risky files come first, then the largest ones, and no file is lost', () => {
  const files = [
    file('a.test.ts', 90),
    file('b.ts', 2),
    file('pnpm-lock.yaml', 900),
    file('c.ts', 40),
    file('z/migrations/1.sql'),
    file('a.png', 0),
  ];
  const groups = fileGroups(files);
  assert.deepEqual(
    groups.map(({ part, files: own }) => [part, own.map(({ path }) => path)]),
    [
      ['first', ['z/migrations/1.sql']],
      ['code', ['c.ts', 'b.ts', 'a.png']],
      ['tests', ['a.test.ts']],
      ['made', ['pnpm-lock.yaml']],
    ],
  );
  assert.equal(groups[1]!.lines, 42);
  assert.deepEqual(fileGroups([]), []);
});
