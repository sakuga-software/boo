import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOT_LOGIN, type Comment, type Decision, type Review } from './decide.js';
import { toSnapshot } from './github.js';
import {
  checkBelongsTo,
  confidenceOf,
  displayName,
  summarize,
  summarizeChecks,
  type Check,
  type PullRequestFacts,
} from './reviewers.js';

const now = new Date('2026-09-28T12:00:00Z');
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

const CLAUDE = 'sakuga-claude-review[bot]';
const COPILOT = 'copilot-pull-request-reviewer[bot]';
const GREPTILE = 'greptile-apps[bot]';
const VORTEX = 'mergestorm-vortex[bot]';
const COPILOT_REFUSAL =
  'Copilot was unable to review this pull request because the user who requested the review has reached their quota limit.';

const review = (
  login: string,
  commit: string,
  minutesAgo: number,
  state = 'COMMENTED',
  body = 'findings',
  threadReply = false,
): Review => ({
  user: { login },
  commit_id: commit,
  submitted_at: ago(minutesAgo),
  state,
  body,
  threadReply,
});

const facts = (patch: Partial<PullRequestFacts>): PullRequestFacts => ({
  head: 'head',
  author: 'Mheaus',
  mergeState: 'clean',
  reviews: [],
  comments: [],
  checks: [],
  requested: [],
  now,
  ...patch,
});

test('a quota refusal on the head commit is not a review of it', () => {
  const { reviewers, overall } = summarize(
    facts({ reviews: [review(COPILOT, 'head', 5, 'COMMENTED', COPILOT_REFUSAL)] }),
  );
  assert.deepEqual(
    reviewers.map(({ name, status, reviews }) => ({ name, status, reviews })),
    [{ name: 'copilot', status: 'quota', reviews: 0 }],
  );
  assert.equal(overall, 'quota');
});

test('a review that quotes the quota of another reviewer is still a review', () => {
  const body =
    '### ⛔ 2 blocking findings\n\n**Earlier findings** none — Copilot and CodeRabbit both stopped on quota and left no line comment';
  const [reviewer] = summarize(facts({ reviews: [review(CLAUDE, 'head', 5, 'COMMENTED', body)] })).reviewers;
  assert.deepEqual([reviewer!.status, reviewer!.reviews], ['commented', 1]);
});

test('an empty review with its own line comments is a review, and a thread reply of the author is not', () => {
  const { reviewers, onHead } = summarize(
    facts({
      reviews: [review(GREPTILE, 'head', 10, 'COMMENTED', ''), review('Mheaus', 'head', 5, 'COMMENTED', '', true)],
    }),
  );
  assert.deepEqual(
    reviewers.map((reviewer) => [reviewer.name, reviewer.status]),
    [['greptile', 'commented']],
  );
  assert.equal(onHead, 1);
});

test('a review of an older commit is stale, and its verdict still stands as on GitHub', () => {
  const summary = summarize(
    facts({ reviews: [review(CLAUDE, 'old', 60, 'CHANGES_REQUESTED'), review(GREPTILE, 'head', 5, 'APPROVED')] }),
  );
  assert.deepEqual(
    summary.reviewers.map((reviewer) => [reviewer.name, reviewer.status, reviewer.verdict]),
    [
      ['greptile', 'approved', 'approved'],
      ['sakuga-claude-review', 'stale', 'changes requested'],
    ],
  );
  assert.equal(summary.overall, 'changes requested');
});

test('an approval with green checks and a clean merge state is ready', () => {
  const checks: Check[] = [
    { name: 'test', state: 'success' },
    { name: 'e2e', state: 'skipped' },
  ];
  assert.equal(summarize(facts({ reviews: [review(CLAUDE, 'head', 5, 'APPROVED')], checks })).overall, 'ready');
  assert.equal(
    summarize(facts({ reviews: [review(CLAUDE, 'head', 5, 'APPROVED')], checks, mergeState: 'blocked' })).overall,
    'approved',
  );
  assert.equal(
    summarize(
      facts({
        reviews: [review(CLAUDE, 'head', 5, 'APPROVED')],
        checks: [...checks, { name: 'build', state: 'pending' }],
      }),
    ).overall,
    'approved',
  );
});

test('a blocked merge names the actions that GitHub needs, from the facts of the read', () => {
  const approved = [review(CLAUDE, 'head', 5, 'APPROVED')];
  const checks: Check[] = [{ name: 'test', state: 'success' }];
  const actionsOf = (patch: Partial<PullRequestFacts>) =>
    summarize(facts({ reviews: approved, checks, ...patch })).actions.map(({ reason, note }) => `${reason}: ${note}`);

  const required = { mergeState: 'blocked', threadsRequired: true };
  assert.deepEqual(actionsOf({ ...required, reviewDecision: 'review_required', unresolvedThreads: 2 }), [
    'review: GitHub requires an approving review',
    'threads: 2 unresolved threads',
  ]);
  assert.deepEqual(actionsOf({ ...required, unresolvedThreads: 1 }), ['threads: 1 unresolved thread']);
  // With no ruleset that needs them resolved, the threads are only a possible cause, and never next to a known one.
  assert.deepEqual(actionsOf({ mergeState: 'blocked', unresolvedThreads: 2 }), [
    'blocked: a rule of the branch blocks the merge, maybe the 2 unresolved threads',
  ]);
  assert.deepEqual(actionsOf({ mergeState: 'blocked', reviewDecision: 'review_required', unresolvedThreads: 2 }), [
    'review: GitHub requires an approving review',
  ]);
  assert.deepEqual(actionsOf({ mergeState: 'behind' }), ['behind: behind the base branch: update it']);
  // Approved, green, and still blocked: GitHub gives no reason, and boo says so.
  assert.deepEqual(actionsOf({ mergeState: 'blocked', reviewDecision: 'approved', unresolvedThreads: 0 }), [
    'blocked: a rule of the branch blocks the merge',
  ]);
  // A merge that GitHub allows needs no action, even with unresolved threads: no rule needs them resolved.
  assert.deepEqual(actionsOf({ mergeState: 'clean', unresolvedThreads: 3, threadsRequired: true }), []);
  // A pull request that waits for its checks or its reviewers is blocked, and needs no action of a person.
  assert.deepEqual(actionsOf({ mergeState: 'blocked', checks: [{ name: 'test', state: 'pending' }] }), []);
  assert.deepEqual(actionsOf({ mergeState: 'blocked', reviews: [] }), []);
  assert.deepEqual(actionsOf({ mergeState: 'blocked', checks: [{ name: 'test', state: 'failure' }] }), []);
});

test('a conflict wins over everything, then a request for changes, then a failed check', () => {
  const approved = [review(CLAUDE, 'head', 5, 'APPROVED')];
  const failed: Check[] = [{ name: 'test', state: 'failure' }];
  assert.equal(summarize(facts({ reviews: approved, checks: failed, mergeState: 'dirty' })).overall, 'conflicts');
  assert.equal(summarize(facts({ reviews: approved, checks: failed })).overall, 'checks failing');
});

test('a progress bar below its total and a running check of the reviewer both mean reviewing', () => {
  const partial = review(VORTEX, 'old', 2, 'COMMENTED', 'Review progress `███░░` 2/3 files');
  const byProgress = summarize(facts({ reviews: [partial] })).reviewers[0]!;
  assert.equal(byProgress.status, 'reviewing');
  assert.deepEqual(byProgress.progress, { done: 2, total: 3 });

  const byCheck = summarize(
    facts({ reviews: [review(CLAUDE, 'old', 30)], checks: [{ name: 'claude-review', state: 'pending' }] }),
  );
  assert.equal(byCheck.reviewers[0]!.status, 'reviewing');
  assert.equal(byCheck.overall, 'reviewing');
});

test('a finished review after a partial progress ends the progress', () => {
  const partial = review(VORTEX, 'old', 20, 'COMMENTED', 'Review progress `███░░` 2/3 files');
  const [reviewer] = summarize(
    facts({ reviews: [partial, review(VORTEX, 'head', 5, 'APPROVED', 'All good.')] }),
  ).reviewers;
  assert.deepEqual([reviewer!.status, reviewer!.progress], ['approved', undefined]);
});

test('a thread reply during a partial progress keeps the reviewer reviewing', () => {
  const partial = review(VORTEX, 'old', 20, 'COMMENTED', 'Review progress `███░░` 2/3 files');
  const reply = review(VORTEX, 'old', 5, 'COMMENTED', '', true);
  assert.equal(summarize(facts({ reviews: [partial, reply] })).reviewers[0]!.status, 'reviewing');
});

test('a review that quotes a progress further down is not in progress', () => {
  const body = '### ⛔ 3 blocking findings\n\n- A reviewer that posts `2/3 files` and then approves stays reviewing.';
  const [reviewer] = summarize(facts({ reviews: [review(CLAUDE, 'old', 5, 'COMMENTED', body)] })).reviewers;
  assert.deepEqual([reviewer!.status, reviewer!.progress], ['stale', undefined]);
});

test('a progress after the first line, or on a first line that is code, a quote or a list item, is not live', () => {
  const bodies = [
    'All good.\n\nReview progress `██░` 2/3 files',
    'All good.\n\n```\nReview progress 2/3 files\n```',
    '~~~text\nProgress: 2/3 files\n~~~\n\nAll good.',
    '> Review progress 2/3 files\n\nAll good.',
    'All good.\n\n> The reviewer said:\nReview progress 2/3 files',
    'All good.\n```\nReview progress 2/3 files\n```',
    'All good.\n> Review progress 2/3 files',
    'Findings:\n- "2/3 files" is what the bar showed.',
    '- 2/3 files reviewed so far\n\nAll good.',
  ];
  for (const body of bodies) {
    const [reviewer] = summarize(facts({ reviews: [review(VORTEX, 'head', 5, 'APPROVED', body)] })).reviewers;
    assert.deepEqual([reviewer!.status, reviewer!.progress], ['approved', undefined], body);
  }
});

test('a complete progress bar is a finished review', () => {
  const done = review(
    VORTEX,
    'head',
    2,
    'COMMENTED',
    'Review progress `██████████` 3/3 files\n\n**Comment** — found 1 issue(s)',
  );
  assert.equal(summarize(facts({ reviews: [done] })).reviewers[0]!.status, 'commented');
});

test('a requested reviewer with no review waits, and the author is never a reviewer', () => {
  const { reviewers, overall } = summarize(facts({ requested: ['alice', 'Mheaus'] }));
  assert.deepEqual(
    reviewers.map((reviewer) => [reviewer.name, reviewer.status, reviewer.bot]),
    [['alice', 'requested', false]],
  );
  assert.equal(overall, 'awaiting review');
});

test('the CodeRabbit decision gives its status and its quota time', () => {
  const availableAt = new Date(now.getTime() + 10 * 60_000);
  const coderabbit: Decision = { kind: 'wait', availableAt, delayGuessed: false };
  const [reviewer] = summarize(facts({ coderabbit })).reviewers;
  assert.deepEqual([reviewer!.name, reviewer!.status, reviewer!.until], ['coderabbitai', 'quota', availableAt]);
  assert.equal(summarize(facts({ coderabbit: { kind: 'unseen' } })).reviewers.length, 0);
});

test('a quota refusal gives a return time if its body has a delay', () => {
  const refusal = review(COPILOT, 'head', 10, 'COMMENTED', 'Review rate limited. Next review available in 30 minutes.');
  const [reviewer] = summarize(facts({ reviews: [refusal] })).reviewers;
  assert.deepEqual(reviewer!.until, new Date(now.getTime() + 20 * 60_000));
});

test('a red check of a refused reviewer and a status that names a quota are quota checks, not failures', () => {
  const refusal = review(COPILOT, 'head', 5, 'COMMENTED', COPILOT_REFUSAL);
  const checks: Check[] = [
    { name: 'copilot-pull-request-reviewer', state: 'failure' },
    { name: 'CodeRabbit', state: 'success', description: 'Review rate limited' },
    { name: 'lint', state: 'failure' },
    { name: 'test', state: 'success' },
  ];
  const summary = summarizeChecks(checks, summarize(facts({ reviews: [refusal] })).reviewers);
  assert.deepEqual(summary, {
    total: 4,
    passed: 1,
    skipped: 0,
    pending: 0,
    waiting: 0,
    failed: ['lint'],
    reviewerErrors: [],
    failedOnBase: [],
    cancelled: [],
    quota: 2,
    jobs: [
      { state: 'quota', check: checks[0] },
      { state: 'quota', check: checks[1] },
      { state: 'failing', check: checks[2] },
      { state: 'passed', check: checks[3] },
    ],
  });
});

test('a pending check that did not start counts as waiting, and a queued workflow run too', () => {
  const checks: Check[] = [
    { name: 'lint', state: 'pending' },
    { name: 'build', state: 'pending', queued: true },
    { name: 'CI', state: 'pending', workflow: 'CI', run: 7, wholeRun: true },
    { name: 'test', state: 'failure' },
    { name: 'types', state: 'success' },
  ];
  const summary = summarizeChecks(checks, []);
  assert.deepEqual([summary.pending, summary.waiting, summary.failed.length, summary.passed], [3, 2, 1, 1]);
  assert.deepEqual(
    summary.jobs.map(({ state }) => state),
    ['running', 'waiting', 'waiting', 'failing', 'passed'],
  );
});

const ciCheck = (name: string, run: number, state: Check['state'], cancelled = false): Check => ({
  name,
  state,
  workflow: 'CI',
  run,
  ...(cancelled && { cancelled: true }),
});

test('a check of a cancelled run does not fail if a newer run of the same workflow passes or runs it', () => {
  const checks = [
    ciCheck('e2e', 1, 'failure', true),
    ciCheck('e2e', 2, 'success'),
    ciCheck('lint', 1, 'failure', true),
    ciCheck('lint', 2, 'pending'),
  ];
  const summary = summarize(facts({ checks }));
  assert.deepEqual(summary.checks.failed, []);
  assert.deepEqual(summary.checks.cancelled, ['e2e', 'lint']);
  assert.deepEqual(
    summary.checks.jobs.map(({ state }) => state),
    ['cancelled', 'passed', 'cancelled', 'running'],
  );
  assert.notEqual(summary.overall, 'checks failing');
});

test('a cancelled check with no newer run of the same workflow still fails', () => {
  const checks = [
    ciCheck('e2e', 1, 'failure', true),
    { ...ciCheck('e2e', 2, 'success'), workflow: 'Nightly' },
    ciCheck('lint', 3, 'failure', true),
    ciCheck('lint', 4, 'failure', true),
  ];
  const summary = summarize(facts({ checks }));
  assert.deepEqual(summary.checks.failed, ['e2e', 'lint', 'lint']);
  assert.deepEqual(summary.checks.cancelled, []);
  assert.equal(summary.overall, 'checks failing');
});

test('a failing check that also fails on the base branch says so, and still fails', () => {
  const summary = summarize(
    facts({
      checks: [ciCheck('Migrations', 1, 'failure'), ciCheck('e2e', 1, 'failure')],
      baseChecks: [ciCheck('Migrations', 9, 'failure'), ciCheck('e2e', 9, 'failure', true)],
    }),
  );
  assert.deepEqual(summary.checks.failed, ['Migrations', 'e2e']);
  assert.deepEqual(summary.checks.failedOnBase, ['Migrations']);
  assert.equal(summary.overall, 'checks failing');
});

const SAKUGA = 'sakuga-review[bot]';
const HEAD = 'b6aafaac00b762232d1aa1e5b973cc9eea4d3939';
const guide = (advice: string, commit?: string, minutesAgo = 5): Comment => ({
  user: { login: SAKUGA },
  body: [
    '## PR Reviewer Guide 🔍\n\n<!-- pr-agent:review:full -->\n',
    commit ? `#### (Review updated until commit https://github.com/sakuga-software/suricarte/commit/${commit})\n` : '',
    `<table>\n<tr><td>✅&nbsp;<strong>Merge recommendation</strong>: ${advice}</td></tr>\n</table>`,
  ].join('\n'),
  created_at: ago(60),
  updated_at: ago(minutesAgo),
});
const prAgentCheck = (state: Check['state']): Check => ({ name: 'pr_agent / PR Agent', state });

test('a PR-Agent review comment makes a reviewer, and its recommendation is not a GitHub verdict', () => {
  const { reviewers, overall, reviews, onHead } = summarize(
    facts({ head: HEAD, comments: [guide('Safe to merge', HEAD)] }),
  );
  assert.deepEqual(
    reviewers.map(({ name, status, verdict, prAgent }) => ({ name, status, verdict, prAgent })),
    [{ name: 'sakuga-review', status: 'approved', verdict: undefined, prAgent: true }],
  );
  assert.deepEqual([overall, reviews, onHead], ['reviewed', 1, 1]);
  const status = (advice: string) =>
    summarize(facts({ head: HEAD, comments: [guide(advice, HEAD)] })).reviewers[0]!.status;
  assert.deepEqual([status('Merge with caution'), status('Changes required')], ['commented', 'changes requested']);
});

test('a PR-Agent review that names an older commit is stale', () => {
  const [reviewer] = summarize(facts({ head: HEAD, comments: [guide('Safe to merge', 'a'.repeat(40))] })).reviewers;
  assert.equal(reviewer!.status, 'stale');
});

test('a PR-Agent review with no edit covers the head commit, unless none of its checks on that commit passed', () => {
  const status = (checks: Check[]) =>
    summarize(facts({ comments: [guide('Merge with caution')], checks })).reviewers[0]!.status;
  assert.deepEqual(
    [
      status([]),
      status([prAgentCheck('skipped'), prAgentCheck('success')]),
      status([prAgentCheck('failure')]),
      status([prAgentCheck('pending')]),
    ],
    ['commented', 'commented', 'stale', 'reviewing'],
  );
});

test('the line suggestions of PR-Agent on an older commit do not replace its review comment', () => {
  const { reviewers } = summarize(
    facts({
      head: HEAD,
      reviews: [review(SAKUGA, 'old', 30, 'COMMENTED', '')],
      comments: [guide('Safe to merge', HEAD)],
    }),
  );
  assert.deepEqual(
    reviewers.map(({ status, reviews, lastReviewAt }) => [status, reviews, lastReviewAt]),
    [['approved', 2, new Date(ago(5))]],
  );
});

test('a later comment of PR-Agent that quotes the review marker does not replace its review', () => {
  const quote: Comment = {
    user: { login: SAKUGA },
    body: '## PR Code Suggestions ✨\n\n<!-- pr-agent:improve:full -->\n\nSee the guide (`<!-- pr-agent:review:full -->`).\n\n\n<!-- pr-agent:review:full -->',
    created_at: ago(1),
    updated_at: ago(1),
  };
  const [reviewer] = summarize(facts({ head: HEAD, comments: [guide('Changes required', HEAD), quote] })).reviewers;
  assert.deepEqual([reviewer!.status, reviewer!.reviews], ['changes requested', 1]);
});

test('the other PR-Agent comments and a quote of its review by a person make no reviewer', () => {
  const other = (login: string, body: string): Comment => ({
    user: { login },
    body,
    created_at: ago(5),
    updated_at: ago(5),
  });
  const comments = [
    other(SAKUGA, '## PR Code Suggestions ✨\n\n<!-- pr-agent:improve:no-suggestions -->'),
    other('alice', '> ## PR Reviewer Guide 🔍\n\nI agree.'),
  ];
  assert.equal(summarize(facts({ comments })).reviewers.length, 0);
});

test('a check belongs to a reviewer by its name', () => {
  assert.ok(checkBelongsTo('claude-review', CLAUDE));
  assert.ok(checkBelongsTo('Greptile Review', GREPTILE));
  assert.ok(checkBelongsTo('CodeRabbit', BOT_LOGIN));
  assert.ok(!checkBelongsTo('lint', CLAUDE));
  assert.ok(!checkBelongsTo('[code]smith', GREPTILE));
  assert.ok(checkBelongsTo('copilot-pull-request-reviewer', COPILOT));
});

test('a check does not belong to a reviewer because they share one word', () => {
  assert.ok(!checkBelongsTo('test', 'test-review[bot]'));
  assert.ok(!checkBelongsTo('sakuga-build', CLAUDE));
  assert.ok(!checkBelongsTo('review', CLAUDE));
});

test('a failing check with the first word of a refused reviewer still fails', () => {
  const refusal = review('test-review[bot]', 'head', 5, 'COMMENTED', 'Unable to review: usage limit reached.');
  const summary = summarize(
    facts({ reviews: [refusal, review(CLAUDE, 'head', 5, 'APPROVED')], checks: [{ name: 'test', state: 'failure' }] }),
  );
  assert.deepEqual(summary.checks.failed, ['test']);
  assert.equal(summary.overall, 'checks failing');
});

test('the display name drops the bot suffixes', () => {
  assert.equal(displayName(COPILOT), 'copilot');
  assert.equal(displayName(GREPTILE), 'greptile');
  assert.equal(displayName(BOT_LOGIN), 'coderabbitai');
});

test('the count of reviews and the last reviewer skip the refusals', () => {
  const summary = summarize(
    facts({
      reviews: [
        review(CLAUDE, 'old', 60),
        review(CLAUDE, 'head', 20, 'APPROVED'),
        review(COPILOT, 'head', 5, 'COMMENTED', COPILOT_REFUSAL),
      ],
    }),
  );
  assert.equal(summary.reviews, 2);
  assert.deepEqual(summary.lastReview, { name: 'sakuga-claude-review', at: new Date(ago(20)) });
});

test('the snapshot restores the bot suffix and marks the thread replies', () => {
  const bot = (login: string) => ({ login, __typename: 'Bot' });
  const node = (id: number, minutesAgo: number) => ({
    databaseId: id,
    author: bot('coderabbitai'),
    body: `c${id}`,
    createdAt: ago(minutesAgo),
    updatedAt: ago(minutesAgo),
  });
  const snapshot = toSnapshot({
    state: 'OPEN',
    isDraft: false,
    merged: false,
    mergedBy: bot('mergify'),
    mergedAt: ago(1),
    mergeStateStatus: 'UNSTABLE',
    reviewDecision: 'REVIEW_REQUIRED',
    headRefOid: 'head',
    headRefName: 'mathieu/feature',
    baseRefName: 'main',
    isCrossRepository: false,
    baseRepository: { defaultBranchRef: { name: 'main' } },
    body: 'A change.',
    additions: 190,
    deletions: 65,
    changedFiles: 12,
    timelineItems: {
      nodes: [{ __typename: 'AutomaticBaseChangeSucceededEvent', oldBase: 'feat-0', createdAt: ago(3) }],
    },
    author: { login: 'Mheaus', __typename: 'User' },
    reviewRequests: { nodes: [{ requestedReviewer: { __typename: 'Bot', login: 'greptile-apps' } }] },
    reviews: {
      nodes: [
        {
          author: bot('greptile-apps'),
          state: 'COMMENTED',
          submittedAt: ago(10),
          body: '',
          commit: { oid: 'head' },
          comments: { totalCount: 1, nodes: [{ replyTo: null }] },
        },
        {
          author: { login: 'Mheaus', __typename: 'User' },
          state: 'COMMENTED',
          submittedAt: ago(5),
          body: '',
          commit: { oid: 'head' },
          comments: { totalCount: 1, nodes: [{ replyTo: { id: 'x' } }] },
        },
        {
          author: bot('greptile-apps'),
          state: 'COMMENTED',
          submittedAt: ago(4),
          body: '',
          commit: { oid: 'head' },
          comments: {
            totalCount: 11,
            nodes: [{ replyTo: { id: 'y' }, databaseId: 9, body: 'A line.', createdAt: ago(4) }],
          },
        },
      ],
    },
    comments: { nodes: [node(1, 50), node(2, 40), node(3, 30)] },
    reviewThreads: {
      nodes: [
        {
          isResolved: false,
          comments: { nodes: [{ author: bot('sakuga-review') }] },
          latest: { nodes: [{ author: bot('sakuga-review'), body: 'Gone. <!-- sakuga-review:gone -->' }] },
        },
        {
          isResolved: false,
          comments: { nodes: [{ author: bot('sakuga-review') }] },
          latest: { nodes: [{ author: { login: 'Mheaus', __typename: 'User' }, body: 'No, it is still there.' }] },
        },
        { isResolved: true, comments: { nodes: [{ author: bot('greptile-apps') }] } },
        { isResolved: false, comments: { nodes: [{ author: { login: 'alice', __typename: 'User' } }] } },
      ],
    },
    baseRef: {
      target: {
        statusCheckRollup: {
          contexts: { nodes: [{ __typename: 'CheckRun', name: 'e2e', status: 'COMPLETED', conclusion: 'FAILURE' }] },
        },
      },
      // Two rulesets: one of them needs the threads resolved.
      rules: {
        nodes: [
          { type: 'PULL_REQUEST', parameters: { requiredReviewThreadResolution: false } },
          { type: 'DELETION', parameters: null },
          { type: 'PULL_REQUEST', parameters: { requiredReviewThreadResolution: true } },
        ],
      },
    },
    commits: {
      nodes: [
        {
          commit: {
            message: 'feat: x\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>',
            committedDate: ago(90),
            authors: { nodes: [{ user: { login: 'Mheaus' } }] },
            statusCheckRollup: {
              contexts: {
                nodes: [
                  { __typename: 'CheckRun', name: 'lint', status: 'IN_PROGRESS', conclusion: null },
                  { __typename: 'CheckRun', name: 'build', status: 'QUEUED', conclusion: null },
                  { __typename: 'StatusContext', context: 'deploy', state: 'EXPECTED', description: null },
                  {
                    __typename: 'CheckRun',
                    name: 'test',
                    status: 'COMPLETED',
                    conclusion: 'TIMED_OUT',
                    startedAt: ago(9),
                    completedAt: ago(4),
                    detailsUrl: 'https://github.com/acme/web/actions/runs/1/job/2',
                  },
                  {
                    __typename: 'CheckRun',
                    name: 'e2e',
                    status: 'COMPLETED',
                    conclusion: 'CANCELLED',
                    checkSuite: { workflowRun: { databaseId: 41, workflow: { name: 'CI' } } },
                  },
                  {
                    __typename: 'StatusContext',
                    context: 'CodeRabbit',
                    state: 'SUCCESS',
                    description: 'Review rate limited',
                    targetUrl: 'javascript:alert(1)',
                  },
                ],
              },
            },
          },
        },
      ],
    },
  });
  assert.equal(snapshot.mergeState, 'unstable');
  assert.equal(snapshot.reviewDecision, 'review_required');
  assert.equal(snapshot.unresolvedThreads, 3);
  assert.equal(snapshot.threadsRequired, true);
  assert.equal(snapshot.headAt, ago(90));
  assert.equal(snapshot.agent?.id, 'claude');
  assert.deepEqual(snapshot.changes, { additions: 190, deletions: 65, files: 12 });
  assert.deepEqual(snapshot.requested, ['greptile-apps[bot]']);
  assert.deepEqual([snapshot.mergedBy, snapshot.mergedAt], ['mergify[bot]', ago(1)]);
  assert.deepEqual(snapshot.restack, { oldBase: 'feat-0', at: ago(3) });
  assert.deepEqual(snapshot.openThreads, [
    {
      author: 'sakuga-review[bot]',
      lastBotComment: 'Gone. <!-- sakuga-review:gone -->',
      lastAuthor: 'sakuga-review[bot]',
    },
    { author: 'sakuga-review[bot]', lastAuthor: 'Mheaus' },
    { author: 'alice' },
  ]);
  assert.deepEqual(
    snapshot.reviews.map((item) => item.lineComments),
    [undefined, undefined, [{ id: 9, body: 'A line.', created_at: ago(4) }]],
  );
  assert.deepEqual(
    snapshot.comments.map((comment: Comment) => [comment.id, comment.user?.login]),
    [
      [1, BOT_LOGIN],
      [2, BOT_LOGIN],
      [3, BOT_LOGIN],
    ],
  );
  assert.deepEqual(
    snapshot.reviews.map((item) => [item.user?.login, item.threadReply]),
    [
      [GREPTILE, false],
      ['Mheaus', true],
      [GREPTILE, false],
    ],
  );
  assert.deepEqual(snapshot.checks, [
    { name: 'lint', state: 'pending' },
    { name: 'build', state: 'pending', queued: true },
    { name: 'deploy', state: 'pending', queued: true },
    {
      name: 'test',
      state: 'failure',
      startedAt: ago(9),
      completedAt: ago(4),
      url: 'https://github.com/acme/web/actions/runs/1/job/2',
    },
    { name: 'e2e', state: 'failure', workflow: 'CI', run: 41, cancelled: true },
    { name: 'CodeRabbit', state: 'success', description: 'Review rate limited' },
  ]);
  assert.deepEqual(snapshot.baseChecks, [{ name: 'e2e', state: 'failure' }]);
});

test('the confidence of a reviewer comes from its last review or comment with a score', () => {
  const post = (login: string, body: string, at: string) => ({
    user: { login },
    body,
    commit_id: 'head',
    submitted_at: at,
    created_at: at,
    updated_at: at,
  });
  const scores = confidenceOf(
    [
      post('sakuga-review[bot]', '**Score de confiance : 3/5** · Mergeable', '2026-10-21T08:00:00Z'),
      post('sakuga-review[bot]', '**Score de confiance : 4/5**', '2026-10-21T09:00:00Z'),
      post('sakuga-review[bot]', 'A reply with no score.', '2026-10-21T10:00:00Z'),
      post('octocat', 'Confidence score: 9/5', '2026-10-21T10:00:00Z'),
    ],
    [post('greptile-apps[bot]', '<h3>Confidence Score: 2/5</h3>', '2026-10-21T09:30:00Z')],
  );
  assert.deepEqual(Object.fromEntries(scores), {
    'sakuga-review[bot]': { score: 4, total: 5 },
    'greptile-apps[bot]': { score: 2, total: 5 },
  });
});

test('a red check of a review bot is a reviewer error, after a failing check of the change', () => {
  const crashed: Check = { name: 'Sakuga Review', state: 'failure', error: 'fatal: Invalid revision range' };
  const approved = review('alice', 'head', 5, 'APPROVED');
  const alone = summarize(facts({ reviews: [approved], checks: [crashed], reviewerChecks: ['sakuga review'] }));
  assert.equal(alone.overall, 'reviewer error');
  assert.deepEqual(alone.checks.failed, []);
  assert.deepEqual(alone.checks.reviewerErrors, [{ check: 'Sakuga Review', error: 'fatal: Invalid revision range' }]);
  const lint: Check = { name: 'lint', state: 'failure' };
  assert.equal(
    summarize(facts({ checks: [crashed, lint], reviewerChecks: ['Sakuga Review'] })).overall,
    'checks failing',
  );
  assert.equal(summarize(facts({ reviews: [approved], checks: [crashed] })).overall, 'checks failing');
});

test('a scored review whose summary speaks of a storage quota is a review, not a quota refusal', () => {
  const KENTO = 'kento-review[bot]';
  const scored = (commit: string, minutesAgo: number, subject: string) =>
    review(
      KENTO,
      commit,
      minutesAgo,
      'COMMENTED',
      `<!-- sakuga-review:summary -->\n**Score de confiance : 3/5** · ⚠️ Rien de bloquant · ${subject}\n\n<sub>Kentō · Niveau \`lite\`</sub>`,
    );
  // The summaries of galeryna#55 on 2026-11-08: the pull request adds a storage quota.
  const reviews = [
    scored('old', 60, 'Fusion possible.'),
    scored('mid', 30, 'Une faille de quota et des fuites de fichiers sont possibles.'),
    scored('head', 5, 'Le quota sous verrou d’étude est pris sur une clé non liée.'),
  ];
  const failure = {
    user: { login: KENTO },
    body: '**Kentō · review en échec** au commit `7f77b76df`\n\nRaison : `You have reached your specified API usage limits`',
    created_at: ago(50),
    updated_at: ago(50),
  };
  const { reviewers, overall } = summarize(facts({ reviews, comments: [failure] }));
  assert.deepEqual(
    reviewers.map(({ name, status, reviews: count }) => ({ name, status, reviews: count })),
    [{ name: 'kento-review', status: 'commented', reviews: 3 }],
  );
  assert.equal(overall, 'reviewed');
  // A real refusal with no score still is one.
  const refusal = review(KENTO, 'head', 1, 'COMMENTED', 'Kentō: usage limit reached, no review of this commit.');
  assert.equal(summarize(facts({ reviews: [refusal] })).reviewers[0]!.status, 'quota');
});
