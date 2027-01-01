import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RelayConnection } from '@sakuga-software/boo-core/relay';
import { report } from '../report-fixture';
import { attentionLines, diffLines, noPatch, readPull, sortedMedia, verdictOf } from './reading';

const reading = (...paths: string[]) => ({ head: 'aaa111', files: paths.map((path) => ({ path })) });
const scored = (score: number, onHead = true) =>
  report().reviewers.map((reviewer) => ({ ...reviewer, onHead, score: { score, total: 5 } }));

test('a merge looks safe only with a good score on the head commit and nothing to look at', () => {
  const safe = verdictOf(report(), [], reading('src/a.ts'));
  assert.equal(safe.title, 'Looks safe to merge');
  assert.deepEqual(safe.score, { score: 4, total: 5 });
  assert.deepEqual(
    safe.proofs.map(({ tone }) => tone),
    ['green'],
  );

  const look = (patch: Parameters<typeof report>[0], paths = ['src/a.ts']) =>
    verdictOf(report(patch), [], reading(...paths)).title;
  const read = 'Read it before you merge';
  assert.equal(look({ reviewers: [] }), read);
  assert.equal(look({ reviewers: scored(3) }), read);
  assert.equal(look({ reviewers: scored(5, false) }), read);
  assert.equal(look({ reviewers: [...scored(5), ...scored(2)] }), read);
  assert.equal(look({}, ['db/migrations/0012_a.sql']), read);
  assert.equal(look({}, ['.github/workflows/ci.yml']), read);
  assert.equal(look({ attention: [{ kind: 'critical', text: 'payments', by: 'kento-review[bot]' }] }), read);
  // The files are not read yet.
  assert.equal(verdictOf(report(), [], undefined).title, read);
});

test('the marks of the reviews come first in the reasons, and an older relay gives none', () => {
  const attention = [
    { kind: 'critical' as const, text: 'payments', by: 'kento-review[bot]' },
    { kind: 'human review' as const, text: null, by: null },
  ];
  const { proofs } = verdictOf(report({ attention }), [], reading('a.ts'));
  assert.deepEqual(
    proofs.slice(0, 2).map(({ text }) => text),
    ['Critical change: payments', 'Needs human review'],
  );
  assert.deepEqual(attentionLines({}), []);
});

test('a head that the list does not have yet is never safe', () => {
  const verdict = verdictOf(report(), [], { ...reading('src/a.ts'), head: 'bbb222' });
  assert.equal(verdict.title, 'Read it before you merge');
  assert.match(verdict.proofs[0]!.text, /new commit/);
});

test('a pull request that cannot merge says why, and a failing check is said once', () => {
  const job = { workflow: 'CI', startedAt: null, completedAt: null, url: null };
  const verdict = verdictOf(
    report({
      state: 'checks failing',
      checks: { ...report().checks, failing: ['e2e'], jobs: [{ ...job, name: 'e2e', state: 'failing' }] },
      actions: [{ reason: 'review', note: 'GitHub requires a review' }],
    }),
    [],
    reading('a.ts'),
  );
  assert.equal(verdict.title, 'Not ready to merge');
  assert.equal(verdict.tone, 'red');
  assert.equal(verdictOf(report({ state: 'reviewing' }), [], reading('a.ts')).tone, 'yellow');
  assert.equal(verdict.proofs.filter(({ text }) => /fail/.test(text)).length, 1);
  assert.ok(verdict.proofs.some(({ text }) => text === 'GitHub requires a review'));
  assert.equal(verdictOf(report({ state: 'merged' }), [], undefined).title, 'Already merged');
  assert.equal(verdictOf(report({ state: 'closed' }), [], undefined).title, 'Closed with no merge');
});

test('the lines of a patch keep their mark, and a hunk keeps only its function', () => {
  assert.deepEqual(
    diffLines('@@ -1,2 +1,2 @@ function a() {\n same\n-old\n+new\n\\ No newline at end of file\n@@ -9 +9 @@\n'),
    [
      { kind: 'hunk', text: 'function a() {' },
      { kind: 'same', text: ' same' },
      { kind: 'del', text: '-old' },
      { kind: 'add', text: '+new' },
      { kind: 'hunk', text: '…' },
      { kind: 'same', text: '' },
    ],
  );
});

test('a file with no patch says why, and the recordings come first', () => {
  const file = { path: 'a', status: 'modified', additions: 0, deletions: 0, patch: null, cut: false };
  assert.equal(noPatch(file), 'No text to show.');
  assert.equal(noPatch({ ...file, status: 'renamed' }), 'Only its name changes.');
  assert.equal(noPatch({ ...file, additions: 9_000 }), 'GitHub finds this file too large to show.');
  assert.equal(noPatch({ ...file, cut: true }), 'Too long for the phone. Open it on GitHub.');
  const link = (kind: 'file' | 'image' | 'video') => ({ kind, url: kind, name: kind });
  assert.deepEqual(
    sortedMedia([link('file'), link('image'), link('video')]).map(({ kind }) => kind),
    ['video', 'image', 'file'],
  );
});

test('readPull asks the relay for one pull request, and refuses an answer that is not a reading', async () => {
  const connection = { url: 'https://relay.test', session: 'sess', login: 'alice' } as unknown as RelayConnection;
  const urls: string[] = [];
  const answer = (body: unknown) =>
    (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(body));
    }) as unknown as typeof fetch;
  const value = { repo: 'acme/web', number: 7, head: 'a', body: '', media: [], files: [], moreFiles: false };
  assert.deepEqual(await readPull(connection, answer(value), 'acme/web', '7'), { status: 'ok', value });
  assert.deepEqual(urls, ['https://relay.test/pull?repo=acme%2Fweb&number=7']);
  assert.equal((await readPull(connection, answer({ head: 'a' }), 'acme/web', '7')).status, 'failed');
});
