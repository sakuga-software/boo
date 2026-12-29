import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { render } from 'ink-testing-library';
import { App, type GitHub } from './app.js';
import type { MergeMethod, PullRequest, PullRequestSnapshot } from './github.js';
import type { LocalSession, Owner } from './sessions.js';
import { DEFAULT_SETTINGS, type Settings } from './settings.js';

const now = Date.now();
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

const pr = (number: number, title = `feat: change ${number}`): PullRequest => ({
  repo: 'acme/web',
  number,
  title,
  url: `https://github.com/acme/web/pull/${number}`,
});

const snapshot = (patch: Partial<PullRequestSnapshot> = {}): PullRequestSnapshot => ({
  status: 'open',
  head: 'abc123',
  branch: 'feat-a',
  fork: false,
  base: 'main',
  defaultBranch: 'main',
  author: 'me',
  mergeState: 'clean',
  reviews: [],
  comments: [],
  checks: [],
  requested: [],
  headAt: ago(1),
  ...patch,
});

const approved = (patch: Partial<PullRequestSnapshot> = {}) =>
  snapshot({
    reviews: [{ user: { login: 'alice' }, commit_id: 'abc123', submitted_at: ago(5), state: 'APPROVED' }],
    checks: [{ name: 'test', state: 'success' }],
    ...patch,
  });

interface Fake {
  gitHub: GitHub;
  merges: { pr: PullRequest; head: string; method: MergeMethod | undefined }[];
}

function fakeGitHub(snapshots: Map<number, PullRequestSnapshot | Error>, extra: Partial<GitHub> = {}): Fake {
  const merges: Fake['merges'] = [];
  const gitHub: GitHub = {
    listPullRequests: async () => [...snapshots.keys()].map((number) => pr(number)),
    fetchPullRequest: async (target) => {
      const found = snapshots.get(target.number);
      if (!found || found instanceof Error) throw found ?? new Error('not found');
      return found;
    },
    requestReview: async () => 'https://github.com/acme/web/pull/1#comment',
    openInBrowser: async () => {},
    mergeMethods: async () => ['squash', 'merge', 'rebase'],
    mergePullRequest: async (target, head, method) => {
      merges.push({ pr: target, head, method });
      snapshots.set(target.number, snapshot({ status: 'merged' }));
    },
    ...extra,
  };
  return { gitHub, merges };
}

function start(
  gitHub: GitHub,
  settings: Settings = DEFAULT_SETTINGS,
  owners = new Map<string, Owner>(),
  repos?: string[],
) {
  return render(
    <App
      options={{
        org: 'acme',
        authors: ['@me'],
        ...(repos && { repos }),
        watch: true,
        dryRun: false,
        interactive: true,
      }}
      gitHub={gitHub}
      sessions={{ readOwners: async () => owners, send: async () => {} }}
      settings={settings}
      saveSettings={async () => {}}
    />,
  );
}

type Rendered = ReturnType<typeof start>;

function resize(app: Rendered, columns: number) {
  Object.defineProperty(app.stdout, 'columns', { value: columns, configurable: true });
  app.stdout.emit('resize');
}

async function frameWith(app: Rendered, text: string, timeoutMs = 2_000): Promise<string> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const frame = app.lastFrame() ?? '';
    if (frame.includes(text)) return frame;
    await sleep(10);
  }
  assert.fail(`No frame shows "${text}". The last frame:\n${app.lastFrame()}`);
}

async function frameWithout(app: Rendered, text: string, timeoutMs = 2_000): Promise<string> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const frame = app.lastFrame() ?? '';
    if (!frame.includes(text)) return frame;
    await sleep(10);
  }
  assert.fail(`Each frame shows "${text}". The last frame:\n${app.lastFrame()}`);
}

async function press(app: Rendered, ...keys: string[]) {
  for (const key of keys) {
    app.stdin.write(key);
    await sleep(20);
  }
}

test('each pull request takes one row with its state, and the footer counts the states', async (t) => {
  const { gitHub } = fakeGitHub(
    new Map([
      [1, snapshot({ checks: [{ name: 'test', state: 'failure' }] })],
      [2, approved()],
    ]),
  );
  const app = start(gitHub);
  t.after(() => app.unmount());
  const frame = await frameWith(app, 'ready to merge');
  assert.match(frame, /checks failing\s+web#1\s+feat: change 1/);
  assert.match(frame, /ready to merge\s+web#2\s+feat: change 2/);
  assert.match(frame, /1 ready · 1 failing/);
});

test('a row counts its checks that fail, run and wait on its total, and the footer adds up all the rows', async (t) => {
  const { gitHub } = fakeGitHub(
    new Map([
      [
        1,
        snapshot({
          checks: [
            { name: 'test', state: 'failure' },
            { name: 'lint', state: 'pending' },
            { name: 'build', state: 'pending', queued: true },
            { name: 'e2e', state: 'pending', queued: true },
            { name: 'types', state: 'success' },
          ],
        }),
      ],
      [2, snapshot({ checks: [{ name: 'CI', state: 'pending', workflow: 'CI', run: 3, wholeRun: true }] })],
      [3, approved()],
    ]),
  );
  const app = start(gitHub);
  t.after(() => app.unmount());
  const frame = await frameWith(app, 'ready to merge');
  assert.match(frame, /web#1.*✖ 1 ◌ 1 ⧗ 2 ✔ 1 \/ 5/);
  assert.match(frame, /web#2.*⧗ 1 \/ 1/);
  assert.match(frame, /1 ready · 1 failing · 1 awaiting +CI ◌ 1 running · ⧗ 3 waiting · ✖ 1 failing \/ 7$/m);
  resize(app, 132);
  await frameWith(app, '✖ 1 failing / 7');
  assert.doesNotMatch(app.lastFrame() ?? '', /passed/);
  resize(app, 133);
  await frameWith(app, 'CI ◌ 1 running · ⧗ 3 waiting · ✖ 1 failing · ✔ 2 passed / 7');
});

test('s sorts the list by name, repository, status and creation, then by update again, and saves the order', async (t) => {
  const listed: PullRequest[] = [
    { ...pr(1, 'fix: b'), repo: 'acme/web', createdAt: ago(30) },
    { ...pr(2, 'chore: c'), repo: 'acme/api', createdAt: ago(10) },
    { ...pr(3, 'feat: a'), repo: 'acme/web', createdAt: ago(20) },
  ];
  const { gitHub } = fakeGitHub(
    new Map([
      [1, approved()],
      [2, snapshot()],
      [3, snapshot({ checks: [{ name: 'test', state: 'failure' }] })],
    ]),
    { listPullRequests: async () => listed },
  );
  const saved: Settings[] = [];
  const app = render(
    <App
      options={{ org: 'acme', authors: ['@me'], watch: true, dryRun: false, interactive: true }}
      gitHub={gitHub}
      sessions={{ readOwners: async () => new Map(), send: async () => {} }}
      settings={DEFAULT_SETTINGS}
      saveSettings={async (next) => void saved.push(next)}
    />,
  );
  t.after(() => app.unmount());
  const order = () => [...(app.lastFrame() ?? '').matchAll(/(?:web|api)#(\d)/g)].map((match) => match[1]).join('');
  await frameWith(app, 'checks failing');
  assert.equal(order(), '123');
  const steps: [string, string][] = [
    ['sort: name', '231'],
    ['sort: repo', '231'],
    ['sort: status', '312'],
    ['sort: created', '231'],
    ['sort: updated', '123'],
  ];
  for (const [label, expected] of steps) {
    await press(app, 's');
    await frameWith(app, label);
    assert.equal(order(), expected, label);
  }
  assert.deepEqual(
    saved.map((settings) => settings.sort),
    ['title', 'repo', 'status', 'created', undefined],
  );
});

test('p pins the selected pull request at the top for every sort, p again unpins it, and a merge unpins it', async (t) => {
  const snapshots = new Map<number, PullRequestSnapshot | Error>([
    [1, snapshot()],
    [2, snapshot()],
    [3, snapshot()],
  ]);
  const { gitHub } = fakeGitHub(snapshots);
  const saved: Settings[] = [];
  const app = render(
    <App
      options={{ org: 'acme', authors: ['@me'], watch: true, dryRun: false, interactive: true }}
      gitHub={gitHub}
      sessions={{ readOwners: async () => new Map(), send: async () => {} }}
      settings={{ ...DEFAULT_SETTINGS, hideMerged: false }}
      saveSettings={async (next) => void saved.push(next)}
    />,
  );
  t.after(() => app.unmount());
  const order = () => [...(app.lastFrame() ?? '').matchAll(/web#(\d) +feat/g)].map((match) => match[1]).join('');
  await frameWith(app, 'web#3');
  await press(app, 'j', 'j', 'p');
  await frameWith(app, 'Pinned acme/web#3.');
  assert.equal(order(), '312');
  assert.match(app.lastFrame() ?? '', /★ web#3/);
  assert.match(app.lastFrame() ?? '', /p unpin/);
  await press(app, 's');
  await frameWith(app, 'sort: name');
  assert.equal(order(), '312');
  await press(app, 's', 's', 's', 's');
  await frameWith(app, 'sort: updated');
  await press(app, 'p');
  await frameWith(app, 'Unpinned acme/web#3.');
  assert.equal(order(), '123');
  await press(app, 'p');
  await frameWith(app, 'Pinned acme/web#3.');
  snapshots.set(3, snapshot({ status: 'merged' }));
  await press(app, 'r');
  await frameWith(app, 'merged');
  await frameWithout(app, '★');
  assert.equal(saved.at(-1)?.pinned, undefined);
});

test('/ filters the list as the user types, enter keeps the filter, and esc clears it', async (t) => {
  const { gitHub } = fakeGitHub(
    new Map([
      [1, approved()],
      [2, snapshot({ checks: [{ name: 'test', state: 'failure' }] })],
      [3, snapshot()],
    ]),
  );
  const app = start(gitHub);
  t.after(() => app.unmount());
  const rowsOf = () => [...(app.lastFrame() ?? '').matchAll(/web#(\d)/g)].map((match) => match[1]).join('');
  await frameWith(app, 'checks failing');
  await press(app, '/', 'm', '\u007F', 'f', 'a', 'i', 'l');
  await frameWith(app, '/ fail');
  assert.doesNotMatch(app.lastFrame() ?? '', /Merge acme/);
  assert.equal(rowsOf(), '2');
  assert.match(app.lastFrame() ?? '', /1\/3 · words of the title/);
  await press(app, '\r');
  await frameWith(app, 'fail · 1/3');
  assert.equal(rowsOf(), '2');
  await press(app, '/', ' ', '3');
  await frameWith(app, '0/3');
  assert.match(app.lastFrame() ?? '', /No pull request matches "fail 3"/);
  await press(
    app,
    '\u007F',
    '\u007F',
    '\u007F',
    '\u007F',
    '\u007F',
    '\u007F',
    'c',
    'h',
    'a',
    'n',
    'g',
    'e',
    ' ',
    '3',
    '\r',
  );
  await frameWith(app, 'change 3 · 1/3');
  assert.equal(rowsOf(), '3');
  app.stdin.write('\u001B');
  await frameWith(app, '/ filter');
  assert.equal(rowsOf(), '123');
});

function startSnooze(settings: Settings = DEFAULT_SETTINGS) {
  const { gitHub } = fakeGitHub(
    new Map([
      [1, snapshot()],
      [2, snapshot()],
      [3, snapshot()],
    ]),
  );
  const saved: Settings[] = [];
  const app = render(
    <App
      options={{ org: 'acme', authors: ['@me'], watch: true, dryRun: false, interactive: true }}
      gitHub={gitHub}
      sessions={{ readOwners: async () => new Map(), send: async () => {} }}
      settings={settings}
      saveSettings={async (next) => void saved.push(next)}
    />,
  );
  const order = () => [...(app.lastFrame() ?? '').matchAll(/web#(\d) +feat/g)].map((match) => match[1]).join('');
  const minutesLeft = (key: string) => {
    const until = saved.at(-1)?.snoozed?.[key];
    return until && Math.round((Date.parse(until) - Date.now()) / 60_000);
  };
  return { app, saved, order, minutesLeft };
}

test('z hides the pull request for 1 h, h shows it with its time, and z wakes it', async (t) => {
  const { app, order, minutesLeft, saved } = startSnooze();
  t.after(() => app.unmount());
  await frameWith(app, '3 awaiting');
  assert.match(app.lastFrame() ?? '', /z snooze .*a agent {2}, /, 'the bar fits in 100 columns');
  await press(app, 'z');
  const frame = await frameWith(app, 'Snoozed acme/web#1 until');
  assert.equal(order(), '23');
  assert.equal(minutesLeft('acme/web#1'), 60);
  assert.match(frame, /2 awaiting · 1 snoozed/);
  assert.match(frame, /h show 1 hidden/);
  await press(app, 'h', 'k', 'k');
  await frameWith(app, '⏾ ');
  assert.equal(order(), '123');
  await press(app, 'z');
  await frameWith(app, 'acme/web#1 is not snoozed.');
  assert.equal(saved.at(-1)?.snoozed, undefined);
});

test('ctrl+z chooses the snooze: ← → change the option, ↑ ↓ the amount, enter snoozes and esc cancels', async (t) => {
  const { app, order, minutesLeft, saved } = startSnooze();
  t.after(() => app.unmount());
  const [ctrlZ, up, down, right, left] = ['\u001A', '\u001B[A', '\u001B[B', '\u001B[C', '\u001B[D'];
  await frameWith(app, '3 awaiting');
  await press(app, ctrlZ!);
  await frameWith(app, 'Snooze web#1   30 min   1 h   tomorrow   Monday');
  assert.match(app.lastFrame() ?? '', /⏎ snooze {2}esc cancel/);
  await press(app, up!, up!, up!, down!, 'z', 'q');
  await frameWith(app, ' 3 h ');
  assert.equal(order(), '123');
  await press(app, '\r');
  await frameWith(app, 'Snoozed acme/web#1 until');
  assert.equal(minutesLeft('acme/web#1'), 180);
  assert.equal(order(), '23');
  const count = saved.length;
  await press(app, ctrlZ!, left!, up!);
  await frameWith(app, 'Snooze web#2   35 min ');
  app.stdin.write('\u001B');
  await frameWith(app, 'z snooze');
  assert.equal(saved.length, count);
  await press(app, ctrlZ!, right!, up!);
  await frameWith(app, ' in 2 days ');
});

test('a snoozed pull request comes back at its time', async (t) => {
  const { app, order, saved } = startSnooze({
    ...DEFAULT_SETTINGS,
    snoozed: { 'acme/web#2': new Date(Date.now() + 1_500).toISOString() },
  });
  t.after(() => app.unmount());
  await frameWith(app, '1 snoozed');
  assert.equal(order(), '13');
  await frameWith(app, 'Back from the snooze: acme/web#2.', 4_000);
  assert.equal(order(), '123');
  assert.equal(saved.at(-1)?.snoozed, undefined);
});

test('e unfolds the selected row with its failing checks, and e again folds it', async (t) => {
  const { gitHub } = fakeGitHub(new Map([[1, snapshot({ checks: [{ name: 'Migrations', state: 'failure' }] })]]));
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, 'checks failing');
  await press(app, 'e');
  await frameWith(app, '✖ Migrations');
  await press(app, 'e');
  await sleep(50);
  assert.doesNotMatch(app.lastFrame() ?? '', /Migrations/);
});

test('m asks before a merge, n cancels it, and y merges the head that the question showed', async (t) => {
  const { gitHub, merges } = fakeGitHub(new Map([[1, approved()]]));
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, 'ready to merge');

  await press(app, 'm');
  await frameWith(app, 'Merge acme/web#1?');
  await press(app, 'n');
  await sleep(50);
  assert.doesNotMatch(app.lastFrame() ?? '', /Merge acme\/web#1\?/);
  assert.deepEqual(merges, []);

  await press(app, 'm');
  await frameWith(app, 'Merge acme/web#1?');
  await press(app, 'y');
  await frameWith(app, 'Merged acme/web#1.');
  assert.deepEqual(
    merges.map(({ pr: { number }, head }) => ({ number, head })),
    [{ number: 1, head: 'abc123' }],
  );
});

test('the merge question shows the methods of the repository, and the arrows pick one', async (t) => {
  const { gitHub, merges } = fakeGitHub(new Map([[1, approved()]]));
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, 'ready to merge');
  await press(app, 'm');
  await frameWith(app, 'Merge acme/web#1?  ←→  squash   merge   rebase   y / ⏎ yes  n / esc no');
  await press(app, '\u001B[C', '\u001B[B', '\u001B[C', '\u001B[D', 'y');
  await frameWith(app, 'Merged acme/web#1.');
  assert.deepEqual(
    merges.map(({ method }) => method),
    ['merge'],
  );
});

test('a merge works before boo knows the methods, and a repository with one method shows no arrows', async (t) => {
  const { gitHub, merges } = fakeGitHub(
    new Map([
      [1, approved()],
      [2, approved()],
    ]),
    { mergeMethods: async (repo) => (merges.length === 0 ? Promise.reject(new Error(repo)) : ['rebase']) },
  );
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, '2 ready');
  await press(app, 'm');
  await frameWith(app, 'method not read');
  await press(app, 'y');
  await frameWith(app, 'Merged acme/web#1.');
  await press(app, 'm');
  await frameWith(app, 'Merge acme/web#2?   rebase   y / ⏎ yes');
  await press(app, 'y');
  await frameWith(app, 'Merged acme/web#2.');
  assert.deepEqual(
    merges.map(({ method }) => method),
    [undefined, 'rebase'],
  );
});

test('a pull request that misses the merge policy is approved, not ready, and m refuses to merge it', async (t) => {
  const { gitHub, merges } = fakeGitHub(new Map([[1, approved({ body: 'No recording.' })]]));
  const app = start(gitHub, { ...DEFAULT_SETTINGS, mergePolicy: { requireProof: '\\.gif' } });
  t.after(() => app.unmount());
  const frame = await frameWith(app, 'approved');
  assert.doesNotMatch(frame, /ready to merge/);
  await press(app, 'm');
  await frameWith(app, 'Cannot merge acme/web#1, it misses the merge policy: no proof.');
  assert.deepEqual(merges, []);
});

test('a red pull request with no session and an old head commit is stalled', async (t) => {
  const { gitHub } = fakeGitHub(
    new Map([[1, snapshot({ headAt: ago(120), checks: [{ name: 'test', state: 'failure' }] })]]),
  );
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, 'zZ');
  await press(app, 'e');
  await frameWith(app, 'stalled: no session works on it');
});

test('an unfolded merged pull request says who merged it', async (t) => {
  const { gitHub } = fakeGitHub(new Map([[1, snapshot({ status: 'merged', mergedBy: 'octocat', mergedAt: ago(3) })]]));
  const app = start(gitHub, { ...DEFAULT_SETTINGS, hideMerged: false });
  t.after(() => app.unmount());
  await frameWith(app, 'merged');
  await press(app, 'e');
  await frameWith(app, 'by octocat · 3 min ago');
});

test('a pull request that GitHub moved after its parent merged asks for a rebase', async (t) => {
  const { gitHub } = fakeGitHub(new Map([[1, approved({ restack: { oldBase: 'feat-0', at: ago(5) } })]]));
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, 'parent merged · rebase');
  await press(app, 'e');
  await frameWith(app, 'rebase on main: its parent on feat-0 merged');
});

test('a pull request that GitHub does not answer keeps its row, with the error, and the footer counts it', async (t) => {
  const { gitHub } = fakeGitHub(new Map([[1, new Error('HTTP 502')]]));
  const app = start(gitHub);
  t.after(() => app.unmount());
  const frame = await frameWith(app, '1 error');
  assert.doesNotMatch(frame, /Nothing to show/);
  await press(app, 'e');
  await frameWith(app, 'HTTP 502');
});

test('a read that fails after a good read counts as an error, not as its old state', async (t) => {
  const snapshots = new Map<number, PullRequestSnapshot | Error>([[1, approved()]]);
  const { gitHub } = fakeGitHub(snapshots);
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, ' 1 ready ');
  snapshots.set(1, new Error('HTTP 502'));
  await press(app, 'r');
  const frame = await frameWith(app, '1 error');
  assert.doesNotMatch(frame, / 1 ready /);
});

test('the header and the empty list name the watched repositories, and the search gets them', async (t) => {
  const searches: (string[] | undefined)[] = [];
  const { gitHub } = fakeGitHub(new Map(), {
    listPullRequests: async ({ repos }) => {
      searches.push(repos);
      return [];
    },
  });
  const app = start(gitHub, DEFAULT_SETTINGS, new Map(), ['acme/web', 'other/api']);
  t.after(() => app.unmount());
  const frame = await frameWith(app, 'No open pull request by @me in acme/web, other/api.');
  assert.match(frame, /@me · acme\/web, other\/api/);
  assert.deepEqual(searches[0], ['acme/web', 'other/api']);
});

test('low GraphQL points slow the refresh down, and the header says so', async (t) => {
  const { gitHub } = fakeGitHub(new Map([[1, approved()]]), {
    readRateLimit: async () => ({ limit: 5_000, remaining: 100, resetAt: new Date(now + 3_600_000).toISOString() }),
  });
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, 'GraphQL 100/5000 left, refresh every 5 min');
});

test('a read that GitHub refuses for a rate limit keeps the last state of the row, and the header says until when', async (t) => {
  const until = new Date(now + 30 * 60_000).toISOString();
  const { gitHub } = fakeGitHub(new Map([[1, approved({ stale: { at: ago(10), until } })]]), {
    readRateLimit: async () => ({ limit: 5_000, remaining: 0, resetAt: until }),
  });
  const app = start(gitHub);
  t.after(() => app.unmount());
  const frame = await frameWith(app, '1 stale');
  assert.match(frame, /GitHub refuses the GraphQL queries until/);
  assert.match(frame, /ready to merge/);
  assert.doesNotMatch(frame, /error/);
});

test('a merge whose next read GitHub refuses says that the new status could not be read', async (t) => {
  const snapshots = new Map<number, PullRequestSnapshot | Error>([[1, approved()]]);
  const { gitHub } = fakeGitHub(snapshots, {
    mergePullRequest: async () => {
      snapshots.set(1, approved({ stale: { at: ago(0), until: new Date(now + 60_000).toISOString() } }));
    },
  });
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, 'ready to merge');
  await press(app, 'm');
  await frameWith(app, 'Merge acme/web#1?');
  await press(app, 'y');
  await frameWith(app, 'GitHub accepted the merge of acme/web#1');
});

test('the watch reads again just after GitHub answers, and the header and the row clear at once', async (t) => {
  const back = Date.now() + 1_000;
  const refused = () => Date.now() < back;
  const { gitHub } = fakeGitHub(new Map(), {
    listPullRequests: async () => [pr(1)],
    fetchPullRequest: async () =>
      refused() ? approved({ stale: { at: ago(10), until: new Date(back).toISOString() } }) : approved(),
    readRateLimit: async () =>
      refused() ? { limit: 5_000, remaining: 0, resetAt: new Date(back).toISOString() } : undefined,
  });
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, '1 stale');
  assert.match(app.lastFrame() ?? '', /GitHub refuses the GraphQL queries until/);
  const end = Date.now() + 6_000;
  while (Date.now() < end && /stale|refuses/.test(app.lastFrame() ?? '')) await sleep(20);
  await sleep(100);
  assert.doesNotMatch(app.lastFrame() ?? '', /stale|refuses|GraphQL \d+\/\d+ left/);
  assert.match(app.lastFrame() ?? '', /1 ready\b/);
});

test('a watch whose first list GitHub refuses waits, and lists again after GitHub answers', async (t) => {
  const back = Date.now() + 1_000;
  const refused = () => Date.now() < back;
  const { gitHub } = fakeGitHub(new Map([[1, approved()]]), {
    listPullRequests: async () => {
      if (refused()) throw new Error('GraphQL: API rate limit already exceeded for user ID 1.');
      return [pr(1)];
    },
    readRateLimit: async () =>
      refused() ? { limit: 5_000, remaining: 0, resetAt: new Date(back).toISOString() } : undefined,
  });
  const app = start(gitHub);
  t.after(() => app.unmount());
  const frame = await frameWith(app, 'Could not list the pull requests: GraphQL: API rate limit already exceeded');
  assert.doesNotMatch(frame, /✖|Searching pull requests/);
  await frameWith(app, ' 1 ready ', 6_000);
  assert.doesNotMatch(app.lastFrame() ?? '', /Could not list|list refresh failed/);
});

test('a watch whose first list fails for another reason than a rate limit stops with the error', async (t) => {
  const { gitHub } = fakeGitHub(new Map(), {
    listPullRequests: async () => {
      throw new Error("Could not resolve to an Organization with the login of 'acme'.");
    },
  });
  const app = start(gitHub);
  t.after(() => app.unmount());
  // The app clears its screen when it stops, so the error is in an earlier frame.
  const fatal = "✖ Could not resolve to an Organization with the login of 'acme'.";
  const end = Date.now() + 2_000;
  while (Date.now() < end && !app.frames.some((frame) => frame.includes(fatal))) await sleep(10);
  assert.ok(app.frames.some((frame) => frame.includes(fatal)));
  assert.ok(!app.frames.some((frame) => frame.includes('Could not list the pull requests')));
});

test('m refuses to merge a stale pull request: its approval can be old', async (t) => {
  const until = new Date(now + 30 * 60_000).toISOString();
  const { gitHub, merges } = fakeGitHub(new Map([[1, approved({ stale: { at: ago(10), until } })]]), {
    readRateLimit: async () => ({ limit: 5_000, remaining: 0, resetAt: until }),
  });
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, '1 stale');
  await press(app, 'm');
  await frameWith(app, 'Cannot merge acme/web#1: its state is from');
  assert.doesNotMatch(app.lastFrame() ?? '', /Merge acme\/web#1\?/);
  assert.deepEqual(merges, []);
});

function startMessage(status: string, send: (text: string) => Promise<void>) {
  const session: LocalSession = {
    pid: 1,
    sessionId: 's1',
    name: 'search',
    status,
    cwd: '/work',
    socket: '/tmp/s.sock',
  };
  const { gitHub } = fakeGitHub(new Map([[1, approved()]]));
  return render(
    <App
      options={{ org: 'acme', authors: ['@me'], watch: true, dryRun: false, interactive: true }}
      gitHub={gitHub}
      sessions={{
        readOwners: async () => new Map([['acme/web#1', { session, linkedAt: new Date(now) }]]),
        send: async (_, text) => send(text),
      }}
      settings={DEFAULT_SETTINGS}
      saveSettings={async () => {}}
    />,
  );
}

test('a a types a message to the local session: letters run no command, a paste keeps its lines, enter sends', async (t) => {
  const sent: string[] = [];
  const app = startMessage('waiting', async (text) => void sent.push(text));
  t.after(() => app.unmount());
  await frameWith(app, '✻ search');
  await press(app, 'a', 'a');
  await frameWith(app, '→ search · web#1:');
  assert.match(app.lastFrame() ?? '', /search waits for an answer/);
  await press(app, '\r', 'm', 'q', 'x', '\u007F', ' ', '\u001B[D', '\u001B[200~one\r\ntwo\u0007\r\u001B[201~', 'é');
  await frameWith(app, 'web#1: mq one↵two↵é');
  assert.deepEqual(sent, []);
  await press(app, '\r');
  await frameWith(app, 'Sent the message to search for acme/web#1.');
  assert.deepEqual(sent, ['About https://github.com/acme/web/pull/1:\n\nmq one\ntwo\né']);
});

test('fast text with enter in one chunk sends, and a paste as plain keys keeps its lines', async (t) => {
  const sent: string[] = [];
  const app = startMessage('idle', async (text) => void sent.push(text.split('\n\n')[1]!));
  t.after(() => app.unmount());
  await frameWith(app, '✻ search');
  await press(app, 'a', 'a', 'one\rtwo', ' hi\r');
  await frameWith(app, 'Sent the message to search');
  assert.deepEqual(sent, ['one\ntwo hi']);
});

test('a message that fails comes back at the next try, and esc sends nothing', async (t) => {
  let tries = 0;
  const app = startMessage('idle', async () => {
    tries += 1;
    if (tries === 1) throw new Error('no inbox key');
  });
  t.after(() => app.unmount());
  await frameWith(app, '✻ search');
  await press(app, 'a', 'a', 'hello', '\r');
  await frameWith(app, 'Could not send to search: no inbox key.');
  await press(app, 'a');
  await frameWith(app, 'web#1: hello');
  app.stdin.write('\u001B');
  await frameWith(app, 'Cancelled.');
  assert.equal(tries, 1);
  await press(app, 'a', '\r');
  await frameWith(app, 'Sent the message to search');
  await press(app, 'a');
  await frameWith(app, '→ search · web#1: ');
  assert.doesNotMatch(app.lastFrame() ?? '', /hello/);
});

test('two pull requests of two sub-agents of one session show the two sub-agents', async (t) => {
  const { gitHub } = fakeGitHub(
    new Map([
      [1, snapshot()],
      [2, snapshot()],
    ]),
  );
  const session: LocalSession = {
    pid: 1,
    sessionId: 's1',
    name: 'orchestra',
    status: 'idle',
    cwd: '/work',
    socket: '/tmp/s.sock',
  };
  const linkedAt = new Date(now);
  const app = start(
    gitHub,
    DEFAULT_SETTINGS,
    new Map([
      [
        'acme/web#1',
        { session, linkedAt, subAgent: { id: 'a1', description: 'Fix the search filter of the list', state: 'done' } },
      ],
      ['acme/web#2', { session, linkedAt, subAgent: { id: 'a2', state: 'failed', error: 'rate limit' } }],
    ]),
  );
  t.after(() => app.unmount());
  const frame = await frameWith(app, 'orchestra › a2');
  assert.match(frame, /web#1 .*orchestra › Fix the search filter o…/);
  assert.match(frame, /web#2 .*orchestra › a2 ✖/);
  await press(app, 'e');
  await frameWith(app, 'session orchestra › sub-agent Fix the search');
  await frameWith(app, '/work · session idle');
  await press(app, 'e', '\u001B[B', 'e');
  await frameWith(app, 'session orchestra › sub-agent a2 · failed: rat');
});

test('the form of a new bot shows the hint of the field on the line above the field', async (t) => {
  const { gitHub } = fakeGitHub(new Map([[1, approved()]]));
  const app = start(gitHub);
  t.after(() => app.unmount());
  await frameWith(app, 'ready to merge');
  await press(app, ',', ...Array<string>(20).fill('j'), '\r');
  const lines = (await frameWith(app, 'New bot 1/5')).split('\n');
  const field = lines.findIndex((line) => line.includes('New bot 1/5 · Name:'));
  assert.match(lines[field - 1]!, /^\s+as the bar shows it, for example Sourcery\s*$/);
  assert.equal(lines.filter((line) => line.includes('for example Sourcery')).length, 1);
  assert.match(app.lastFrame() ?? '', /next · esc cancel/);
});
