import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PullRequest, PullRequestSnapshot } from './github.js';
import { buildReport, stallOf, type ReportInput } from './report.js';
import type { LocalSession, Owner } from './sessions.js';
import { DEFAULT_SETTINGS } from './settings.js';

const now = new Date('2026-10-24T12:00:00Z');
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

const pr = (number: number, repo = 'acme/web'): PullRequest => ({
  repo,
  number,
  title: `feat: change ${number}`,
  url: `https://github.com/${repo}/pull/${number}`,
});

const snapshot = (patch: Partial<PullRequestSnapshot> = {}): PullRequestSnapshot => ({
  status: 'open',
  head: 'abc123',
  branch: 'feat-a',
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

const session: LocalSession = {
  pid: 1,
  sessionId: 's1',
  name: 'web-2',
  status: 'busy',
  cwd: '/tmp/web',
  socket: '/tmp/web.sock',
};

const report = (inputs: ReportInput[], owners = new Map<string, Owner>()) =>
  buildReport(inputs, owners, DEFAULT_SETTINGS, now);

test('the output keeps the same keys, in the same order', () => {
  const [first] = report([{ pr: pr(1), snapshot: snapshot() }]);
  assert.deepEqual(Object.keys(first!), [
    'repo',
    'number',
    'title',
    'url',
    'headSha',
    'base',
    'isDraft',
    'state',
    'stalled',
    'idleMinutes',
    'mergedBy',
    'mergedAt',
    'error',
    'checks',
    'reviewers',
    'stack',
    'agent',
    'notes',
    'policy',
    'stale',
    'findings',
    'threads',
    'actions',
    'needsOwner',
    'readyForOwner',
    'draftState',
    'changes',
    'attention',
  ]);
  assert.deepEqual(Object.keys(first!.checks), [
    'passed',
    'failing',
    'running',
    'skipped',
    'quota',
    'reviewerErrors',
    'jobs',
  ]);
  assert.deepEqual(Object.keys(first!.stack), ['parent', 'position', 'size', 'restack']);
  assert.deepEqual(Object.keys(first!.agent), ['kind', 'session', 'subAgent', 'sessionState', 'cloudSession']);
  assert.deepEqual(Object.keys(first!.notes), ['merge', 'retries', 'coderabbit']);
});

test('the size of the change comes from the read, and is null when the read does not give it', () => {
  const changes = { additions: 12, deletions: 3, files: 2 };
  assert.deepEqual(report([{ pr: pr(1), snapshot: snapshot({ changes }) }])[0]!.changes, changes);
  assert.equal(report([{ pr: pr(1), snapshot: snapshot() }])[0]!.changes, null);
  assert.equal(report([{ pr: pr(1), error: 'Not read yet' }])[0]!.changes, null);
});

test('an approved pull request with green checks is ready to merge, as in the human output', () => {
  const [first] = report([
    {
      pr: pr(1),
      snapshot: snapshot({
        reviews: [{ user: { login: 'alice' }, commit_id: 'abc123', submitted_at: ago(5), state: 'APPROVED' }],
        checks: [
          {
            name: 'Test',
            state: 'success',
            workflow: 'CI',
            startedAt: ago(8),
            completedAt: ago(6),
            url: 'https://github.com/acme/web/actions/runs/1/job/2',
          },
          { name: 'Lint', state: 'pending' },
        ],
      }),
    },
  ]);
  assert.equal(first!.state, 'approved');
  const { jobs, ...counts } = first!.checks;
  assert.deepEqual(counts, { passed: 1, failing: [], running: 1, skipped: 0, quota: 0, reviewerErrors: [] });
  assert.deepEqual(jobs, [
    {
      name: 'Test',
      workflow: 'CI',
      state: 'passed',
      startedAt: ago(8),
      completedAt: ago(6),
      url: 'https://github.com/acme/web/actions/runs/1/job/2',
    },
    { name: 'Lint', workflow: null, state: 'running', startedAt: null, completedAt: null, url: null },
  ]);
  assert.deepEqual(first!.reviewers, [
    { login: 'alice', mark: 'approved', onHead: true, verdict: 'approved', score: null, at: ago(5) },
  ]);
});

test('a failing check gives its name, and a blocked merge gives the rule', () => {
  const [first] = report([
    {
      pr: pr(1),
      snapshot: snapshot({ mergeState: 'blocked', checks: [{ name: 'Migrations', state: 'failure' }] }),
    },
  ]);
  assert.equal(first!.state, 'checks failing');
  assert.deepEqual(first!.checks.failing, ['Migrations']);
  assert.equal(first!.notes.merge, 'blocked by the branch protection rules');
});

test('a confidence score and a review of an older commit show on the reviewer', () => {
  const [first] = report([
    {
      pr: pr(1),
      snapshot: snapshot({
        reviews: [
          {
            user: { login: 'greptile-apps[bot]' },
            commit_id: 'old',
            submitted_at: ago(30),
            state: 'COMMENTED',
            body: 'Confidence Score: 4/5',
          },
        ],
      }),
    },
  ]);
  assert.deepEqual(first!.reviewers[0], {
    login: 'greptile-apps[bot]',
    mark: 'stale',
    onHead: false,
    verdict: 'commented',
    score: { score: 4, total: 5 },
    at: ago(30),
  });
});

test('a stacked pull request follows its base, with its place in the stack', () => {
  const reports = report([
    { pr: pr(2), snapshot: snapshot({ branch: 'feat-b', base: 'feat-a' }) },
    { pr: pr(1), snapshot: snapshot() },
  ]);
  assert.deepEqual(
    reports.map(({ number, stack }) => ({ number, stack })),
    [
      { number: 1, stack: { parent: null, position: 1, size: 2, restack: null } },
      { number: 2, stack: { parent: 'acme/web#1', position: 2, size: 2, restack: null } },
    ],
  );
});

test('a local session makes the agent Claude Code, with the state of the session', () => {
  const [first] = report(
    [{ pr: pr(1), snapshot: snapshot({ agent: { id: 'copilot', name: 'Copilot' } }) }],
    new Map([['acme/web#1', { session, linkedAt: now }]]),
  );
  assert.deepEqual(first!.agent, {
    kind: 'claude',
    session: 'web-2',
    subAgent: null,
    sessionState: 'working',
    cloudSession: null,
  });
});

test('the sub-agent of the session that changed the pull request comes with the session', () => {
  const [first, second] = report(
    [
      { pr: pr(1), snapshot: snapshot() },
      { pr: pr(2), snapshot: snapshot() },
    ],
    new Map([
      [
        'acme/web#1',
        { session, linkedAt: now, subAgent: { id: 'a1', description: 'Fix the filter', state: 'working' } },
      ],
      ['acme/web#2', { session, linkedAt: now, subAgent: { id: 'a2', state: 'failed', error: 'rate limit' } }],
    ]),
  );
  assert.deepEqual(first!.agent.subAgent, { id: 'a1', description: 'Fix the filter', state: 'working', error: null });
  assert.deepEqual(second!.agent.subAgent, { id: 'a2', description: null, state: 'failed', error: 'rate limit' });
});

test('a red pull request of a sub-agent that ended is stalled, even if its session works', () => {
  const red = snapshot({ headAt: ago(60), checks: [{ name: 'test', state: 'failure' }] });
  const owned = (state: 'working' | 'done') =>
    new Map([['acme/web#1', { session, linkedAt: now, subAgent: { id: 'a1', state } }]]);
  assert.equal(report([{ pr: pr(1), snapshot: red }], owned('done'))[0]!.stalled, true);
  assert.equal(report([{ pr: pr(1), snapshot: red }], owned('working'))[0]!.stalled, false);
});

test('a pull request with no agent and no session says none', () => {
  const [first] = report([{ pr: pr(1), snapshot: snapshot() }]);
  assert.deepEqual(first!.agent, {
    kind: null,
    session: null,
    subAgent: null,
    sessionState: 'none',
    cloudSession: null,
  });
});

test('a merged pull request, a draft and an unreadable one keep their place, with no summary', () => {
  const reports = report([
    { pr: pr(1), snapshot: snapshot({ status: 'merged' }) },
    { pr: pr(2), snapshot: snapshot({ status: 'draft', branch: 'feat-b' }) },
    { pr: pr(3), error: 'HTTP 502' },
  ]);
  assert.deepEqual(
    reports.map(({ number, state, isDraft, error, reviewers }) => ({ number, state, isDraft, error, reviewers })),
    [
      { number: 1, state: 'merged', isDraft: false, error: null, reviewers: [] },
      { number: 2, state: 'draft', isDraft: true, error: null, reviewers: [] },
      { number: 3, state: 'error', isDraft: false, error: 'HTTP 502', reviewers: [] },
    ],
  );
});

test('the output is valid JSON', () => {
  const reports = report([{ pr: pr(1), snapshot: snapshot() }]);
  assert.deepEqual(JSON.parse(JSON.stringify(reports)), reports);
});

test('a CodeRabbit rate limit on a merged pull request delays the open ones', () => {
  const limit = (id: number, minutes: number, minutesAgo: number) => ({
    id,
    user: { login: 'coderabbitai[bot]' },
    body: `Review rate limited. available in ${minutes} minutes.`,
    created_at: ago(minutesAgo),
    updated_at: ago(minutesAgo),
  });
  const open: ReportInput = { pr: pr(2), snapshot: snapshot({ branch: 'feat-b', comments: [limit(8, 2, 60)] }) };
  assert.equal(report([open])[0]!.notes.coderabbit?.kind, 'trigger');

  const merged: ReportInput = { pr: pr(1), snapshot: snapshot({ status: 'merged', comments: [limit(7, 30, 5)] }) };
  assert.equal(report([merged, open]).find(({ number }) => number === 2)!.notes.coderabbit?.kind, 'wait');
});

test('a ready pull request that misses a rule of the merge policy is approved, with the rule', () => {
  const approved: ReportInput = {
    pr: pr(1),
    snapshot: snapshot({
      reviews: [{ user: { login: 'alice' }, commit_id: 'abc123', submitted_at: ago(5), state: 'APPROVED' }],
      body: 'A change.',
    }),
  };
  const settings = { ...DEFAULT_SETTINGS, mergePolicy: { requireProof: '\\.gif|No /tfp:' } };
  const [missing] = buildReport([approved], new Map(), settings, now);
  assert.equal(missing!.state, 'approved');
  assert.deepEqual(missing!.policy, [{ rule: 'requireProof', note: 'no proof' }]);
  const proved = { ...approved, snapshot: { ...approved.snapshot!, body: 'Recording: demo.gif' } };
  assert.equal(buildReport([proved], new Map(), settings, now)[0]!.state, 'ready to merge');
});

const HOUR_AGO = ago(60);

test('a red pull request with no working session and an old head commit is stalled', () => {
  const stall = (patch: Partial<Parameters<typeof stallOf>[0]>) =>
    stallOf({ overall: 'checks failing', headAt: HOUR_AGO, working: false, afterMinutes: 30, now, ...patch });
  assert.deepEqual(stall({}), { stalled: true, idleMinutes: 60 });
  assert.deepEqual(stall({ overall: 'conflicts' }).stalled, true);
  assert.deepEqual(stall({ overall: 'changes requested' }).stalled, true);
  assert.deepEqual(stall({ overall: 'awaiting review' }), { stalled: false, idleMinutes: 60 });
  assert.deepEqual(stall({ working: true }).stalled, false);
  assert.deepEqual(stall({ afterMinutes: 90 }).stalled, false);
  assert.deepEqual(stall({ headAt: undefined }), { stalled: false, idleMinutes: null });
});

test('a waiting session does not keep a pull request from stalling, and a busy one does', () => {
  const failing: ReportInput = {
    pr: pr(1),
    snapshot: snapshot({ headAt: HOUR_AGO, checks: [{ name: 'Migrations', state: 'failure' }] }),
  };
  const owned = (status: string) => new Map([['acme/web#1', { session: { ...session, status }, linkedAt: now }]]);
  assert.equal(report([failing], owned('waiting'))[0]!.stalled, true);
  assert.equal(report([failing], owned('busy'))[0]!.stalled, false);
  assert.equal(report([failing])[0]!.idleMinutes, 60);
});

test('a merged or closed pull request is never stalled', () => {
  const left = (status: 'merged' | 'closed', number: number): ReportInput => ({
    pr: pr(number),
    snapshot: snapshot({
      status,
      branch: `b${number}`,
      headAt: HOUR_AGO,
      checks: [{ name: 'Migrations', state: 'failure' }],
    }),
  });
  for (const report of buildReport([left('merged', 1), left('closed', 2)], new Map(), DEFAULT_SETTINGS, now))
    assert.equal(report.stalled, false);
});

test('a red check of a review bot is a reviewer error, not a failing check, and does not stall the pull request', () => {
  const settings = { ...DEFAULT_SETTINGS, reviewerChecks: ['Sakuga Review'] };
  const crashed = { name: 'sakuga review', state: 'failure' as const, error: 'fatal: Invalid revision range a..b' };
  const input = (checks: PullRequestSnapshot['checks']) => [
    { pr: pr(1), snapshot: snapshot({ headAt: ago(120), checks: [{ name: 'test', state: 'success' }, ...checks] }) },
  ];
  const [alone] = buildReport(input([crashed]), new Map(), settings, now);
  assert.equal(alone!.state, 'reviewer error');
  assert.equal(alone!.stalled, false);
  assert.deepEqual(alone!.checks.failing, ['sakuga review']);
  assert.deepEqual(alone!.checks.reviewerErrors, [
    { check: 'sakuga review', error: 'fatal: Invalid revision range a..b' },
  ]);
  const [both] = buildReport(input([crashed, { name: 'lint', state: 'failure' }]), new Map(), settings, now);
  assert.equal(both!.state, 'checks failing');
  assert.equal(both!.stalled, true);
  assert.deepEqual(both!.checks.failing, ['lint', 'sakuga review']);
  const [unlisted] = buildReport(input([crashed]), new Map(), DEFAULT_SETTINGS, now);
  assert.equal(unlisted!.state, 'checks failing');
  assert.deepEqual(unlisted!.checks.reviewerErrors, []);
});

test('a pull request that touches owner paths names the owner and the files, and says when only the owner can merge it', () => {
  const mergePolicy = { ownerOnly: { paths: ['**/drizzle/**'], owner: 'mathieu' } };
  const settings = { ...DEFAULT_SETTINGS, mergePolicy };
  const approved = { user: { login: 'alice' }, commit_id: 'abc123', submitted_at: ago(5), state: 'APPROVED', body: '' };
  const owned = snapshot({
    files: ['README.md', 'apps/app/drizzle/0042.sql'],
    changes: { additions: 1, deletions: 0, files: 2 },
    checks: [{ name: 'test', state: 'success' }],
    reviews: [approved],
  });
  const [ready] = buildReport([{ pr: pr(1), snapshot: owned }], new Map(), settings, now, 'alice');
  assert.deepEqual(ready!.needsOwner, { owner: 'mathieu', paths: ['apps/app/drizzle/0042.sql'], partial: false });
  assert.equal(ready!.state, 'approved');
  assert.equal(ready!.readyForOwner, true);
  // Read by the owner: no rule misses, the state is "ready to merge", and it still waits for that owner.
  const [mine] = buildReport([{ pr: pr(1), snapshot: owned }], new Map(), settings, now, 'mathieu');
  assert.equal(mine!.state, 'ready to merge');
  assert.equal(mine!.readyForOwner, true);
  const red = snapshot({ ...owned, checks: [{ name: 'test', state: 'failure' }] });
  assert.equal(buildReport([{ pr: pr(1), snapshot: red }], new Map(), settings, now, 'alice')[0]!.readyForOwner, false);
  const proof = { ...settings, mergePolicy: { ...mergePolicy, requireProof: '\\.gif' } };
  assert.equal(buildReport([{ pr: pr(1), snapshot: owned }], new Map(), proof, now, 'alice')[0]!.readyForOwner, false);
  const plain = snapshot({ ...owned, files: ['README.md'], changes: { additions: 1, deletions: 0, files: 1 } });
  assert.equal(buildReport([{ pr: pr(1), snapshot: plain }], new Map(), settings, now, 'alice')[0]!.needsOwner, null);
});

test('a pull request named on the command line takes its title from the read', () => {
  const named = { ...pr(1), title: '' };
  const [first] = buildReport(
    [{ pr: named, snapshot: snapshot({ title: 'feat: from the read' }) }],
    new Map(),
    DEFAULT_SETTINGS,
    now,
  );
  assert.equal(first!.title, 'feat: from the read');
});

test('with "drafts": "show", a draft keeps its row with the state draft, and the state it would have', () => {
  const settings = { ...DEFAULT_SETTINGS, drafts: 'show' as const };
  const green = snapshot({
    status: 'draft',
    checks: [{ name: 'test', state: 'success' }],
    reviews: [{ user: { login: 'alice' }, commit_id: 'abc123', submitted_at: ago(5), state: 'APPROVED', body: '' }],
  });
  const [shown] = buildReport([{ pr: pr(1), snapshot: green }], new Map(), settings, now);
  assert.equal(shown!.state, 'draft');
  assert.equal(shown!.isDraft, true);
  assert.equal(shown!.draftState, 'ready to merge');
  assert.equal(shown!.checks.passed, 1);
  assert.equal(shown!.reviewers[0]!.mark, 'approved');
  const [hidden] = buildReport([{ pr: pr(1), snapshot: green }], new Map(), DEFAULT_SETTINGS, now);
  assert.equal(hidden!.state, 'draft');
  assert.equal(hidden!.draftState, null);
  assert.equal(hidden!.checks.passed, 0);
});
