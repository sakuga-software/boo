import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  diffReports,
  holdErrors,
  parseWatchState,
  writeWatchState,
  STATE_VERSION,
  newComments,
  personComments,
  requestChanges,
  requestStates,
  watchEvents,
  type WatchEvent,
  type WatchSources,
  type WatchState,
} from './events.js';
import type { PullRequest, PullRequestSnapshot } from './github.js';
import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { summarizeFindings } from '@sakuga-software/boo-core/findings';
import { DEFAULT_SETTINGS } from './settings.js';

const AT = '2026-10-24T12:00:00.000Z';

const report = (number: number, patch: Partial<PullRequestReport> = {}): PullRequestReport => ({
  repo: 'acme/web',
  number,
  title: `feat: change ${number}`,
  url: `https://github.com/acme/web/pull/${number}`,
  headSha: 'abc',
  base: 'main',
  isDraft: false,
  state: 'awaiting review',
  stalled: false,
  idleMinutes: null,
  mergedBy: null,
  mergedAt: null,
  error: null,
  checks: { passed: 2, failing: [], running: 0, skipped: 0, quota: 0, reviewerErrors: [], jobs: [] },
  reviewers: [],
  stack: { parent: null, position: 1, size: 1, restack: null },
  agent: { kind: null, session: null, subAgent: null, sessionState: 'none', cloudSession: null },
  notes: { merge: null, retries: [], coderabbit: null },
  policy: [],
  stale: null,
  findings: summarizeFindings([]),
  threads: null,
  actions: [],
  needsOwner: null,
  readyForOwner: false,
  draftState: null,
  changes: null,
  attention: [],
  ...patch,
});
const byKey = (...reports: PullRequestReport[]) => new Map(reports.map((item) => [`acme/web#${item.number}`, item]));
const review = (patch: Partial<PullRequestReport['reviewers'][number]> = {}) => ({
  login: 'sakuga-review[bot]',
  mark: 'approved',
  onHead: true,
  verdict: 'approved',
  score: { score: 4, total: 5 },
  at: '2026-10-24T11:58:00.000Z',
  ...patch,
});

test('the first read gives one snapshot line for each pull request, with the keys of --json', () => {
  const [event] = diffReports(undefined, [report(1)], AT);
  assert.deepEqual(event, { at: AT, pr: 'acme/web#1', event: 'snapshot', ...report(1) });
});

test('a read with no change gives no event', () => {
  assert.deepEqual(diffReports(byKey(report(1)), [report(1)], AT), []);
});

test('a new state gives the failing checks, and each check that turns red or leaves red gives an event', () => {
  const before = report(1, { state: 'approved', checks: { ...report(1).checks, failing: ['lint'] } });
  const after = report(1, { state: 'checks failing', checks: { ...report(1).checks, failing: ['Migrations'] } });
  assert.deepEqual(diffReports(byKey(before), [after], AT), [
    { at: AT, pr: 'acme/web#1', event: 'state', from: 'approved', to: 'checks failing', failing: ['Migrations'] },
    { at: AT, pr: 'acme/web#1', event: 'check', check: 'Migrations', to: 'failing' },
    { at: AT, pr: 'acme/web#1', event: 'check', check: 'lint', to: 'not failing' },
  ]);
});

test('a red check of a review bot gives a check event with reviewerError and the first error line', () => {
  const crashed = {
    ...report(1).checks,
    failing: ['Sakuga Review'],
    reviewerErrors: [{ check: 'Sakuga Review', error: 'fatal: Invalid revision range a..b' }],
  };
  const after = report(1, { state: 'reviewer error', checks: crashed });
  assert.deepEqual(diffReports(byKey(report(1)), [after], AT), [
    {
      at: AT,
      pr: 'acme/web#1',
      event: 'state',
      from: 'awaiting review',
      to: 'reviewer error',
      failing: ['Sakuga Review'],
    },
    {
      at: AT,
      pr: 'acme/web#1',
      event: 'check',
      check: 'Sakuga Review',
      to: 'failing',
      reviewerError: true,
      error: 'fatal: Invalid revision range a..b',
    },
  ]);
});

test('a change of the findings gives one findings event with the new counts', () => {
  const findings = {
    count: 1,
    answered: 0,
    levels: { P2: { count: 1, answered: 0 } },
    places: {
      thread: { count: 0, answered: 0 },
      review: { count: 0, answered: 0 },
      description: { count: 1, answered: 0 },
    },
    unanswered: [{ level: 'P2', place: 'description' as const, title: 'A', id: null }],
    threadsRead: true,
  };
  assert.deepEqual(
    diffReports(byKey(report(1, { findings: summarizeFindings([], true) })), [report(1, { findings })], AT),
    [{ at: AT, pr: 'acme/web#1', event: 'findings', ...findings }],
  );
  assert.deepEqual(diffReports(byKey(report(1, { findings })), [report(1, { findings })], AT), []);
  const two = {
    ...findings,
    unanswered: [
      { level: 'P2', place: 'description' as const, title: 'A', id: null },
      { level: 'P2', place: 'thread' as const, title: 'B', id: null },
    ],
  };
  const reordered = { ...two, unanswered: [...two.unanswered].reverse() };
  assert.deepEqual(diffReports(byKey(report(1, { findings: two })), [report(1, { findings: reordered })], AT), []);
  const unread = { ...findings, count: 0, threadsRead: false };
  assert.deepEqual(diffReports(byKey(report(1, { findings })), [report(1, { findings: unread })], AT), []);
  assert.deepEqual(diffReports(byKey(report(1, { findings: unread })), [report(1, { findings })], AT), [
    { at: AT, pr: 'acme/web#1', event: 'findings', ...findings },
  ]);
  const replaced = { ...findings, unanswered: [{ level: 'P2', place: 'description' as const, title: 'B', id: null }] };
  assert.deepEqual(diffReports(byKey(report(1, { findings })), [report(1, { findings: replaced })], AT), [
    { at: AT, pr: 'acme/web#1', event: 'findings', ...replaced },
  ]);
});

test('a new head commit and a new verdict give one event each', () => {
  const before = report(1, {
    reviewers: [review({ mark: 'stale', onHead: false, verdict: 'commented', score: null })],
  });
  const after = report(1, { headSha: 'def', reviewers: [review()] });
  assert.deepEqual(diffReports(byKey(before), [after], AT), [
    { at: AT, pr: 'acme/web#1', event: 'head', from: 'abc', to: 'def' },
    {
      at: AT,
      pr: 'acme/web#1',
      event: 'review',
      reviewer: 'sakuga-review[bot]',
      mark: 'approved',
      onHead: true,
      verdict: 'approved',
      score: { score: 4, total: 5 },
      reviewedAt: '2026-10-24T11:58:00.000Z',
    },
  ]);
});

test('a pull request that GitHub moved after its parent merged gives one restack event', () => {
  const restack = { oldBase: 'feat-a', at: '2026-10-24T11:59:00Z' };
  const stacked = report(2, { base: 'feat-a', stack: { parent: 'acme/web#1', position: 2, size: 2, restack: null } });
  const moved = report(2, { stack: { parent: null, position: 1, size: 1, restack } });
  assert.deepEqual(
    diffReports(byKey(stacked), [moved], AT).map(({ at: _at, ...rest }) => rest),
    [{ pr: 'acme/web#2', event: 'restack', oldBase: 'feat-a', base: 'main', parent: 'acme/web#1' }],
  );
  assert.deepEqual(diffReports(byKey(moved), [moved], AT), []);
});

test('a pull request enters the list, and others leave it merged or unlisted', () => {
  const events = diffReports(byKey(report(1), report(2)), [report(1, { state: 'merged' }), report(3)], AT);
  assert.deepEqual(
    events.map(({ pr, event, ...rest }) => [pr, event, 'reason' in rest ? rest.reason : undefined]),
    [
      ['acme/web#1', 'left', 'merged'],
      ['acme/web#3', 'entered', undefined],
      ['acme/web#2', 'left', 'unlisted'],
    ],
  );
});

test('only a merged pull request says who merged it', () => {
  const events = diffReports(
    byKey(report(1), report(2)),
    [report(1, { state: 'merged', mergedBy: null }), report(2, { state: 'closed' })],
    AT,
  );
  assert.deepEqual(
    events.map(({ at: _at, ...rest }) => rest),
    [
      { pr: 'acme/web#1', event: 'left', reason: 'merged', mergedBy: null, mergedAt: null },
      { pr: 'acme/web#2', event: 'left', reason: 'closed' },
    ],
  );
});

test('the first read gives a snapshot line also for a pull request that merged since the list', () => {
  assert.deepEqual(
    diffReports(undefined, [report(1, { state: 'merged' })], AT).map(({ event }) => event),
    ['snapshot'],
  );
});

test('the read after an error gives the changes since the last data that worked', () => {
  const kept = report(1, {
    state: 'error',
    error: 'HTTP 502',
    reviewers: [review({ verdict: 'commented', mark: 'commented' })],
  });
  const events = diffReports(byKey(kept), [report(1, { reviewers: [review()] })], AT);
  assert.deepEqual(
    events.map(({ event }) => event),
    ['state', 'review'],
  );
});

test('a read that failed gives only the change of state, not changes of data', () => {
  const failed = report(1, { state: 'error', error: 'HTTP 502', headSha: null, reviewers: [] });
  assert.deepEqual(diffReports(byKey(report(1, { reviewers: [review()] })), [failed], AT), [
    { at: AT, pr: 'acme/web#1', event: 'state', from: 'awaiting review', to: 'error', failing: [], error: 'HTTP 502' },
  ]);
});

const pr = (number: number): PullRequest => ({
  repo: 'acme/web',
  number,
  title: `feat: change ${number}`,
  url: `https://github.com/acme/web/pull/${number}`,
});
const snapshot = (patch: Partial<PullRequestSnapshot> = {}): PullRequestSnapshot => ({
  status: 'open',
  head: 'abc',
  branch: 'feat',
  fork: false,
  base: 'main',
  defaultBranch: 'main',
  author: 'mathieu',
  mergeState: 'clean',
  reviews: [],
  comments: [],
  checks: [],
  requested: [],
  ...patch,
});

test('the watch reads a pull request that left the search once more, to give the reason', async () => {
  const lists = [[pr(1), pr(2)], [pr(1)]];
  const fetched: number[] = [];
  const abort = new AbortController();
  const sources: WatchSources = {
    listPullRequests: async () => lists.shift() ?? [pr(1)],
    fetchPullRequest: async (target) => {
      fetched.push(target.number);
      return snapshot({
        branch: `b${target.number}`,
        ...(target.number === 2 &&
          lists.length === 0 && { status: 'merged', mergedBy: 'octocat', mergedAt: '2026-10-24T11:59:00Z' }),
      });
    },
    readOwners: async () => new Map(),
  };
  const events: WatchEvent[] = [];
  await watchEvents(
    sources,
    DEFAULT_SETTINGS,
    { intervalMs: 0, signal: abort.signal },
    async (event) => {
      events.push(event);
      if (event.event === 'left') abort.abort();
    },
    (error) => assert.fail(String(error)),
  );
  assert.deepEqual(
    events.map(({ pr: key, event }) => [key, event]),
    [
      ['acme/web#1', 'snapshot'],
      ['acme/web#2', 'snapshot'],
      ['acme/web#2', 'left'],
    ],
  );
  const { at: _at, ...left } = events.at(-1)!;
  assert.deepEqual(left, {
    pr: 'acme/web#2',
    event: 'left',
    reason: 'merged',
    mergedBy: 'octocat',
    mergedAt: '2026-10-24T11:59:00Z',
  });
  assert.deepEqual(fetched, [1, 2, 1, 2]);
});

test('the watch keeps the last data through two failed reads, and the error event gives the message', async () => {
  const reads = ['open', 'fail', 'fail', 'approved'];
  const abort = new AbortController();
  const approval = { user: { login: 'alice' }, commit_id: 'abc', submitted_at: AT, state: 'APPROVED' };
  const sources: WatchSources = {
    listPullRequests: async () => [pr(1)],
    fetchPullRequest: async () => {
      const read = reads.shift();
      if (read === 'fail') throw new Error('HTTP 502');
      return snapshot(read === 'approved' ? { reviews: [approval] } : {});
    },
    readOwners: async () => new Map(),
  };
  const events: WatchEvent[] = [];
  await watchEvents(
    sources,
    DEFAULT_SETTINGS,
    { intervalMs: 0, signal: abort.signal },
    async (event) => {
      events.push(event);
      if (event.event === 'review') abort.abort();
    },
    (error) => assert.fail(String(error)),
  );
  assert.deepEqual(
    events.map((event) => (event.event === 'state' ? `state ${event.from} → ${event.to}` : event.event)),
    ['snapshot', 'state awaiting review → error', 'state error → ready to merge', 'review'],
  );
  assert.equal(events[1]?.event === 'state' && events[1].error, 'HTTP 502');
});

test('one failed read between two good reads gives no event', () => {
  const failures = new Map<string, number>();
  const good = byKey(report(1));
  const failed = report(1, { state: 'error', error: 'HTTP 502' });
  assert.deepEqual(holdErrors(good, [failed], failures), [report(1)]);
  assert.deepEqual(holdErrors(good, [report(1)], failures), [report(1)]);
  assert.deepEqual(holdErrors(good, [failed], failures), [report(1)]);
  assert.deepEqual(holdErrors(good, [failed], failures), [failed]);
  assert.deepEqual(holdErrors(undefined, [failed], new Map()), [failed]);
});

test('an abort during a read stops the watch at once, not after the interval', async () => {
  const abort = new AbortController();
  const sources: WatchSources = {
    listPullRequests: async () => {
      abort.abort();
      return [];
    },
    fetchPullRequest: async () => snapshot(),
    readOwners: async () => new Map(),
  };
  const started = Date.now();
  await watchEvents(
    sources,
    DEFAULT_SETTINGS,
    { intervalMs: 60_000, signal: abort.signal },
    async () => {},
    () => {},
  );
  assert.ok(Date.now() - started < 1_000);
});

test('an abort during the read of the pull requests writes no event of that read', async () => {
  const abort = new AbortController();
  const sources: WatchSources = {
    listPullRequests: async () => [pr(1), pr(2)],
    fetchPullRequest: async () => {
      abort.abort();
      return snapshot();
    },
    readOwners: async () => new Map(),
  };
  const events: WatchEvent[] = [];
  await watchEvents(
    sources,
    DEFAULT_SETTINGS,
    { intervalMs: 60_000, signal: abort.signal },
    async (event) => void events.push(event),
    () => {},
  );
  assert.deepEqual(events, []);
});

test('a pull request that left the search and that GitHub did not give is read again, not called unlisted', async () => {
  const lists = [[pr(1)], [], [], []];
  const statuses: (PullRequestSnapshot['status'] | 'fail')[] = ['open', 'fail', 'merged'];
  const abort = new AbortController();
  const sources: WatchSources = {
    listPullRequests: async () => lists.shift() ?? [],
    fetchPullRequest: async () => {
      const status = statuses.shift();
      if (status === 'fail') throw new Error('HTTP 502');
      return snapshot({ status: status ?? 'merged' });
    },
    readOwners: async () => new Map(),
  };
  const events: WatchEvent[] = [];
  await watchEvents(
    sources,
    DEFAULT_SETTINGS,
    { intervalMs: 0, signal: abort.signal },
    async (event) => {
      events.push(event);
      if (event.event === 'left') abort.abort();
    },
    (error) => assert.fail(String(error)),
  );
  assert.deepEqual(
    events.map((event) => (event.event === 'left' ? `left ${event.reason}` : event.event)),
    ['snapshot', 'left merged'],
  );
});

test('the comments of people give one event each, and a bot, the author and an ignored login give none', () => {
  const said = (login: string, body: string, minutes: number, id = minutes) => ({
    id,
    user: { login },
    body,
    created_at: `2026-10-24T11:${String(minutes).padStart(2, '0')}:00Z`,
    updated_at: `2026-10-24T11:${String(minutes).padStart(2, '0')}:00Z`,
  });
  const read = snapshot({
    author: 'me',
    comments: [said('octocat', 'Why this?', 10), said('me', 'Done.', 11), said('sakuga-agent[bot]', 'Fixed.', 12)],
    reviews: [
      {
        user: { login: 'alice' },
        commit_id: 'abc',
        submitted_at: '2026-10-24T11:20:00Z',
        state: 'COMMENTED',
        body: '',
        lineComments: [{ id: 7, body: 'x'.repeat(300), created_at: '2026-10-24T11:20:00Z' }],
      },
      { user: { login: 'bob' }, commit_id: 'abc', submitted_at: '2026-10-24T11:30:00Z', body: 'Looks fine.' },
    ],
  });
  const comments = personComments(read, { ignoreLogins: ['BOB'] });
  assert.deepEqual(
    comments.map(({ id, author, thread }) => [id, author, thread]),
    [
      ['comment:10', 'octocat', false],
      ['line:7', 'alice', true],
    ],
  );
  const seen = new Set(['comment:10']);
  const events = newComments('acme/web#1', comments, seen, AT);
  assert.deepEqual(
    events.map(({ at: _at, ...rest }) => rest),
    [
      {
        pr: 'acme/web#1',
        event: 'comment',
        author: 'alice',
        createdAt: '2026-10-24T11:20:00Z',
        body: `${'x'.repeat(199)}…`,
        thread: true,
      },
    ],
  );
  assert.deepEqual(newComments('acme/web#1', comments, seen, AT), []);
  const reply = snapshot({ comments: [said('octocat', 'Applied.\n<!-- claude-reply -->', 40)] });
  assert.equal(personComments(reply).length, 1);
  assert.deepEqual(personComments(reply, { ignoreMarkers: ['<!-- claude-reply -->'] }), []);
});

test('the watch gives no comment event at the first read of a pull request, then one for each new comment', async () => {
  const comment = (id: number) => ({
    id,
    user: { login: 'octocat' },
    body: `c${id}`,
    created_at: AT,
    updated_at: AT,
  });
  const reads = [[comment(1)], [comment(1), comment(2)]];
  const abort = new AbortController();
  const sources: WatchSources = {
    listPullRequests: async () => [pr(1)],
    fetchPullRequest: async () => snapshot({ author: 'me', comments: reads.shift() ?? [comment(1), comment(2)] }),
    readOwners: async () => new Map(),
  };
  const events: WatchEvent[] = [];
  await watchEvents(
    sources,
    DEFAULT_SETTINGS,
    { intervalMs: 0, signal: abort.signal },
    async (event) => {
      events.push(event);
      if (event.event === 'comment') abort.abort();
    },
    (error) => assert.fail(String(error)),
  );
  assert.deepEqual(
    events.map((event) => (event.event === 'comment' ? `comment ${event.body}` : event.event)),
    ['snapshot', 'comment c2'],
  );
});

const KENTO_FAILURE = [
  '**Kentō · review en échec** au commit `abd322508`',
  '',
  'La review `balanced` de ce commit a échoué : Kentō ne la relancera pas seul.',
  '',
  'Raison : `no model gave a usable answer: ProviderError: Anthropic answered 400: {"type":"error","error":{"type":"invalid_request_error","message":"You have reached your specified API usage limits."}}`',
].join('\n');

test('a review asked by comment is asked, acknowledged, failed, answered or stale', () => {
  const at = (minute: number) => `2026-11-08T17:${String(minute).padStart(2, '0')}:00Z`;
  const ask = (reactions: string[] = [], body = '@kento-review balanced', by = 'kento-review[bot]') => ({
    id: 1,
    user: { login: 'Mheaus' },
    body,
    created_at: at(22),
    updated_at: at(22),
    reactions: reactions.map((content) => ({ content, logins: [by] })),
  });
  const settings = {
    ...DEFAULT_SETTINGS,
    mergePolicy: {
      minScore: {
        reviewer: ['kento-review', 'sakuga-review'],
        score: 4,
        onHead: true,
        deepest: { pattern: 'Niveau `(\\w+)`', levels: ['lite', 'balanced', 'heavy'] },
      },
    },
  };
  const kentoReview = {
    user: { login: 'kento-review[bot]' },
    commit_id: 'abc',
    submitted_at: at(30),
    state: 'APPROVED',
    body: 'Score de confiance : 4/5',
  };
  const failure = {
    id: 2,
    user: { login: 'kento-review[bot]' },
    body: KENTO_FAILURE,
    created_at: at(23),
    updated_at: at(23),
  };
  const outcome = (patch: Partial<PullRequestSnapshot>, minute = 25) =>
    requestStates({ reviews: [], comments: [ask()], ...patch }, settings, new Date(at(minute))).map(
      (state) => state.outcome,
    );
  assert.deepEqual(outcome({}), ['asked']);
  assert.deepEqual(outcome({}, 38), ['stale']);
  assert.deepEqual(outcome({ comments: [ask(['EYES'])] }, 38), ['acknowledged']);
  assert.deepEqual(outcome({ comments: [ask(['EYES', 'CONFUSED'])] }), ['failed']);
  assert.deepEqual(outcome({ reviews: [kentoReview], comments: [ask(['EYES'])] }, 40), ['answered']);
  assert.deepEqual(outcome({ reviews: [{ ...kentoReview, submitted_at: at(22) }], comments: [ask()] }), ['answered']);
  assert.deepEqual(outcome({ comments: [ask(['THUMBS_UP'])] }, 38), ['stale']);
  assert.deepEqual(outcome({ comments: [ask(['EYES', 'CONFUSED'], '@kento-review balanced', 'octocat')] }, 38), [
    'stale',
  ]);
  const crowd = { ...ask(), reactions: [{ content: 'EYES', logins: ['octocat'], more: true as const }] };
  assert.deepEqual(outcome({ comments: [crowd] }, 38), ['acknowledged']);
  const liteFailure = { ...failure, body: KENTO_FAILURE.replace('La review `balanced`', 'La review `lite`') };
  assert.deepEqual(outcome({ comments: [ask(['EYES']), liteFailure] }), ['acknowledged']);
  const retry = { ...ask(), id: 4, created_at: at(26), updated_at: at(26) };
  assert.deepEqual(outcome({ reviews: [kentoReview], comments: [ask(), retry] }, 40), ['stale', 'answered']);
  const [failed] = requestStates({ reviews: [], comments: [ask(['EYES']), failure] }, settings, new Date(at(25)));
  assert.deepEqual(failed, {
    id: 'comment:1:kento-review',
    commentId: 'comment:1',
    bot: 'kento-review',
    author: 'Mheaus',
    createdAt: at(22),
    body: '@kento-review balanced',
    outcome: 'failed',
    reason:
      'Raison : no model gave a usable answer: ProviderError: Anthropic answered 400: {"type":"error","error":{"type":"invalid_request_error","message":"You have reached your specified API usage limits."}}',
  });
  assert.deepEqual(outcome({ comments: [ask([], 'Thanks @kento-review for the review.')] }), []);
  const walkthrough = { ...failure, body: '## Walkthrough\nThe error path failed before; this change fixes it.' };
  assert.deepEqual(outcome({ comments: [ask(['EYES']), walkthrough] }), ['acknowledged']);
  const second = { ...ask(['EYES']), id: 3, created_at: at(23), updated_at: at(23) };
  const late = { ...failure, created_at: at(24), updated_at: at(24) };
  assert.deepEqual(outcome({ comments: [ask(['EYES']), second, late] }), ['acknowledged', 'failed']);
});

test('a review request gives review-request events when its outcome changes, and no comment event', () => {
  const ask = {
    id: 5,
    user: { login: 'octocat' },
    body: '@coderabbitai review',
    created_at: '2026-10-24T11:00:00Z',
    updated_at: '2026-10-24T11:00:00Z',
  };
  const remark = { ...ask, id: 6, body: 'Why this?' };
  const bot = {
    id: 7,
    user: { login: 'coderabbitai[bot]' },
    body: 'Walkthrough',
    created_at: '2026-10-24T10:00:00Z',
    updated_at: '2026-10-24T10:00:00Z',
  };
  const read = snapshot({ author: 'me', comments: [bot, ask, remark] });
  const states = requestStates(read, DEFAULT_SETTINGS, new Date('2026-10-24T11:05:00Z'));
  assert.deepEqual(
    personComments(read, {}, new Set(states.map(({ commentId }) => commentId))).map(({ body }) => body),
    ['Why this?'],
  );
  const known = new Map();
  const first = requestChanges('acme/web#1', states, known, AT);
  assert.deepEqual(
    first.map((event) => event.event === 'review-request' && [event.bot, event.outcome]),
    [['coderabbitai[bot]', 'asked']],
  );
  assert.deepEqual(requestChanges('acme/web#1', states, known, AT), []);
  const later = requestStates(read, DEFAULT_SETTINGS, new Date('2026-10-24T11:20:00Z'));
  assert.deepEqual(
    requestChanges('acme/web#1', later, known, AT).map((event) => event.event === 'review-request' && event.outcome),
    ['stale'],
  );
});

test('a draft whose old requests are known gives no review-request event when it becomes open', async () => {
  const ask = (id: number) => ({
    id,
    user: { login: 'octocat' },
    body: '@coderabbitai review',
    created_at: '2026-10-24T10:00:00Z',
    updated_at: '2026-10-24T10:00:00Z',
  });
  const bot = {
    id: 9,
    user: { login: 'coderabbitai[bot]' },
    body: 'Walkthrough',
    created_at: '2026-10-24T09:00:00Z',
    updated_at: '2026-10-24T09:00:00Z',
  };
  const reads: Partial<PullRequestSnapshot>[] = [
    { status: 'draft', comments: [bot, ask(1)] },
    { comments: [bot, ask(1)] },
    { comments: [bot, ask(1), { ...ask(2), created_at: '2026-10-24T11:59:00Z' }] },
  ];
  const abort = new AbortController();
  const sources: WatchSources = {
    listPullRequests: async () => [pr(1)],
    fetchPullRequest: async () => {
      const read = reads.shift();
      if (reads.length === 0) setTimeout(() => abort.abort(), 50);
      return snapshot({ author: 'me', ...(read ?? reads.at(-1)) });
    },
    readOwners: async () => new Map(),
  };
  const events: WatchEvent[] = [];
  await watchEvents(
    sources,
    DEFAULT_SETTINGS,
    { intervalMs: 0, signal: abort.signal },
    async (event) => {
      events.push(event);
    },
    (error) => assert.fail(String(error)),
  );
  assert.deepEqual(
    events
      .filter((event) => event.event === 'review-request')
      .map((event) => event.event === 'review-request' && event.createdAt),
    ['2026-10-24T11:59:00Z'],
  );
});

/** Runs the watch for the given reads of the list, and returns its events and the last saved state. */
type Read = { listed: number[]; snapshots: Record<number, Partial<PullRequestSnapshot>> };
async function runWatch(reads: (Read | (() => never))[], options: { initial?: WatchState; snapshots?: boolean } = {}) {
  const abort = new AbortController();
  let read = -1;
  let state: WatchState | undefined;
  const events: WatchEvent[] = [];
  const current = () => reads[Math.min(read, reads.length - 1)]!;
  const sources: WatchSources = {
    listPullRequests: async () => {
      read++;
      const step = current();
      if (typeof step === 'function') step();
      return (step as Read).listed.map(pr);
    },
    fetchPullRequest: async (pull) => snapshot({ author: 'me', ...(current() as Read).snapshots[pull.number] }),
    readOwners: async () => new Map(),
  };
  await watchEvents(
    sources,
    DEFAULT_SETTINGS,
    {
      intervalMs: 0,
      signal: abort.signal,
      ...options,
      onState: async (saved) => {
        state = JSON.parse(JSON.stringify(saved)) as WatchState;
        if (read >= reads.length - 1) abort.abort();
      },
    },
    async (event) => void events.push(event),
    () => {},
  );
  return { events, state: state! };
}

const said = (id: number, body: string) => ({
  id,
  user: { login: 'octocat' },
  body,
  created_at: `2026-10-24T11:0${id}:00Z`,
  updated_at: `2026-10-24T11:0${id}:00Z`,
});

test('a watch that starts from a saved state gives only the changes since that state', async () => {
  const before = { listed: [1, 2], snapshots: { 1: { comments: [said(1, 'Why?')] }, 2: {} } };
  const { events: firstRun, state } = await runWatch([before]);
  assert.deepEqual(
    firstRun.map((event) => event.event),
    ['snapshot', 'snapshot'],
  );
  // The same pull requests, with no change: a restart gives no event.
  const again = await runWatch([before], { initial: state });
  assert.deepEqual(again.events, []);
  // While no watch ran: a new head on #1, a new comment, and #2 merged.
  const after = {
    listed: [1],
    snapshots: {
      1: { head: 'def', comments: [said(1, 'Why?'), said(2, 'And this?')] },
      2: { status: 'merged' as const, mergedBy: 'mathieu', mergedAt: '2026-10-24T11:30:00Z' },
    },
  };
  const restart = await runWatch([after], { initial: state });
  assert.deepEqual(
    restart.events.map((event) => `${event.pr} ${event.event}`),
    ['acme/web#1 head', 'acme/web#2 left', 'acme/web#1 comment'],
  );
  const snapshots = await runWatch([before], { initial: state, snapshots: true });
  assert.deepEqual(
    snapshots.events.map((event) => `${event.pr} ${event.event}`),
    ['acme/web#1 snapshot', 'acme/web#2 snapshot'],
  );
});

test('a list error between two reads gives no old event again', async () => {
  const read = { listed: [1], snapshots: { 1: { comments: [said(1, 'Why?')] } } };
  const { events } = await runWatch([
    read,
    () => {
      throw new Error('HTTP 502');
    },
    read,
  ]);
  assert.deepEqual(
    events.map((event) => event.event),
    ['snapshot'],
  );
});

test('a saved state of another version, or a broken file, is not read', () => {
  assert.equal(parseWatchState(undefined), undefined);
  assert.equal(parseWatchState('{'), undefined);
  assert.equal(parseWatchState(JSON.stringify({ version: 99, reports: [] })), undefined);
  const kept = report(1);
  const mixed = { version: STATE_VERSION, reports: [null, 3, { repo: 'acme/web' }, kept], comments: [] };
  assert.deepEqual(parseWatchState(JSON.stringify(mixed))?.reports, [kept]);
  assert.deepEqual(parseWatchState(JSON.stringify(mixed))?.comments, {});
  assert.deepEqual(parseWatchState(JSON.stringify({ version: STATE_VERSION, reports: [] })), {
    version: STATE_VERSION,
    reports: [],
    comments: {},
    requests: {},
  });
});

test('one comment that asks two bots gives one review-request event for each bot', () => {
  const at = '2026-10-24T11:00:00Z';
  const both = {
    id: 5,
    user: { login: 'octocat' },
    body: '@coderabbitai review\n@greptile-apps review',
    created_at: at,
    updated_at: at,
  };
  const seen = (login: string) => ({
    id: login.length,
    user: { login },
    body: 'Hello',
    created_at: '2026-10-24T10:00:00Z',
    updated_at: '2026-10-24T10:00:00Z',
  });
  const read = snapshot({ author: 'me', comments: [seen('coderabbitai[bot]'), seen('greptile-apps[bot]'), both] });
  const states = requestStates(read, DEFAULT_SETTINGS, new Date('2026-10-24T11:05:00Z'));
  const events = requestChanges('acme/web#1', states, new Map(), AT);
  assert.deepEqual(events.map((event) => event.event === 'review-request' && event.bot).sort(), [
    'coderabbitai[bot]',
    'greptile-apps[bot]',
  ]);
  assert.deepEqual(personComments(read, {}, new Set(states.map(({ commentId }) => commentId))), []);
});

test('a state that cannot be written is told apart from a read error, and the watch goes on', async () => {
  const abort = new AbortController();
  const listErrors: unknown[] = [];
  const stateErrors: unknown[] = [];
  const events: WatchEvent[] = [];
  let reads = 0;
  await watchEvents(
    {
      listPullRequests: async () => [pr(1)],
      fetchPullRequest: async () => snapshot(),
      readOwners: async () => new Map(),
    },
    DEFAULT_SETTINGS,
    {
      intervalMs: 0,
      signal: abort.signal,
      onState: async () => {
        if (++reads === 2) abort.abort();
        throw new Error('ENOSPC: no space left on device');
      },
      onStateError: (error) => stateErrors.push(error),
    },
    async (event) => void events.push(event),
    (error) => listErrors.push(error),
  );
  assert.equal(listErrors.length, 0);
  assert.equal(stateErrors.length, 2);
  assert.deepEqual(
    events.map((event) => event.event),
    ['snapshot'],
  );
});

test('a change of the policy notes gives one policy event with the notes added and removed', () => {
  const miss = (note: string) => ({ rule: 'resolvedBotThreads' as const, note });
  const before = report(1, { policy: [miss('2 open bot threads'), { rule: 'requireProof', note: 'no proof' }] });
  const after = report(1, { policy: [miss('1 open bot thread'), { rule: 'requireProof', note: 'no proof' }] });
  assert.deepEqual(diffReports(byKey(before), [after], AT), [
    {
      at: AT,
      pr: 'acme/web#1',
      event: 'policy',
      policy: after.policy,
      added: ['1 open bot thread'],
      removed: ['2 open bot threads'],
    },
  ]);
  const reordered = report(1, { policy: [...after.policy].reverse() });
  assert.deepEqual(diffReports(byKey(after), [reordered], AT), []);
  assert.deepEqual(
    diffReports(byKey(after), [report(1)], AT).map((event) => event.event),
    ['policy'],
  );
});

test('an action that GitHub starts or stops to need gives one actions event', () => {
  const review = { reason: 'review' as const, note: 'GitHub requires an approving review' };
  const threads = { reason: 'threads' as const, note: '2 unresolved threads' };
  const before = report(1, { actions: [review] });
  const after = report(1, { actions: [review, threads] });
  assert.deepEqual(diffReports(byKey(before), [after], AT), [
    {
      at: AT,
      pr: 'acme/web#1',
      event: 'actions',
      actions: after.actions,
      added: ['2 unresolved threads'],
      removed: [],
    },
  ]);
  assert.deepEqual(diffReports(byKey(after), [report(1, { actions: [threads, review] })], AT), []);
  // A state file of an older boo has no actions: a report with none gives no event.
  const old = { ...report(1) } as Partial<ReturnType<typeof report>>;
  delete old.actions;
  assert.deepEqual(diffReports(byKey(old as ReturnType<typeof report>), [report(1)], AT), []);
});

test('the saved state forgets the comments and the requests of a pull request that left', async () => {
  const kept = {
    listed: [1, 2],
    snapshots: { 1: { comments: [said(1, 'Why?')] }, 2: { comments: [said(2, 'And?')] } },
  };
  const { state } = await runWatch([kept]);
  assert.deepEqual(Object.keys(state.comments).sort(), ['acme/web#1', 'acme/web#2']);
  const merged = { listed: [1], snapshots: { 1: kept.snapshots[1], 2: { status: 'merged' as const } } };
  const { state: after } = await runWatch([merged], { initial: state });
  assert.deepEqual(Object.keys(after.comments), ['acme/web#1']);
  assert.deepEqual(Object.keys(after.requests), ['acme/web#1']);
});

test('a state write that cannot rename its file leaves no temporary file', async () => {
  const { mkdtemp, mkdir, readdir, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'boo-state-'));
  const state = { version: STATE_VERSION, reports: [], comments: {}, requests: {} };
  await writeWatchState(join(dir, 'state.json'), state);
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')), state);
  await mkdir(join(dir, 'folder', 'inside'), { recursive: true });
  await assert.rejects(writeWatchState(join(dir, 'folder'), state));
  assert.deepEqual((await readdir(dir)).sort(), ['folder', 'state.json']);
});

test('a pull request that starts to wait only for its owner gives one ready-for-owner event', () => {
  const needsOwner = { owner: 'mathieu', paths: ['apps/app/drizzle/0042.sql'], partial: false };
  const waiting = report(1, { needsOwner, readyForOwner: false, state: 'approved' });
  const ready = report(1, { needsOwner, readyForOwner: true, state: 'approved' });
  assert.deepEqual(diffReports(byKey(waiting), [ready], AT), [
    { at: AT, pr: 'acme/web#1', event: 'ready-for-owner', ...needsOwner },
  ]);
  assert.deepEqual(diffReports(byKey(ready), [ready], AT), []);
});

test('a merge of a pull request with owner paths says if the owner merged it, and a merge by another gives owner-bypass', () => {
  const needsOwner = { owner: 'Mheaus', paths: ['packages/x/package.json'], partial: false };
  const open = report(1, { needsOwner, state: 'approved' });
  const merged = (by: string) =>
    report(1, { needsOwner, state: 'merged', mergedBy: by, mergedAt: '2026-10-29T10:00:00Z' });
  assert.deepEqual(diffReports(byKey(open), [merged('sakuga-agent[bot]')], AT), [
    {
      at: AT,
      pr: 'acme/web#1',
      event: 'left',
      reason: 'merged',
      mergedBy: 'sakuga-agent[bot]',
      mergedAt: '2026-10-29T10:00:00Z',
      ownerPaths: ['packages/x/package.json'],
      byOwner: false,
    },
    {
      at: AT,
      pr: 'acme/web#1',
      event: 'owner-bypass',
      owner: 'Mheaus',
      mergedBy: 'sakuga-agent[bot]',
      paths: ['packages/x/package.json'],
      partial: false,
      mergedAt: '2026-10-29T10:00:00Z',
    },
  ]);
  assert.deepEqual(
    diffReports(byKey(open), [merged('mheaus')], AT).map((event) => event.event === 'left' && event.byOwner),
    [true],
  );
  const ghost = report(1, { needsOwner, state: 'merged', mergedBy: null, mergedAt: '2026-10-29T10:00:00Z' });
  assert.deepEqual(
    diffReports(byKey(open), [ghost], AT).map((event) => event.event),
    ['left', 'owner-bypass'],
  );
  const plain = report(1, { state: 'merged', mergedBy: 'octocat', mergedAt: '2026-10-29T10:00:00Z' });
  assert.deepEqual(diffReports(byKey(report(1)), [plain], AT), [
    {
      at: AT,
      pr: 'acme/web#1',
      event: 'left',
      reason: 'merged',
      mergedBy: 'octocat',
      mergedAt: '2026-10-29T10:00:00Z',
    },
  ]);
});

test('a draft of a state file written before draftState still leaves the list', () => {
  const { draftState: _old, ...saved } = report(1, { state: 'draft', isDraft: true });
  assert.deepEqual(
    diffReports(byKey(report(1)), [saved as PullRequestReport], AT).map((event) => event.event),
    ['left'],
  );
});

test('a draft that the list keeps gives changes, not a left event', () => {
  const draft = report(1, { state: 'draft', isDraft: true, draftState: 'checks failing' });
  const green = report(1, { state: 'draft', isDraft: true, draftState: 'approved' });
  assert.deepEqual(
    diffReports(byKey(report(1)), [draft], AT).map((event) => event.event),
    ['state'],
  );
  assert.deepEqual(diffReports(byKey(draft), [green], AT), []);
  assert.deepEqual(
    diffReports(byKey(report(1)), [report(1, { state: 'draft', isDraft: true })], AT).map((event) => event.event),
    ['left'],
  );
});

test('with drafts shown, a draft that leaves the search gives the left event of its new state', async () => {
  const settings = { ...DEFAULT_SETTINGS, drafts: 'show' as const };
  const reads: { listed: number[]; status: PullRequestSnapshot['status'] }[] = [
    { listed: [1], status: 'draft' },
    { listed: [], status: 'closed' },
  ];
  const abort = new AbortController();
  let read = -1;
  const events: WatchEvent[] = [];
  await watchEvents(
    {
      listPullRequests: async () => {
        read++;
        if (read === reads.length - 1) setTimeout(() => abort.abort(), 20);
        return reads[Math.min(read, reads.length - 1)]!.listed.map(pr);
      },
      fetchPullRequest: async () => snapshot({ status: reads[Math.min(read, reads.length - 1)]!.status }),
      readOwners: async () => new Map(),
    },
    settings,
    { intervalMs: 0, signal: abort.signal },
    async (event) => void events.push(event),
    () => {},
  );
  assert.deepEqual(
    events.map((event) =>
      event.event === 'left' ? `left ${event.reason}` : `${event.event} ${'state' in event ? event.state : ''}`,
    ),
    ['snapshot draft', 'left closed'],
  );
});
