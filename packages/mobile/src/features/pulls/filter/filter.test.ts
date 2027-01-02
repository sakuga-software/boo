import assert from 'node:assert/strict';
import { test } from 'node:test';
import { report } from '../report-fixture';
import { choiceWords, hiddenNeeds, parseChoice, repoOfKey, repoRows, showsRepo, toggled } from './filter';

const reports = [
  report({ repo: 'acme/web', number: 1, state: 'conflicts' }),
  report({ repo: 'acme/web', number: 2, state: 'reviewing' }),
  report({ repo: 'acme/boo', number: 3 }),
  report({ repo: 'acme/boo', number: 4, state: 'merged' }),
  report({ repo: 'labs/web', number: 5, state: 'checks failing' }),
];

test('each repository has its counts, and two owners with the same name keep their owner', () => {
  assert.deepEqual(repoRows(reports, []), [
    { repo: 'acme/web', label: 'acme/web', open: 2, needs: 1, ready: 0 },
    { repo: 'acme/boo', label: 'boo', open: 1, needs: 0, ready: 1 },
    { repo: 'labs/web', label: 'labs/web', open: 1, needs: 1, ready: 0 },
  ]);
});

test('a chosen repository stays in the rows after its last pull request', () => {
  const rows = repoRows(reports, ['acme/gone']);
  assert.deepEqual(
    rows.find(({ repo }) => repo === 'acme/gone'),
    { repo: 'acme/gone', label: 'gone', open: 0, needs: 0, ready: 0 },
  );
  assert.deepEqual(choiceWords(['acme/gone'], rows), { name: 'gone' });
});

test('a tap adds or removes a repository, and no repository or all of them is no filter', () => {
  const rows = repoRows(reports, []);
  assert.deepEqual(toggled([], 'acme/web', rows), ['acme/web']);
  assert.deepEqual(toggled(['acme/web'], 'acme/boo', rows), ['acme/web', 'acme/boo']);
  assert.deepEqual(toggled(['acme/web'], 'acme/web', rows), []);
  assert.deepEqual(toggled(['acme/web', 'acme/boo'], 'labs/web', rows), []);
  assert.deepEqual(choiceWords(['acme/web', 'acme/boo'], rows), { name: 'acme/web', more: '+1' });
  assert.deepEqual(choiceWords([], rows), { name: '' });
});

test('what needs the person in a hidden repository is counted', () => {
  const rows = repoRows(reports, []);
  assert.equal(hiddenNeeds([], rows), 0);
  assert.equal(hiddenNeeds(['acme/boo'], rows), 2);
  assert.equal(hiddenNeeds(['acme/web'], rows), 1);
  assert.ok(showsRepo([], 'a/b'));
  assert.ok(!showsRepo(['a/b'], 'a/c'));
  assert.equal(repoOfKey('acme/web#12'), 'acme/web');
});

test('a file that is not a choice shows every repository', () => {
  assert.deepEqual(parseChoice('["a/b","a/b","c/d",3,"x"]'), ['a/b', 'c/d']);
  for (const text of [undefined, '', '{', '{"a":1}', 'null']) assert.deepEqual(parseChoice(text), []);
});
