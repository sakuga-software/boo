import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openedAt, type Opened } from './opened-at';

const go = (...paths: string[]) =>
  paths.reduce<Opened | undefined>((before, path) => openedAt(before, path), undefined)!;

test('the sheet of a pull request shows its piece, and the block stays alive under it', () => {
  assert.deepEqual(go('/', '/pull/acme/web/12'), { isHere: true, key: 'acme/web#12', isSeen: true });
  assert.equal(go('/', '/pull/acme/web/12', '/pull/acme/relay/7').key, 'acme/relay#7');
  assert.equal(go('/', '/pull/acme/web/12', '/').key, undefined);
});

test('a screen over the sheet keeps the piece, and the block draws nothing', () => {
  assert.deepEqual(go('/', '/pull/acme/web/12', '/read/acme/web/12'), {
    isHere: true,
    key: 'acme/web#12',
    isSeen: false,
  });
});

test('a screen that is not of the sheet lets the piece go', () => {
  for (const path of ['/day/2027-01-02', '/snooze', '/ci'])
    assert.deepEqual(go('/', '/pull/acme/web/12', path), { isHere: true, key: undefined, isSeen: false }, path);
});

test('a sheet over another tab does not move the block', () => {
  assert.deepEqual(go('/', '/list', '/pull/acme/web/12'), { isHere: false, key: undefined, isSeen: false });
  assert.equal(go('/list', '/', '/pull/acme/web/12').key, 'acme/web#12');
});

test('a link opens the sheet over the block of an app that starts', () => {
  assert.equal(go('/pull/acme/web/12').key, 'acme/web#12');
});
