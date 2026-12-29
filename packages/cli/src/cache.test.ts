import assert from 'node:assert/strict';
import { mkdtemp, readdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cachedRead, cacheDir, DiskCache } from './cache.js';
import { lowOnPoints } from './github.js';

const now = Date.parse('2026-10-24T12:00:00Z');

test('a value younger than the maximum age reads back, an older one does not', async () => {
  const cache = new DiskCache(await mkdtemp(join(tmpdir(), 'boo-cache-')));
  await cache.set('pr-acme/web#1', { head: 'abc' }, now);
  assert.deepEqual(await cache.get('pr-acme/web#1', 30_000, now + 29_000), { value: { head: 'abc' }, at: now });
  assert.equal(await cache.get('pr-acme/web#1', 30_000, now + 30_000), undefined);
  assert.equal(await cache.get('pr-acme/web#1', 0, now), undefined);
});

test('a missing, broken or future entry is a miss, and a write leaves no temporary file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'boo-cache-'));
  const cache = new DiskCache(dir);
  assert.equal(await cache.get('missing', 30_000, now), undefined);
  await cache.set('broken', 1, now);
  const [broken] = (await readdir(dir)).filter((file) => file.startsWith('broken'));
  await writeFile(join(dir, broken!), '{');
  assert.equal(await cache.get('broken', 30_000, now), undefined);
  await cache.set('future', 1, now + 60_000);
  assert.equal(await cache.get('future', 30_000, now), undefined);
  await Promise.all([1, 2, 3].map((value) => cache.set('pr-acme/web#2', value, now)));
  assert.deepEqual(
    (await readdir(dir))
      .filter((file) => !file.startsWith('broken'))
      .map((file) => file.replace(/-[0-9a-f]{8}\.json$/, '')),
    ['future', 'pr-acme_web_2'],
  );
});

test('a write in a folder that cannot exist fails without an error', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'boo-cache-'));
  await writeFile(join(dir, 'file'), '');
  const cache = new DiskCache(join(dir, 'file', 'boo'));
  await cache.set('key', 1, now);
  assert.equal(await cache.get('key', 30_000, now), undefined);
});

test('the cache folder follows XDG_CACHE_HOME', () => {
  assert.equal(cacheDir({ XDG_CACHE_HOME: '/tmp/xdg' }), '/tmp/xdg/boo');
});

test('the watch slows down below 20 % of the GraphQL points', () => {
  const rate = (remaining: number) => ({ limit: 5000, remaining, resetAt: '2026-10-24T13:00:00Z' });
  assert.equal(lowOnPoints(rate(999)), true);
  assert.equal(lowOnPoints(rate(1000)), false);
  assert.equal(lowOnPoints(undefined), false);
});

test('only the owner reads the cache folder and its entries', async () => {
  const dir = join(await mkdtemp(join(tmpdir(), 'boo-cache-')), 'boo');
  await new DiskCache(dir).set('pr-acme/web#1', { head: 'abc' }, now);
  assert.equal((await stat(dir)).mode & 0o777, 0o700);
  const [entry] = await readdir(dir);
  assert.equal((await stat(join(dir, entry!))).mode & 0o777, 0o600);
});

test('a read younger than the maximum age comes from the cache, 0 reads GitHub, and each read fills the cache', async () => {
  const cache = new DiskCache(await mkdtemp(join(tmpdir(), 'boo-cache-')));
  let reads = 0;
  const read = async () => ({ head: `h${++reads}` });
  assert.deepEqual(await cachedRead(cache, 'pr-acme/web#1', 30_000, read), { head: 'h1' });
  assert.deepEqual(await cachedRead(cache, 'pr-acme/web#1', 30_000, read), { head: 'h1' });
  assert.equal(reads, 1);
  assert.deepEqual(await cachedRead(cache, 'pr-acme/web#1', 0, read), { head: 'h2' });
  assert.deepEqual(await cachedRead(cache, 'pr-acme/web#1', 30_000, read), { head: 'h2' });
  assert.equal(reads, 2);
});

test('a failed read caches nothing', async () => {
  const cache = new DiskCache(await mkdtemp(join(tmpdir(), 'boo-cache-')));
  await assert.rejects(cachedRead(cache, 'pr-acme/web#1', 30_000, async () => Promise.reject(new Error('HTTP 502'))));
  assert.equal(await cache.get('pr-acme/web#1', 30_000), undefined);
});

test('one run gets a claim, the others do not until it expires', async () => {
  const cache = new DiskCache(await mkdtemp(join(tmpdir(), 'boo-cache-')));
  const claims = await Promise.all([1, 2, 3, 4].map(() => cache.claim('post-acme/web#1-coderabbit', 120_000)));
  assert.deepEqual(claims.filter(Boolean).length, 1);
  assert.equal(await cache.claim('post-acme/web#2-coderabbit', 120_000), true);
  assert.equal(await cache.claim('post-acme/web#1-coderabbit', 120_000, Date.now() + 121_000), true);
});

test('a released claim goes to the next run at once', async () => {
  const cache = new DiskCache(await mkdtemp(join(tmpdir(), 'boo-cache-')));
  assert.equal(await cache.claim('post-acme/web#1-coderabbit', 120_000), true);
  assert.equal(await cache.claim('post-acme/web#1-coderabbit', 120_000), false);
  await cache.release('post-acme/web#1-coderabbit');
  assert.equal(await cache.claim('post-acme/web#1-coderabbit', 120_000), true);
});

test('two keys with the same readable part get two entries', async () => {
  const cache = new DiskCache(await mkdtemp(join(tmpdir(), 'boo-cache-')));
  await cache.set('pr-a/b_c#1', 'first', now);
  await cache.set('pr-a_b/c#1', 'second', now);
  assert.deepEqual(await cache.get('pr-a/b_c#1', 30_000, now), { value: 'first', at: now });
});

test('a cached read is dated at its start, so a change during the read makes it old', async () => {
  const cache = new DiskCache(await mkdtemp(join(tmpdir(), 'boo-cache-')));
  let readAt = 0;
  await cachedRead(cache, 'pr', 30_000, async () => {
    readAt = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 30));
    return { head: 'h1' };
  });
  const entry = await cache.get('pr', 30_000);
  assert.ok(entry && entry.at <= readAt, `entry dated ${(entry?.at ?? 0) - readAt} ms after the start of the read`);
});
