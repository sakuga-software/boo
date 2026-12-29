import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesFilter } from './filter.js';

test('a filter keeps a text that has each of its words, in any order and in any case', () => {
  const text = 'acme/web#12 feat(search): filter the results checks failing claude/search';
  assert.equal(matchesFilter(text, ''), true);
  assert.equal(matchesFilter(text, '  '), true);
  assert.equal(matchesFilter(text, 'web#12'), true);
  assert.equal(matchesFilter(text, 'FAILING search'), true);
  assert.equal(matchesFilter(text, 'failing api'), false);
});
