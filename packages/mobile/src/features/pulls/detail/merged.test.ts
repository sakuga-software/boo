import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leftPull, readLeft } from './merged';
import { report } from '../report-fixture';
import type { MergedPull } from '@/features/day/day';

const pull = { repo: 'acme/web', number: 12 };
const merged = report({ state: 'merged', mergedBy: 'bob', mergedAt: '2026-11-10T10:00:00Z', reviewers: [] });
const day: MergedPull = {
  ...pull,
  title: 'From the history',
  author: 'alice',
  agent: 'claude',
  mergedAt: '2026-11-10T10:00:00Z',
  mergedBy: 'bob',
  reviews: 2,
  changes: { additions: 5, deletions: 1, files: 2 },
  firstSeenAt: '2026-11-10T09:00:00Z',
};

test('the block gives the merge at once, then the history gives the title, the size and who merged', () => {
  const first = leftPull({ ...pull, mergedAt: day.mergedAt });
  assert.deepEqual([first.state, first.title, first.mergedAt], ['merged', undefined, day.mergedAt]);
  assert.equal(first.url, 'https://github.com/acme/web/pull/12');
  const next = leftPull({ ...pull, mergedAt: day.mergedAt, day });
  assert.deepEqual([next.title, next.mergedBy, next.changes?.additions], ['From the history', 'bob', 5]);
  assert.equal(next.reviewers, undefined);
});

test('a pull request that merges under the sheet keeps its score and its checks', () => {
  const before = report();
  const now = leftPull({ ...pull, listed: merged, before });
  assert.equal(now.state, 'merged');
  assert.deepEqual(now.reviewers, before.reviewers);
  // With no older report, the empty reviewers of the list are not "no review".
  assert.equal(leftPull({ ...pull, listed: merged }).reviewers, undefined);
  const read = { ...merged, reviewers: before.reviewers };
  assert.deepEqual(leftPull({ ...pull, listed: merged, read }).reviewers, before.reviewers);
});

test('a pull request that nobody knows is not a merge', () => {
  assert.equal(leftPull(pull).state, 'unknown');
});

const connection = { url: 'https://relay.test', session: 's', login: 'alice' };
const now = new Date(2026, 10, 12, 12);
/** A relay that answers `routes`, and the requests that it got. */
function relay(routes: (url: URL) => { status: number; body: unknown }) {
  const calls: string[] = [];
  const fetchFn = (async (input: string) => {
    const url = new URL(input);
    calls.push(`${url.pathname} ${url.searchParams.get('date') ?? url.searchParams.get('number')}`);
    const { status, body } = routes(url);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}
const work = (list: MergedPull[]) => ({ status: 200, body: { merged: list, previousMerged: 0 } });
const noRoute = { status: 404, body: { error: 'No route for GET /report' } };

test('the report of the relay needs one request', async () => {
  const { calls, fetchFn } = relay(() => ({ status: 200, body: { report: merged } }));
  assert.deepEqual(await readLeft(connection, fetchFn, pull, now), { status: 'ok', read: merged });
  assert.deepEqual(calls, ['/report 12']);
});

test('with an older relay, the day of the merge gives the rest, or each day back', async () => {
  const old = relay((url) => {
    if (url.pathname === '/report') return noRoute;
    return work(url.searchParams.get('date') === '2026-11-10' ? [{ ...day, repo: 'Acme/web' }] : []);
  });
  const found = await readLeft(
    connection,
    old.fetchFn,
    { ...pull, mergedAt: new Date(2026, 10, 10, 9).toISOString() },
    now,
  );
  assert.equal(found.status === 'ok' && found.day?.title, 'From the history');
  assert.deepEqual(old.calls, ['/report 12', '/state/day 2026-11-10']);
  old.calls.length = 0;
  await readLeft(connection, old.fetchFn, pull, now);
  assert.deepEqual(old.calls, [
    '/report 12',
    '/state/day 2026-11-12',
    '/state/day 2026-11-11',
    '/state/day 2026-11-10',
  ]);
});

test('a pull request in no day is known by nobody, and a relay that fails or refuses says it', async () => {
  const none = relay((url) => (url.pathname === '/report' ? noRoute : work([])));
  assert.deepEqual(await readLeft(connection, none.fetchFn, pull, now), { status: 'ok' });
  assert.equal(none.calls.length, 8);
  const broken = relay(() => ({ status: 502, body: {} }));
  assert.equal((await readLeft(connection, broken.fetchFn, pull, now)).status, 'failed');
  const expired = relay(() => ({ status: 401, body: {} }));
  assert.equal((await readLeft(connection, expired.fetchFn, pull, now)).status, 'expired');
});
