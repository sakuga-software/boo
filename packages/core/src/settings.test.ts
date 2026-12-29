import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSettings, pushOn } from './settings.js';

test('the push switches keep only the known states with a boolean value', () => {
  const settings = parseSettings({ push: { merged: false, ready: true, stalled: 'no', other: false } });
  assert.deepEqual(settings.push, { ready: true, merged: false });
  assert.equal(pushOn(settings, 'merged'), false);
  assert.equal(pushOn(settings, 'ready'), true);
  // A state that the settings do not name is on.
  assert.equal(pushOn(settings, 'conflicts'), true);
});

test('settings with no valid push switch have no push key, and every state is on', () => {
  for (const push of [undefined, null, [], 'off', { other: false }, { merged: 'no' }]) {
    const settings = parseSettings({ push });
    assert.equal('push' in settings, false);
    assert.equal(pushOn(settings, 'merged'), true);
  }
});

test('the sort keeps a known order, and "updated" or an unknown order gives the default', () => {
  assert.equal(parseSettings({ sort: 'repo' }).sort, 'repo');
  assert.equal(parseSettings({ sort: 'updated' }).sort, undefined);
  assert.equal(parseSettings({ sort: 'size' }).sort, undefined);
});

test('the pinned list keeps its keys, and an empty or invalid list gives none', () => {
  assert.deepEqual(parseSettings({ pinned: ['acme/web#2', 'acme/api#7'] }).pinned, ['acme/web#2', 'acme/api#7']);
  assert.equal(parseSettings({ pinned: [] }).pinned, undefined);
  assert.equal(parseSettings({ pinned: 'acme/web#2' }).pinned, undefined);
});

test('the snoozed list keeps the keys with a valid time', () => {
  const until = '2027-01-04T08:00:00.000Z';
  assert.deepEqual(
    parseSettings({ snoozed: { 'acme/web#2': until, 'acme/web#3': 'later', 'acme/web#4': 5 } }).snoozed,
    {
      'acme/web#2': until,
    },
  );
  assert.equal(parseSettings({ snoozed: {} }).snoozed, undefined);
  assert.equal(parseSettings({ snoozed: until }).snoozed, undefined);
});
