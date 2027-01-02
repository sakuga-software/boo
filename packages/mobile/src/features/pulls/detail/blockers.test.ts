import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockersOf, mainAction, targetUrl } from './blockers';
import { report } from '../report-fixture';
import type { ReportJob } from '../jobs/jobs';
import type { AskState } from '../state/actions';

const reviewer = report().reviewers[0]!;
const job = (name: string, state: ReportJob['state'], workflow: string | null = 'CI'): ReportJob => ({
  name,
  workflow,
  state,
  startedAt: '2026-11-10T10:00:00Z',
  completedAt: null,
  url: null,
});
/** A report whose checks are these jobs. */
const withJobs = (jobs: ReportJob[], patch: Parameters<typeof report>[0] = {}) =>
  report({
    state: 'checks failing',
    checks: {
      ...report().checks,
      failing: jobs.filter(({ state }) => state === 'failing').map(({ name }) => name),
      jobs,
    },
    ...patch,
  });
const askable = (patch: object, ask: AskState = { can: true, last: null }) => ({ ...reviewer, ...patch, ask });

test('a pull request ready to merge, merged or closed has nothing that blocks it', () => {
  assert.deepEqual(blockersOf(report(), []), []);
  assert.deepEqual(blockersOf(report({ state: 'merged', stalled: true }), []), []);
});

test('each action that GitHub needs is a blocker, and unresolved threads open the files', () => {
  const blockers = blockersOf(
    report({
      state: 'approved',
      actions: [
        { reason: 'review', note: 'GitHub requires an approving review' },
        { reason: 'threads', note: '2 unresolved threads' },
      ],
    }),
    [],
  );
  assert.deepEqual(
    blockers.map(({ icon, what, why, action }) => [icon, what, why, action?.target]),
    [
      ['flag', 'GitHub requires an approving review', 'GitHub needs the approval of a person', 'pull'],
      ['flag', '2 unresolved threads', 'GitHub needs them resolved before a merge', 'files'],
    ],
  );
});

test('the blockers come in order: checks, reviews, conflicts, agent, policy, threads, stack', () => {
  const parent = report({ number: 3, state: 'reviewing' });
  const blocked = report({
    state: 'checks failing',
    checks: {
      ...report().checks,
      failing: ['e2e (playwright)', 'kento'],
      reviewerErrors: [{ check: 'kento', error: 'rate limit' }],
    },
    reviewers: [{ ...reviewer, login: 'coderabbitai[bot]', mark: 'changes requested' }],
    agent: {
      kind: 'claude',
      session: null,
      sessionState: 'none',
      cloudSession: null,
      subAgent: { id: 'a', description: 'Fix the search filter', state: 'failed', error: 'rate limit' },
    },
    policy: [{ rule: 'minScore', note: 'score 3/5 from sakuga-review, the policy needs 4' }],
    threads: { open: 2, answered: 0 },
    stack: { parent: 'acme/web#3', position: 2, size: 2, restack: null },
  });
  assert.deepEqual(
    blockersOf(blocked, [parent, blocked]).map(({ what, why, action }) => [what, why, action?.label]),
    [
      // These checks are not jobs of GitHub Actions: only their own site can run them again.
      ['e2e (playwright) fails', 'A check of the head commit is red', 'Open'],
      ['kento: the review bot failed', 'rate limit', 'Open'],
      ['coderabbitai requested changes', 'Answer the review, then ask again', 'Open'],
      ['No agent works on it', 'The sub-agent failed: rate limit', undefined],
      ['Score 3/5 from sakuga-review, the policy needs 4', 'A rule of the merge policy', 'Open'],
      ['2 bot threads with no answer', 'Answer them on GitHub', 'Open'],
      ['Stacked on #3', 'Merge it first: it is reviewing', undefined],
    ],
  );
});

test('conflicts after a merged parent say to rebase, and a stall with no failed agent shows', () => {
  const conflicts = report({
    state: 'conflicts',
    stalled: true,
    stack: { parent: null, position: null, size: 1, restack: { oldBase: 'feat/a', at: '' } },
  });
  assert.deepEqual(
    blockersOf(conflicts, []).map(({ what, why }) => [what, why]),
    [
      ['Conflicts with main', 'Its parent on feat/a merged: rebase it'],
      ['Stalled', 'It needs work, and no commit came for a while'],
    ],
  );
});

test('a read that failed, an owner to wait for, and a quota show as blockers', () => {
  const back = new Date(2026, 10, 10, 15, 40).toISOString();
  const waiting = report({
    state: 'quota',
    error: 'GitHub refused the read',
    needsOwner: { owner: 'mheaus', paths: ['a', 'b'], partial: false },
    notes: { merge: null, retries: [], coderabbit: { kind: 'wait', availableAt: back, delayGuessed: false } },
  });
  assert.deepEqual(
    blockersOf(waiting, []).map(({ what, why }) => [what, why]),
    [
      ['The relay could not read it', 'GitHub refused the read'],
      ['Needs mheaus', '2 files need their review'],
      ['A reviewer is out of quota', 'It reviews again at 15:40'],
    ],
  );
});

test('a failed job runs again from the phone, and several jobs are one line', () => {
  const one = withJobs([job('e2e (playwright)', 'failing'), job('lint', 'passed')]);
  const [blocker] = blockersOf(one, []);
  assert.deepEqual(blocker?.action, { label: 'Re-run', icon: 'retry', target: { kind: 'rerun' } });
  assert.equal(mainAction(one, [blocker!]).label, 'Re-run e2e');

  const three = withJobs([job('e2e', 'failing'), job('unit', 'failing'), job('vercel', 'failing', null)]);
  assert.deepEqual(
    blockersOf(three, []).map(({ what, why, action }) => [what, why, action?.label]),
    [
      ['2 jobs fail', 'e2e, unit', 'Re-run'],
      ['vercel fails', 'A check of the head commit is red', 'Open'],
    ],
  );
  assert.equal(mainAction(three, blockersOf(three, [])).label, 'Re-run 2 jobs');
});

test('with an old relay or no permission, the app says it and opens the checks on GitHub', () => {
  const failing = withJobs([job('e2e', 'failing')]);
  for (const [power, words] of [
    ['relay', /too old/],
    ['permission', /permission/],
  ] as const) {
    const blockers = blockersOf(failing, [], { rerun: power, ask: 'yes' });
    assert.match(blockers[0]!.why, words);
    assert.equal(blockers[0]!.action?.target, 'checks');
    assert.deepEqual(mainAction(failing, blockers), {
      label: 'See the checks on GitHub',
      icon: 'external',
      do: 'checks',
    });
  }
});

test('a failed job waits for the end of its workflow before it runs again', () => {
  const busy = withJobs([job('e2e', 'failing'), job('build', 'running')]);
  assert.deepEqual(
    blockersOf(busy, []).map(({ why, action }) => [why, action?.target]),
    [['It can run again after the other jobs end', 'checks']],
  );
  const other = withJobs([job('e2e', 'failing'), job('site', 'running', 'Site')]);
  assert.deepEqual(blockersOf(other, [])[0]?.action?.target, { kind: 'rerun' });
});

test('a request for changes on an older commit still blocks, and a new pass can lift it', () => {
  const old = (ask: AskState, mark = 'stale') =>
    report({
      state: 'changes requested',
      reviewers: [askable({ login: 'bob', mark, onHead: false, verdict: 'changes requested' }, ask)],
    });
  const can = old({ can: true, last: null });
  const blockers = blockersOf(can, []);
  assert.equal(blockers[0]?.why, 'On an older commit: a new review can lift it');
  assert.deepEqual(mainAction(can, blockers), {
    label: 'Ask bob again',
    icon: 'retry',
    do: { kind: 'ask', reviewer: 'bob' },
  });
  const reads = blockersOf(old({ can: false, last: null }, 'reviewing'), []);
  assert.deepEqual([reads[0]?.why, reads[0]?.action], ['It reads the new commit', undefined]);
  assert.equal(blockersOf(can, [], { rerun: 'yes', ask: 'permission' })[0]?.action?.target, 'pull');
});

test('the main button follows the state: merge, ask, read, or GitHub', () => {
  const button = (patch: Parameters<typeof report>[0]) => {
    const item = report(patch);
    return mainAction(item, blockersOf(item, []));
  };
  assert.equal(button({}).do, 'merge');
  assert.equal(button({ state: 'merged' }).do, 'pull');
  assert.equal(button({ state: 'awaiting review', reviewers: [] }).do, 'read');
  assert.equal(button({ state: 'error', error: 'GitHub refused the read' }).do, 'pull');
  assert.equal(
    button({ state: 'reviewed', reviewers: [askable({ mark: 'stale', onHead: false })] }).label,
    'Ask kento-review again',
  );
  assert.equal(
    button({ reviewers: [{ ...reviewer, mark: 'changes requested' }], state: 'changes requested' }).do,
    'pull',
  );
});

test('each target has its place on GitHub, also an action of the relay', () => {
  const url = 'https://github.com/acme/web/pull/12';
  const places = (['checks', 'files', 'pull', { kind: 'rerun' }, { kind: 'ask', reviewer: 'bob' }] as const).map(
    (target) => targetUrl({ url }, target),
  );
  assert.deepEqual(places, [`${url}/checks`, `${url}/files`, url, `${url}/checks`, url]);
});
