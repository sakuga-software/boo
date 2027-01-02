import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReportJob } from '../jobs/jobs';
import { report } from '../report-fixture';
import { askLine, postAction, powerIn, rerunProgress, type AskState, type PullAction } from './actions';

const connection = { url: 'https://relay.test', session: 's', login: 'alice' };
const request = { repo: 'acme/web', number: 12, sha: 'aaa111' };
const answer = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
const post = (status: number, body: unknown) => postAction(connection, answer(status, body), '/rerun', request);

test('the power comes from the installation of the owner, and an old relay says nothing of it', () => {
  const list = [{ account: 'Acme', canRerun: false, canAsk: true }, { account: 'old' }];
  assert.equal(powerIn(list, 'acme/web', 'canRerun'), 'permission');
  assert.equal(powerIn(list, 'acme/web', 'canAsk'), 'yes');
  assert.equal(powerIn(list, 'old/web', 'canRerun'), 'relay');
  assert.equal(powerIn(undefined, 'acme/web', 'canRerun'), 'unknown');
});

test('an action goes with the session, and the answer says what starts', async () => {
  let sent: { url: string; init: RequestInit } | undefined;
  const fetchFn = (async (url: string, init: RequestInit) => {
    sent = { url, init };
    return new Response(JSON.stringify({ jobs: ['e2e'], refused: 'busy' }), { status: 202 });
  }) as unknown as typeof fetch;
  const result = await postAction(connection, fetchFn, '/ask', { ...request, reviewer: 'bob' });
  assert.deepEqual(result, { status: 'done', jobs: ['e2e'], refused: 'busy' });
  assert.equal(sent?.url, 'https://relay.test/ask');
  assert.equal(sent?.init.redirect, 'error');
  assert.deepEqual(JSON.parse(String(sent?.init.body)), { ...request, reviewer: 'bob' });
});

test('an old relay and an App with no permission send the person to GitHub, and a refusal does not', async () => {
  assert.equal((await post(404, { error: 'No route for POST /rerun' })).status, 'github');
  assert.equal((await post(403, { error: 'x', code: 'no-write' })).status, 'github');
  assert.deepEqual(await post(403, { error: 'alice cannot write to acme/web', code: 'no-right' }), {
    status: 'failed',
    message: 'alice cannot write to acme/web.',
  });
  assert.equal((await post(404, { error: 'No pull request', code: 'no-pull' })).status, 'failed');
  assert.equal((await post(401, {})).status, 'expired');
  // A success needs its own status: another server can answer 200 or 204.
  assert.equal((await post(200, {})).status, 'failed');
  const slow = ((_url: string, init: RequestInit) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
    })) as unknown as typeof fetch;
  const late = await postAction(connection, slow, '/rerun', request, 5);
  assert.match(late.status === 'failed' ? late.message : '', /Look at GitHub/);
});

const OLD = '2026-11-10T10:00:00Z';
const NEW = '2026-11-10T11:00:10Z';
const now = new Date('2026-11-10T11:02:00Z');
const job = (name: string, state: ReportJob['state'], startedAt: string | null): ReportJob => ({
  name,
  workflow: 'CI',
  state,
  startedAt,
  completedAt: null,
  url: null,
});
const rerun = (patch: Partial<PullAction> = {}): PullAction => ({
  kind: 'rerun',
  sha: 'aaa111',
  at: Date.parse('2026-11-10T11:00:00Z'),
  before: { 'CI/e2e (chrome)': OLD },
  result: { status: 'done', jobs: ['e2e (chrome)'] },
  ...patch,
});
const progress = (jobs: ReportJob[], action = rerun(), at = now, headSha = 'aaa111') => {
  const { title, busy, tone } = rerunProgress(action, report({ headSha, checks: { ...report().checks, jobs } }), at);
  return [title, busy, tone];
};

test('a rerun goes from the tap to its result, and an old failure is not the result', () => {
  const e2e = 'e2e (chrome)';
  assert.deepEqual(progress([job(e2e, 'failing', OLD)], { ...rerun(), result: undefined } as never), [
    'Asking GitHub to run e2e again',
    true,
    'cyan',
  ]);
  assert.deepEqual(progress([job(e2e, 'failing', OLD)]), ['Waiting to run e2e again', true, 'cyan']);
  assert.deepEqual(progress([job(e2e, 'waiting', null)]), ['Running e2e again', true, 'cyan']);
  assert.deepEqual(progress([job(e2e, 'running', NEW)]), ['Running e2e again', true, 'cyan']);
  assert.deepEqual(progress([job(e2e, 'passed', NEW)]), ['e2e passed', false, 'green']);
  assert.deepEqual(progress([job(e2e, 'failing', NEW)]), ['e2e failed again', false, 'red']);
});

test('a rerun that never starts, a new commit and a refusal end the wait', () => {
  const failing = [job('e2e (chrome)', 'failing', OLD)];
  assert.deepEqual(progress(failing, rerun(), new Date('2026-11-10T11:06:00Z')), [
    'No start yet: e2e',
    false,
    'yellow',
  ]);
  assert.deepEqual(progress(failing, rerun(), now, 'bbb222'), ['A new commit came', false, 'gray']);
  const refused = rerun({ result: { status: 'failed', message: 'This workflow is already running.' } });
  assert.deepEqual(progress(failing, refused), ['Could not run e2e again', false, 'red']);
});

test('an action that GitHub must do is not a failure', () => {
  const sent = rerun({ result: { status: 'github', message: 'This relay is too old to do it: use GitHub' } });
  assert.deepEqual(progress([job('e2e (chrome)', 'failing', OLD)], sent), ['Run e2e again on GitHub', false, 'gray']);
});

test('a rerun of several jobs ends when each one ends', () => {
  const two = rerun({ before: { 'CI/e2e': OLD, 'CI/unit': OLD }, result: { status: 'done', jobs: ['e2e', 'unit'] } });
  const of = (a: ReportJob, b: ReportJob) => progress([a, b], two)[0];
  assert.equal(of(job('e2e', 'passed', NEW), job('unit', 'failing', OLD)), 'Running 2 jobs again');
  assert.equal(of(job('e2e', 'passed', NEW), job('unit', 'running', NEW)), 'Running 2 jobs again');
  assert.equal(of(job('e2e', 'passed', NEW), job('unit', 'failing', NEW)), 'unit failed again');
  assert.equal(of(job('e2e', 'passed', NEW), job('unit', 'passed', NEW)), '2 jobs passed');
});

test('an ask shows the send, the wait, and the answer of the bot', () => {
  const kento = { ...report().reviewers[0]!, mark: 'stale', onHead: false };
  const line = (ask: AskState['last'], action?: Partial<PullAction>, patch: object = {}) => {
    const reviewer = { ...kento, ...patch, ask: { can: true, last: ask } };
    const found = askLine(reviewer, action && rerun({ kind: 'ask', before: {}, ...action }), now);
    return found && [found.words, found.busy];
  };
  const last = (outcome: string, reason?: string) => ({ createdAt: NEW, outcome, ...(reason && { reason }) });
  assert.equal(line(null), undefined);
  assert.deepEqual(line(null, { result: undefined } as never), ['asking…', true]);
  assert.deepEqual(line(null, {}), ['asked · no answer yet', true]);
  assert.deepEqual(line(last('asked')), ['asked · no answer yet', true]);
  assert.deepEqual(line(last('acknowledged')), ['it reads the new commit', true]);
  assert.deepEqual(line(last('failed', 'no credit')), ['could not review · no credit', false]);
  assert.deepEqual(line(last('stale')), ['asked · it never answered', false]);
  assert.deepEqual(line(null, { result: { status: 'failed', message: 'GitHub refused.' } }), [
    'not asked · GitHub refused.',
    false,
  ]);
  assert.equal(line(last('answered'), {}, { onHead: true, mark: 'approved' }), undefined);
});
