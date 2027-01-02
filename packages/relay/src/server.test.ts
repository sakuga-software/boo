import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { GitHubError, type GitHubApi, type Tokens } from './github.js';
import { expoPush } from './push.js';
import { createRelay, type RelayOptions } from './server.js';
import { SessionStore } from './sessions.js';
import { Reports } from './reports.js';
import { StateStore } from './state-store.js';
import { Tracker } from './tracker.js';

const SECRET = 'webhook secret';

interface FakeGitHub extends GitHubApi {
  /** The repositories of each user token. */
  repos: Map<string, string[]>;
  repoReads: number;
  refreshes: string[];
  /** The repository of the head branch of a pull request: another one is a fork. */
  headRepo: string | null;
  /** The merges that GitHub did: the token, the pull request, the method and the sha. */
  merges: string[];
  deletes: string[];
  /** The error of the next read of the files. */
  filesRefusal?: GitHubError;
  /** The error of the next merge, if GitHub refuses it. */
  mergeRefusal?: GitHubError;
  deleteFails: boolean;
  /** The right of the user to push. An error: GitHub does not give it. */
  write: boolean | GitHubError;
  /** The head that GitHub has now. */
  head: string;
  /** The writes of the actions of the phone. */
  writes: string[];
  /** The error of the next writes, one for each. Undefined: the write works. */
  writeRefusals: (Error | undefined)[];
}

const USERS = new Map([
  ['ghu_alice', { id: 1, login: 'alice' }],
  ['ghu_bob', { id: 2, login: 'bob' }],
]);

/** The fake gives `ghu_alice_2` after a refresh of the token of alice. */
const userOf = (token: string) => token.replace(/_2$/, '');

function fakeGitHub(): FakeGitHub {
  const write = async (line: string) => {
    const refusal = fake.writeRefusals.shift();
    if (refusal) throw refusal;
    fake.writes.push(line);
  };
  const fake: FakeGitHub = {
    repos: new Map([
      ['ghu_alice', ['acme/web']],
      ['ghu_bob', ['acme/secret']],
    ]),
    repoReads: 0,
    refreshes: [],
    checkToken: async (token) => USERS.get(userOf(token)),
    refresh: async (refreshToken): Promise<Tokens> => {
      // GitHub rotates the refresh token: a second use of the same one fails.
      const used = fake.refreshes.includes(refreshToken);
      fake.refreshes.push(refreshToken);
      // A real refresh takes time, so two requests can overlap.
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (refreshToken !== 'ghr_alice' || used) throw new GitHubError('bad refresh token', 401);
      return { accessToken: 'ghu_alice_2', refreshToken: 'ghr_alice_2', expiresAt: Date.now() + 8 * 3_600_000 };
    },
    installations: async (token) =>
      fake.repos.has(userOf(token))
        ? [
            {
              id: 9,
              account: 'acme',
              canMerge: true,
              canRerun: true,
              canAsk: true,
            },
          ]
        : [],
    repositories: async (token) => {
      fake.repoReads++;
      const repos = fake.repos.get(userOf(token));
      if (!repos) throw new GitHubError('Bad credentials', 401);
      return repos;
    },
    headRepo: 'acme/web',
    merges: [],
    deletes: [],
    deleteFails: false,
    pullHead: async (_token, repo, number) => ({
      ref: `feat/${number}`,
      repo: fake.headRepo ?? null,
      sha: fake.head,
      state: 'open',
    }),
    head: 'a'.repeat(40),
    write: true,
    writes: [],
    writeRefusals: [],
    canWrite: async () => {
      if (fake.write instanceof GitHubError) throw fake.write;
      return fake.write;
    },
    rerunFailedJobs: (token, repo, run) => write(`${token} rerun ${repo} ${run}`),
    requestReview: (token, repo, number, reviewer) => write(`${token} request ${repo}#${number} ${reviewer}`),
    comment: (token, repo, number, body) => write(`${token} comment ${repo}#${number} ${body}`),
    pullFiles: async () => {
      if (fake.filesRefusal) throw fake.filesRefusal;
      return {
        files: [
          { path: 'a.ts', status: 'modified', additions: 1, deletions: 0, patch: '@@ -1 +1,2 @@\n+b', cut: false },
        ],
        more: false,
      };
    },
    merge: async (token, repo, number, { method, sha }) => {
      const refusal = fake.mergeRefusal;
      fake.mergeRefusal = undefined;
      if (refusal) throw refusal;
      fake.merges.push(`${token} ${repo}#${number} ${method} ${sha}`);
      return 'm'.repeat(40);
    },
    deleteBranch: async (token, repo, branch) => {
      if (fake.deleteFails) throw new GitHubError('Reference does not exist', 422);
      fake.deletes.push(`${token} ${repo} ${branch}`);
    },
  };
  return fake;
}

async function startRelay(
  t: TestContext,
  gitHub = fakeGitHub(),
  extra: {
    accessTtlMs?: number;
    heartbeatMs?: number;
    now?: () => number;
    state?: { store: StateStore; tracker: Tracker; reports: Reports };
    push?: RelayOptions['push'];
  } = {},
) {
  const store = new SessionStore(join(await mkdtemp(join(tmpdir(), 'relay-')), 'sessions.json'), 'key');
  const relay = createRelay({
    gitHub,
    store,
    webhookSecret: SECRET,
    clientId: 'Iv1.abc',
    appSlug: 'boo-relay',
    ...extra,
  });
  const server: Server = createServer(relay.handle);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, gitHub, store, relay };
}

function deliver(base: string, type: string, payload: object, secret = SECRET) {
  const body = JSON.stringify(payload);
  return fetch(`${base}/webhooks`, {
    method: 'POST',
    headers: {
      'x-github-event': type,
      'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
    },
    body,
  });
}

async function login(base: string, accessToken: string, extra: object = {}): Promise<string> {
  const response = await fetch(`${base}/sessions`, { method: 'POST', body: JSON.stringify({ accessToken, ...extra }) });
  assert.equal(response.status, 201);
  return ((await response.json()) as { session: string }).session;
}

/** Opens the event stream and gives the events as they arrive. */
async function stream(t: TestContext, base: string, session: string, lastEventId?: string, path = '/events') {
  const abort = new AbortController();
  t.after(() => abort.abort());
  const response = await fetch(`${base}${path}`, {
    headers: { authorization: `Bearer ${session}`, ...(lastEventId && { 'last-event-id': lastEventId }) },
    signal: abort.signal,
  });
  const events: { id?: string; event: string; data: Record<string, unknown> }[] = [];
  let ended = false;
  if (response.ok && response.body) {
    void (async () => {
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
          buffer += decoder.decode(chunk, { stream: true });
          let end: number;
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const fields = Object.fromEntries(
              block
                .split('\n')
                .filter((line) => !line.startsWith(':'))
                .map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]),
            ) as Record<string, string>;
            if (fields.event)
              events.push({
                ...(fields.id && { id: fields.id }),
                event: fields.event,
                data: JSON.parse(fields.data ?? '{}'),
              });
          }
        }
      } catch {
        // The test aborted the stream.
      }
      ended = true;
    })();
  }
  const until = async (check: () => boolean, what: string) => {
    const end = Date.now() + 2_000;
    while (Date.now() < end && !check()) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.ok(check(), `No ${what}. Events: ${JSON.stringify(events)}`);
  };
  return { response, events, until, ended: () => ended };
}

test('the root gives the client id and the install URL, and the health check answers', async (t) => {
  const { base } = await startRelay(t);
  assert.deepEqual(await (await fetch(base)).json(), {
    name: 'boo-relay',
    clientId: 'Iv1.abc',
    installUrl: 'https://github.com/apps/boo-relay/installations/new',
  });
  assert.deepEqual(await (await fetch(`${base}/healthz`)).json(), { ok: true, streams: 0 });
  assert.equal((await fetch(`${base}/nowhere`)).status, 404);
});

test('a webhook with a wrong signature is refused, and relays nothing', async (t) => {
  const { base, relay } = await startRelay(t);
  const response = await deliver(base, 'pull_request', { number: 1, repository: { full_name: 'acme/web' } }, 'wrong');
  assert.equal(response.status, 401);
  const published = relay.hub.publish({ type: 'probe', repo: 'acme/web' });
  assert.match(published.id, /-1$/);
});

test('a session needs a token of the App, and a request needs a session', async (t) => {
  const { base } = await startRelay(t);
  assert.equal((await fetch(`${base}/sessions`, { method: 'POST', body: '{}' })).status, 400);
  assert.equal(
    (await fetch(`${base}/sessions`, { method: 'POST', body: JSON.stringify({ accessToken: 'ghp_other' }) })).status,
    401,
  );
  assert.equal((await fetch(`${base}/events`)).status, 401);
  assert.equal((await fetch(`${base}/events`, { headers: { authorization: 'Bearer nope' } })).status, 401);
  assert.equal((await fetch(`${base}/installations`)).status, 401);
});

test('a webhook reaches the streams that read its repository, and only those', async (t) => {
  const { base } = await startRelay(t);
  const alice = await stream(t, base, await login(base, 'ghu_alice'));
  const bob = await stream(t, base, await login(base, 'ghu_bob'));
  assert.equal(alice.response.headers.get('content-type'), 'text/event-stream');
  await alice.until(() => alice.events.some((event) => event.event === 'ready'), 'ready event');
  await bob.until(() => bob.events.some((event) => event.event === 'ready'), 'ready event');

  const response = await deliver(base, 'pull_request', {
    action: 'synchronize',
    number: 7,
    pull_request: { head: { sha: 'abc' } },
    repository: { full_name: 'ACME/Web' },
  });
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { relayed: 1 });
  await alice.until(() => alice.events.some((event) => event.event === 'change'), 'change for alice');
  assert.deepEqual(alice.events.find((event) => event.event === 'change')?.data, {
    type: 'pull_request',
    action: 'synchronize',
    repo: 'ACME/Web',
    number: 7,
    data: { pullRequest: { headSha: 'abc', requested: [] } },
    at: alice.events.find((event) => event.event === 'change')?.data.at,
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(bob.events.filter((event) => event.event === 'change').length, 0);
});

test('a stream that resumes gets the events that it missed, or a reset', async (t) => {
  const { base } = await startRelay(t);
  const session = await login(base, 'ghu_alice');
  const first = await stream(t, base, session);
  await first.until(() => first.events.some((event) => event.event === 'ready'), 'ready event');
  await deliver(base, 'pull_request', { number: 1, repository: { full_name: 'acme/web' } });
  await first.until(() => first.events.some((event) => event.event === 'change'), 'first change');
  const lastId = first.events.find((event) => event.event === 'change')!.id!;
  await deliver(base, 'issue_comment', {
    issue: { number: 2, pull_request: {} },
    repository: { full_name: 'acme/web' },
  });

  const resumed = await stream(t, base, session, lastId);
  await resumed.until(() => resumed.events.some((event) => event.event === 'change'), 'missed change');
  assert.deepEqual(
    resumed.events.filter((event) => event.event === 'change').map((event) => event.data.number),
    [2],
  );
  const reset = await stream(t, base, session, 'old-boot-1');
  await reset.until(() => reset.events.some((event) => event.event === 'reset'), 'reset event');
});

test('an installation event reads the access again: a new repository starts to flow', async (t) => {
  const { base, gitHub } = await startRelay(t);
  const alice = await stream(t, base, await login(base, 'ghu_alice'));
  await alice.until(() => alice.events.some((event) => event.event === 'ready'), 'ready event');
  gitHub.repos.set('ghu_alice', ['acme/web', 'acme/api']);
  await deliver(base, 'installation_repositories', { action: 'added', repository: undefined });
  await alice.until(() => gitHub.repoReads >= 2, 'second read of the access');
  await deliver(base, 'pull_request', { number: 3, repository: { full_name: 'acme/api' } });
  await alice.until(() => alice.events.some((event) => event.data.repo === 'acme/api'), 'change of the new repository');
});

test('after an access webhook, a removed repository sends nothing while the access is read again', async (t) => {
  const gitHub = fakeGitHub();
  const { base } = await startRelay(t, gitHub);
  const alice = await stream(t, base, await login(base, 'ghu_alice'));
  await alice.until(() => alice.events.some((event) => event.event === 'ready'), 'ready event');
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { repositories } = gitHub;
  gitHub.repositories = async (token) => {
    await held;
    gitHub.repos.set('ghu_alice', []);
    return repositories(token);
  };
  await deliver(base, 'installation_repositories', { action: 'removed' });
  await deliver(base, 'pull_request', { number: 1, repository: { full_name: 'acme/web' } });
  release();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await deliver(base, 'pull_request', { number: 2, repository: { full_name: 'acme/web' } });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(alice.events.filter((event) => event.event === 'change').length, 0);
});

test('a read that started before an access webhook reads again, so a removed repository stops', async (t) => {
  const gitHub = fakeGitHub();
  const { base } = await startRelay(t, gitHub);
  const alice = await stream(t, base, await login(base, 'ghu_alice'));
  await alice.until(() => alice.events.some((event) => event.event === 'ready'), 'ready event');
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { repositories } = gitHub;
  let reads = 0;
  gitHub.repositories = async (token) => {
    reads++;
    const list = await repositories(token);
    if (reads === 1) await held;
    return list;
  };
  // A first access webhook starts a read that gets the old list, then a second one removes the repository.
  await deliver(base, 'installation_repositories', { action: 'added' });
  await alice.until(() => reads === 1, 'read in progress');
  gitHub.repos.set('ghu_alice', []);
  await deliver(base, 'installation_repositories', { action: 'removed' });
  release();
  await alice.until(() => reads >= 2, 'second read');
  await new Promise((resolve) => setTimeout(resolve, 20));
  await deliver(base, 'pull_request', { number: 1, repository: { full_name: 'acme/web' } });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(alice.events.filter((event) => event.event === 'change').length, 0);
});

test('a session that ends by another route closes its streams at the next heartbeat', async (t) => {
  const { base, store, relay } = await startRelay(t, fakeGitHub(), { heartbeatMs: 20 });
  const session = await login(base, 'ghu_alice');
  const alice = await stream(t, base, session);
  await alice.until(() => alice.events.some((event) => event.event === 'ready'), 'ready event');
  await store.delete(store.byToken(session)!.id);
  await alice.until(() => alice.events.some((event) => event.event === 'expired'), 'expired event');
  await alice.until(() => relay.hub.size === 0, 'no subscriber left');
});

test('access webhooks that keep coming stop the reads after three, with no change sent', async (t) => {
  const gitHub = fakeGitHub();
  const { base } = await startRelay(t, gitHub);
  const session = await login(base, 'ghu_alice');
  const { repositories } = gitHub;
  let reads = 0;
  const original = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = original;
  });
  gitHub.repositories = async (token) => {
    reads++;
    // An endless loop of reads fails the test here instead of a hang.
    if (reads > 10) throw new GitHubError('too many reads', 502);
    // Each read sees one more access webhook before it ends.
    await deliver(base, 'installation_repositories', { action: 'added' });
    return repositories(token);
  };
  const alice = await stream(t, base, session);
  await alice.until(() => alice.events.some((event) => event.event === 'ready'), 'ready event');
  assert.equal(reads, 3);
  await deliver(base, 'pull_request', { number: 1, repository: { full_name: 'acme/web' } });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(alice.events.filter((event) => event.event === 'change').length, 0);
});

test('the access stays for its time: a second stream reads no GitHub', async (t) => {
  const { base, gitHub } = await startRelay(t);
  const session = await login(base, 'ghu_alice');
  const one = await stream(t, base, session);
  await one.until(() => one.events.some((event) => event.event === 'ready'), 'ready event');
  const two = await stream(t, base, session);
  await two.until(() => two.events.some((event) => event.event === 'ready'), 'ready event');
  assert.equal(gitHub.repoReads, 1);
});

test('an expired token is refreshed before a read, and kept for the next restart', async (t) => {
  const { base, gitHub, store } = await startRelay(t);
  const session = await login(base, 'ghu_alice', { refreshToken: 'ghr_alice', expiresIn: 60 });
  const response = await fetch(`${base}/installations`, { headers: { authorization: `Bearer ${session}` } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    installations: [{ id: 9, account: 'acme', canMerge: true, canRerun: true, canAsk: true }],
    installUrl: 'https://github.com/apps/boo-relay/installations/new',
  });
  assert.deepEqual(gitHub.refreshes, ['ghr_alice']);
  assert.equal(store.byToken(session)?.tokens.accessToken, 'ghu_alice_2');
});

test('two requests at the same time share one refresh, and the session stays', async (t) => {
  const { base, gitHub, store } = await startRelay(t);
  const session = await login(base, 'ghu_alice', { refreshToken: 'ghr_alice', expiresIn: 60 });
  const auth = { headers: { authorization: `Bearer ${session}` } };
  const answers = await Promise.all([fetch(`${base}/installations`, auth), fetch(`${base}/installations`, auth)]);
  assert.deepEqual(
    answers.map((answer) => answer.status),
    [200, 200],
  );
  assert.deepEqual(gitHub.refreshes, ['ghr_alice']);
  assert.equal(store.byToken(session)?.tokens.refreshToken, 'ghr_alice_2');
});

test('a refresh whose write fails still answers, with the new token kept in memory', async (t) => {
  const { base, store, gitHub } = await startRelay(t);
  const session = await login(base, 'ghu_alice', { refreshToken: 'ghr_alice', expiresIn: 60 });
  const logged: unknown[] = [];
  const original = console.error;
  console.error = (error: unknown) => logged.push(error);
  t.after(() => {
    console.error = original;
  });
  // The store changes its memory, then the write to the file fails.
  const update = store.update.bind(store);
  store.update = async (id, tokens) => {
    await update(id, tokens);
    throw new Error('EACCES');
  };
  const auth = { headers: { authorization: `Bearer ${session}` } };
  assert.equal((await fetch(`${base}/installations`, auth)).status, 200);
  assert.equal(logged.length, 1);
  assert.equal((await fetch(`${base}/installations`, auth)).status, 200);
  assert.deepEqual(gitHub.refreshes, ['ghr_alice']);
});

test('a token that cannot be refreshed, or that GitHub revoked, ends the session', async (t) => {
  const { base, gitHub } = await startRelay(t);
  const refused = await login(base, 'ghu_alice', { refreshToken: 'ghr_revoked', expiresIn: 60 });
  const response = await fetch(`${base}/events`, { headers: { authorization: `Bearer ${refused}` } });
  assert.equal(response.status, 401);
  assert.match(((await response.json()) as { error: string }).error, /run boo setup-webhooks again/);
  assert.equal((await fetch(`${base}/installations`, { headers: { authorization: `Bearer ${refused}` } })).status, 401);

  const revoked = await login(base, 'ghu_alice');
  gitHub.installations = async () => {
    throw new GitHubError('Bad credentials', 401);
  };
  assert.equal((await fetch(`${base}/installations`, { headers: { authorization: `Bearer ${revoked}` } })).status, 401);
  assert.equal((await fetch(`${base}/events`, { headers: { authorization: `Bearer ${revoked}` } })).status, 401);

  const noRefresh = await login(base, 'ghu_alice', { expiresIn: 60 });
  assert.equal(
    (await fetch(`${base}/installations`, { headers: { authorization: `Bearer ${noRefresh}` } })).status,
    401,
  );
});

test('a token that GitHub revoked during a stream closes the stream, and leaves no subscriber', async (t) => {
  const { base, gitHub, relay } = await startRelay(t, fakeGitHub(), { accessTtlMs: 0, heartbeatMs: 20 });
  const alice = await stream(t, base, await login(base, 'ghu_alice'));
  await alice.until(() => alice.events.some((event) => event.event === 'ready'), 'ready event');
  gitHub.repos.delete('ghu_alice');
  await alice.until(() => alice.events.some((event) => event.event === 'expired'), 'expired event');
  await alice.until(alice.ended, 'end of the stream');
  await alice.until(() => relay.hub.size === 0, 'no subscriber left');
  assert.deepEqual(await (await fetch(`${base}/healthz`)).json(), { ok: true, streams: 0 });
});

test('a failure of GitHub during a stream keeps the stream, and the relay logs it', async (t) => {
  const { base, gitHub, relay } = await startRelay(t, fakeGitHub(), { accessTtlMs: 0, heartbeatMs: 20 });
  const alice = await stream(t, base, await login(base, 'ghu_alice'));
  await alice.until(() => alice.events.some((event) => event.event === 'ready'), 'ready event');
  const logged: unknown[] = [];
  const original = console.error;
  console.error = (error: unknown) => logged.push(error);
  t.after(() => {
    console.error = original;
  });
  gitHub.repositories = async () => {
    throw new GitHubError('GitHub answered 502', 502);
  };
  await alice.until(() => logged.length > 0, 'logged failure');
  assert.equal(relay.hub.size, 1);
  assert.equal(alice.ended(), false);
});

test('while GitHub fails to give the access again, the old list works for twice its time, then nothing flows', async (t) => {
  let clock = 0;
  const { base, gitHub } = await startRelay(t, fakeGitHub(), { accessTtlMs: 1_000, heartbeatMs: 20, now: () => clock });
  const alice = await stream(t, base, await login(base, 'ghu_alice'));
  await alice.until(() => alice.events.some((event) => event.event === 'ready'), 'ready event');
  const original = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = original;
  });
  const { repositories } = gitHub;
  gitHub.repositories = async () => {
    throw new GitHubError('GitHub answered 502', 502);
  };
  const changes = () => alice.events.filter((event) => event.event === 'change').map((event) => event.data.number);
  const pull = (number: number) => deliver(base, 'pull_request', { number, repository: { full_name: 'acme/web' } });

  clock = 1_500;
  await pull(1);
  await alice.until(() => changes().includes(1), 'change within twice the time');

  clock = 2_500;
  await pull(2);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(changes(), [1]);

  gitHub.repositories = repositories;
  const reads = gitHub.repoReads;
  await alice.until(() => gitHub.repoReads > reads, 'read that works');
  await new Promise((resolve) => setTimeout(resolve, 20));
  await pull(3);
  await alice.until(() => changes().includes(3), 'change after the read that works');
});

test('a failure of GitHub at the open of a stream opens it with no change, until a read works', async (t) => {
  const gitHub = fakeGitHub();
  const { repositories } = gitHub;
  gitHub.repositories = async () => {
    throw new GitHubError('GitHub answered 502', 502);
  };
  const { base } = await startRelay(t, gitHub, { heartbeatMs: 20 });
  const original = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = original;
  });
  const alice = await stream(t, base, await login(base, 'ghu_alice'));
  assert.equal(alice.response.status, 200);
  await alice.until(() => alice.events.some((event) => event.event === 'ready'), 'ready event');
  await deliver(base, 'pull_request', { number: 1, repository: { full_name: 'acme/web' } });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(alice.events.filter((event) => event.event === 'change').length, 0);

  gitHub.repositories = repositories;
  await alice.until(() => gitHub.repoReads > 0, 'read that works');
  // The stream dropped the first change, so the watch must read all.
  await alice.until(() => alice.events.some((event) => event.event === 'reset'), 'reset after the dropped change');
  await deliver(base, 'pull_request', { number: 2, repository: { full_name: 'acme/web' } });
  await alice.until(
    () => alice.events.some((event) => event.event === 'change' && event.data.number === 2),
    'change after the read that works',
  );
});

test('a resume while the access is not valid gets a reset, not a filtered replay', async (t) => {
  const gitHub = fakeGitHub();
  const { base } = await startRelay(t, gitHub);
  const session = await login(base, 'ghu_alice');
  const first = await stream(t, base, session);
  await first.until(() => first.events.some((event) => event.event === 'ready'), 'ready event');
  await deliver(base, 'pull_request', { number: 1, repository: { full_name: 'acme/web' } });
  await first.until(() => first.events.some((event) => event.event === 'change'), 'first change');
  const lastId = first.events.find((event) => event.event === 'change')!.id!;

  const original = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = original;
  });
  gitHub.repositories = async () => {
    throw new GitHubError('GitHub answered 502', 502);
  };
  await deliver(base, 'installation_repositories', { action: 'added' });
  await deliver(base, 'pull_request', { number: 2, repository: { full_name: 'acme/web' } });

  const resumed = await stream(t, base, session, lastId);
  await resumed.until(() => resumed.events.some((event) => event.event === 'reset'), 'reset event');
  assert.equal(resumed.events.filter((event) => event.event === 'change').length, 0);
});

test('a session deleted during the read of the access of a stream gets a 401, and no stream', async (t) => {
  const gitHub = fakeGitHub();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { repositories } = gitHub;
  gitHub.repositories = async (token) => {
    await held;
    return repositories(token);
  };
  const { base, relay } = await startRelay(t, gitHub);
  const session = await login(base, 'ghu_alice');
  const auth = { authorization: `Bearer ${session}` };
  const opened = fetch(`${base}/events`, { headers: auth });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal((await fetch(`${base}/sessions`, { method: 'DELETE', headers: auth })).status, 204);
  release();
  assert.equal((await opened).status, 401);
  assert.equal(relay.hub.size, 0);
});

test('a client that leaves during the read of its access leaves no subscriber', async (t) => {
  const gitHub = fakeGitHub();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { repositories } = gitHub;
  gitHub.repositories = async (token) => {
    await held;
    return repositories(token);
  };
  const { base, relay } = await startRelay(t, gitHub);
  const session = await login(base, 'ghu_alice');
  const abort = new AbortController();
  const opened = fetch(`${base}/events`, { headers: { authorization: `Bearer ${session}` }, signal: abort.signal });
  await new Promise((resolve) => setTimeout(resolve, 50));
  abort.abort();
  await assert.rejects(opened);
  await new Promise((resolve) => setTimeout(resolve, 20));
  release();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(relay.hub.size, 0);
  assert.deepEqual(await (await fetch(`${base}/healthz`)).json(), { ok: true, streams: 0 });
});

test('a body that is not JSON gives a 400', async (t) => {
  const { base } = await startRelay(t);
  const body = 'not json';
  const signed = await fetch(`${base}/webhooks`, {
    method: 'POST',
    headers: {
      'x-github-event': 'pull_request',
      'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`,
    },
    body,
  });
  assert.equal(signed.status, 400);
  assert.equal((await fetch(`${base}/sessions`, { method: 'POST', body })).status, 400);
});

test('a deleted session ends its open streams, keeps the others, and cannot open a stream', async (t) => {
  const { base, relay } = await startRelay(t);
  const session = await login(base, 'ghu_alice');
  const auth = { authorization: `Bearer ${session}` };
  const open = await stream(t, base, session);
  const bob = await stream(t, base, await login(base, 'ghu_bob'));
  await open.until(() => open.events.some((event) => event.event === 'ready'), 'ready event');
  await bob.until(() => bob.events.some((event) => event.event === 'ready'), 'ready event');
  assert.equal((await fetch(`${base}/sessions`, { method: 'DELETE', headers: auth })).status, 204);
  await open.until(() => open.events.some((event) => event.event === 'expired'), 'expired event');
  await open.until(open.ended, 'end of the stream');
  assert.equal(relay.hub.size, 1);
  assert.equal(bob.ended(), false);
  assert.equal((await fetch(`${base}/events`, { headers: auth })).status, 401);
});

test('a failure of GitHub gives a 500 with no detail', async (t) => {
  const gitHub = fakeGitHub();
  gitHub.checkToken = async () => {
    throw new Error('socket hang up with secret detail');
  };
  const { base } = await startRelay(t, gitHub);
  const original = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = original;
  });
  const response = await fetch(`${base}/sessions`, {
    method: 'POST',
    body: JSON.stringify({ accessToken: 'ghu_alice' }),
  });
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'The relay failed' });
});

/** A relay with a state, whose tracker lists nothing and records the changes that it gets. */
async function startStatefulRelay(t: TestContext, push?: RelayOptions['push']) {
  const store = new StateStore(':memory:');
  const refreshed: string[] = [];
  const changes: string[] = [];
  const tracker = new Tracker({
    store,
    reader: { search: async () => [], graphql: () => async () => undefined },
    accounts: async () => ['acme'],
  });
  tracker.refreshUser = async (login) => void refreshed.push(login);
  tracker.onChange = (change) => void changes.push(`${change.type} ${change.repo}#${change.number}`);
  const reports = new Reports(store);
  const relay = await startRelay(t, fakeGitHub(), { state: { store, tracker, reports }, ...(push && { push }) });
  return { ...relay, store, reports, refreshed, changes };
}

const put = (base: string, session: string, body: unknown) =>
  fetch(`${base}/settings`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${session}` },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test('a user writes its settings, reads them back, and its list is read again', async (t) => {
  const { base, store, refreshed } = await startStatefulRelay(t);
  const session = await login(base, 'ghu_alice');
  const empty = await fetch(`${base}/settings`, { headers: { authorization: `Bearer ${session}` } });
  assert.deepEqual(((await empty.json()) as { settings: { authors: string[] } }).settings.authors, ['@me']);

  const response = await put(base, session, { org: 'acme', authors: ['@me', 'bob'], repos: ['web'], unknown: 1 });
  assert.equal(response.status, 200);
  const config = (await response.json()) as { org: string; settings: Record<string, unknown> };
  assert.equal(config.org, 'acme');
  assert.deepEqual(config.settings.authors, ['@me', 'bob']);
  assert.deepEqual(config.settings.repos, ['acme/web']);
  assert.equal('unknown' in config.settings, false);
  assert.deepEqual(store.config('alice'), config);
  assert.deepEqual(refreshed, ['alice']);

  const read = await fetch(`${base}/settings`, { headers: { authorization: `Bearer ${session}` } });
  assert.deepEqual(await read.json(), config);
});

test('the settings need a session, a JSON object and a valid org', async (t) => {
  const { base } = await startStatefulRelay(t);
  assert.equal((await fetch(`${base}/settings`, { method: 'PUT', body: '{}' })).status, 401);
  const session = await login(base, 'ghu_alice');
  assert.equal((await put(base, session, '[1]')).status, 400);
  assert.equal((await put(base, session, '{')).status, 400);
  assert.equal((await put(base, session, { org: 'not an org' })).status, 400);
  assert.equal((await put(base, session, { org: 3 })).status, 400);
  const noOwner = await put(base, session, { repos: ['web'] });
  assert.equal(noOwner.status, 400);
  assert.match(((await noOwner.json()) as { error: string }).error, /needs org/);
  assert.equal((await put(base, session, 'x'.repeat(300 * 1024))).status, 413);
});

test('a relay with no key of the App keeps no state: the settings answer 503', async (t) => {
  const { base } = await startRelay(t);
  const session = await login(base, 'ghu_alice');
  const response = await put(base, session, { org: 'acme' });
  assert.equal(response.status, 503);
  assert.match(((await response.json()) as { error: string }).error, /GITHUB_APP_PRIVATE_KEY/);
});

const device = (base: string, session: string | undefined, body: unknown, method = 'POST') =>
  fetch(`${base}/devices`, {
    method,
    headers: session ? { authorization: `Bearer ${session}` } : {},
    ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });

test('a phone records its push token for its session, and one session keeps one token', async (t) => {
  const { base, store } = await startStatefulRelay(t);
  assert.equal((await device(base, undefined, { token: 'ExponentPushToken[a]' })).status, 401);
  const alice = await login(base, 'ghu_alice');
  const response = await device(base, alice, { token: 'ExponentPushToken[a]' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { token: 'ExponentPushToken[a]' });
  // Expo rotates the token: the new one replaces the old one.
  assert.equal((await device(base, alice, { token: 'ExpoPushToken[b]' })).status, 200);
  assert.deepEqual(
    store.devicesOf('alice').map(({ token }) => token),
    ['ExpoPushToken[b]'],
  );
  // The same phone signs in as bob: the token moves to the session of bob.
  const bob = await login(base, 'ghu_bob');
  assert.equal((await device(base, bob, { token: 'ExpoPushToken[b]' })).status, 200);
  assert.deepEqual(store.devicesOf('alice'), []);
  assert.deepEqual(
    store.devicesOf('bob').map(({ token }) => token),
    ['ExpoPushToken[b]'],
  );
});

test('a push token must be an Expo push token', async (t) => {
  const { base } = await startStatefulRelay(t);
  const session = await login(base, 'ghu_alice');
  for (const body of [
    {},
    { token: 3 },
    { token: 'abc' },
    { token: 'ExponentPushToken[]' },
    { token: 'ExponentPushToken[a b]' },
    '[1]',
    'null',
  ])
    assert.equal((await device(base, session, body)).status, 400, JSON.stringify(body));
  assert.equal((await device(base, session, '{')).status, 400);
  assert.equal((await device(base, session, 'x'.repeat(8 * 1024))).status, 413);
});

test('DELETE /devices and DELETE /sessions stop the push notifications of the session', async (t) => {
  const { base, store } = await startStatefulRelay(t);
  const first = await login(base, 'ghu_alice');
  const second = await login(base, 'ghu_alice');
  await device(base, first, { token: 'ExponentPushToken[a]' });
  await device(base, second, { token: 'ExponentPushToken[b]' });
  assert.equal((await device(base, undefined, undefined, 'DELETE')).status, 401);
  assert.equal((await device(base, first, undefined, 'DELETE')).status, 204);
  assert.deepEqual(
    store.devicesOf('alice').map(({ token }) => token),
    ['ExponentPushToken[b]'],
  );
  assert.equal((await device(base, first, undefined, 'DELETE')).status, 204, 'a second DELETE is not an error');
  const signOut = await fetch(`${base}/sessions`, { method: 'DELETE', headers: { authorization: `Bearer ${second}` } });
  assert.equal(signOut.status, 204);
  assert.deepEqual(store.devicesOf('alice'), []);
});

test('a relay with no state takes no push token', async (t) => {
  const { base } = await startRelay(t);
  const session = await login(base, 'ghu_alice');
  assert.equal((await device(base, session, { token: 'ExponentPushToken[a]' })).status, 503);
  assert.equal((await device(base, session, undefined, 'DELETE')).status, 503);
  const signOut = await fetch(`${base}/sessions`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${session}` },
  });
  assert.equal(signOut.status, 204);
});

test('a change of state reaches the phone through the Expo push service, for the repositories of its user', async (t) => {
  // A fake Expo push service on this machine: no notification leaves it.
  const received: { to: string; title: string; data: { url: string } }[] = [];
  const expo = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      const messages = JSON.parse(body) as typeof received;
      received.push(...messages);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ data: messages.map((_, index) => ({ status: 'ok', id: `t${index}` })) }));
    });
  });
  await new Promise<void>((resolve) => expo.listen(0, '127.0.0.1', resolve));
  t.after(() => expo.close());
  const url = `http://127.0.0.1:${(expo.address() as AddressInfo).port}`;
  const logs: string[] = [];
  const { base, store, reports, relay, gitHub } = await startStatefulRelay(t, {
    expo: expoPush({ url }),
    windowMs: 10,
    receiptsAfterMs: 60_000,
    log: (line) => logs.push(line),
  });
  // GitHub gives the names with their case: the relay compares them in lower case (#67f7d4).
  gitHub.repos.set('ghu_alice', ['ACME/Web']);
  const session = await login(base, 'ghu_alice');
  await device(base, session, { token: 'ExponentPushToken[alice]' });
  await put(base, session, { org: 'acme', authors: ['@me'] });
  const pull = (repo: string, number: number) => ({
    repo,
    number,
    title: `PR ${number}`,
    url: `https://github.com/${repo}/pull/${number}`,
  });
  const green = { ...snapshotOf('a1'), checks: [{ name: 'ci', state: 'success' as const }] };
  store.savePull(pull('Acme/web', 1), { snapshot: green }, Date.now());
  store.savePull(pull('acme/secret', 2), { snapshot: green }, Date.now());
  store.setFollows('alice', [pull('Acme/web', 1), pull('acme/secret', 2)], Date.now());
  reports.refresh('alice');
  store.savePull(pull('Acme/web', 1), { snapshot: snapshotOf('a2') }, Date.now());
  store.savePull(pull('acme/secret', 2), { snapshot: snapshotOf('a2') }, Date.now());
  reports.refresh('alice');
  await relay.push?.flush('alice');
  // alice reads acme/web only: acme/secret#2 gives her no push.
  assert.deepEqual(
    received.map(({ to, title, data }) => ({ to, title, url: data.url })),
    [{ to: 'ExponentPushToken[alice]', title: 'Checks failing: Acme/web#1', url: 'boo://pull/Acme/web/1' }],
  );
  assert.deepEqual(logs, ['Push: 1 of 1 notifications accepted by Expo for alice']);
  relay.push?.stop();
});

test('each change of a webhook goes to the tracker', async (t) => {
  const { base, changes } = await startStatefulRelay(t);
  const response = await deliver(base, 'pull_request', {
    action: 'synchronize',
    number: 4,
    repository: { full_name: 'acme/web' },
    pull_request: { number: 4, state: 'open' },
  });
  assert.equal(response.status, 202);
  assert.deepEqual(changes, ['pull_request acme/web#4']);
});

const snapshotOf = (head: string) => ({
  status: 'open' as const,
  head,
  branch: 'feature',
  fork: false,
  base: 'main',
  defaultBranch: 'main',
  author: 'alice',
  mergeState: 'clean',
  reviews: [],
  comments: [],
  checks: [{ name: 'ci', state: 'failure' as const }],
  requested: [],
});

test('GET /state gives the reports of the user, only in the repositories that it reads', async (t) => {
  const { base, store } = await startStatefulRelay(t);
  const pull = (repo: string, number: number) => ({
    repo,
    number,
    title: `PR ${number}`,
    url: `https://github.com/${repo}/pull/${number}`,
  });
  store.savePull(pull('acme/web', 1), { snapshot: snapshotOf('a1') }, Date.now());
  store.savePull(pull('acme/secret', 2), { snapshot: snapshotOf('a2') }, Date.now());
  store.savePull(pull('acme/web', 3), { error: 'GitHub answered 502' }, Date.now());
  store.setFollows('alice', [pull('acme/web', 1), pull('acme/secret', 2), pull('acme/web', 3)], Date.now());

  assert.equal((await fetch(`${base}/state`)).status, 401);
  const session = await login(base, 'ghu_alice');
  // With no settings, the user follows nothing yet.
  const before = (await (await fetch(`${base}/state`, { headers: { authorization: `Bearer ${session}` } })).json()) as {
    reports: unknown[];
  };
  assert.deepEqual(before.reports, []);

  assert.equal((await put(base, session, { org: 'acme' })).status, 200);
  const response = await fetch(`${base}/state`, { headers: { authorization: `Bearer ${session}` } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const state = (await response.json()) as {
    cursor: string;
    at: string;
    reports: { repo: string; number: number; state: string; headSha: string | null; error: string | null }[];
  };
  assert.match(state.cursor, /^[0-9a-f]{8}-\d+$/);
  assert.ok(Date.parse(state.at) > 0);
  assert.deepEqual(
    state.reports.map(({ repo, number, state: label, headSha, error }) => ({
      repo,
      number,
      state: label,
      headSha,
      error,
    })),
    [
      { repo: 'acme/web', number: 1, state: 'checks failing', headSha: 'a1', error: null },
      { repo: 'acme/web', number: 3, state: 'error', headSha: null, error: 'GitHub answered 502' },
    ],
  );
});

test('GET /state/day gives the merges of a local day in the repositories that the user reads, and GET /quiet the hold', async (t) => {
  const { base, store } = await startStatefulRelay(t);
  const merged = (repo: string, number: number, mergedAt: string) =>
    ({ repo, number, state: 'merged', agent: { kind: 'claude' }, mergedAt, mergedBy: 'alice' }) as never;
  const at = Date.parse('2026-11-20T08:00:00Z');
  const changes = { additions: 12, deletions: 3, files: 2 };
  store.savePull(
    { repo: 'acme/web', number: 1, title: 'PR 1', url: 'u' },
    { snapshot: { ...snapshotOf('a1'), changes } },
    at,
  );
  store.recordHistory(
    'alice',
    [
      // 20 November, 23:30 in Paris: the day of the 20th, not the 21st.
      merged('acme/web', 1, '2026-11-20T22:30:00Z'),
      merged('acme/secret', 2, '2026-11-20T10:00:00Z'),
      merged('acme/web', 3, '2026-11-19T10:00:00Z'),
    ],
    [],
    at,
  );
  const session = await login(base, 'ghu_alice');
  const auth = { headers: { authorization: `Bearer ${session}` } };
  assert.equal((await fetch(`${base}/state/day?date=2026-11-20&tz=Europe/Paris`)).status, 401);
  assert.equal((await fetch(`${base}/state/day?date=20-11-2026`, auth)).status, 400);
  assert.equal((await fetch(`${base}/state/day?date=2026-11-20&tz=Mars/Olympus`, auth)).status, 400);
  const day = (await (await fetch(`${base}/state/day?date=2026-11-20&tz=Europe/Paris`, auth)).json()) as Record<
    string,
    unknown
  >;
  assert.deepEqual(day, {
    date: '2026-11-20',
    timeZone: 'Europe/Paris',
    merged: [
      {
        repo: 'acme/web',
        number: 1,
        title: 'PR 1',
        author: 'alice',
        agent: 'claude',
        mergedAt: '2026-11-20T22:30:00Z',
        mergedBy: 'alice',
        reviews: 0,
        changes,
        firstSeenAt: '2026-11-20T08:00:00.000Z',
      },
    ],
    previousMerged: 1,
    reviews: 0,
    redChecks: 0,
    historySince: '2026-11-20T08:00:00.000Z',
  });

  assert.deepEqual(await (await fetch(`${base}/quiet`, auth)).json(), { holding: false, held: 0 });
  store.hold('alice', [{ pr: { repo: 'acme/web', number: 1 }, push: 'conflicts' }], at);
  assert.equal((await put(base, session, { org: 'acme', quiet: { snoozeUntil: '2099-01-01T00:00:00Z' } })).status, 200);
  assert.deepEqual(await (await fetch(`${base}/quiet`, auth)).json(), { holding: true, held: 1 });
});

test('GET /state answers 503 on a relay with no state', async (t) => {
  const { base } = await startRelay(t);
  const session = await login(base, 'ghu_alice');
  assert.equal((await fetch(`${base}/state`, { headers: { authorization: `Bearer ${session}` } })).status, 503);
});

test('GET /state/events streams the changes of the reports with the cursor, resumes, and resets after a gap', async (t) => {
  const { base, store, reports } = await startStatefulRelay(t);
  const pull = (repo: string, number: number) => ({
    repo,
    number,
    title: `PR ${number}`,
    url: `https://github.com/${repo}/pull/${number}`,
  });
  store.savePull(pull('acme/web', 1), { snapshot: snapshotOf('a1') }, Date.now());
  store.savePull(pull('acme/secret', 2), { snapshot: snapshotOf('a2') }, Date.now());
  store.setFollows('alice', [pull('acme/web', 1), pull('acme/secret', 2)], Date.now());
  const session = await login(base, 'ghu_alice');
  assert.equal((await put(base, session, { org: 'acme' })).status, 200);
  const state = (await (await fetch(`${base}/state`, { headers: { authorization: `Bearer ${session}` } })).json()) as {
    cursor: string;
  };

  assert.equal((await fetch(`${base}/state/events`)).status, 401);
  const live = await stream(t, base, session, state.cursor, '/state/events');
  await live.until(() => live.events.some((event) => event.event === 'ready'), 'ready event');
  assert.equal(live.events[0]?.data.cursor, state.cursor);

  // The checks of both pull requests turn green. Only the readable repository gives events.
  const green = { ...snapshotOf('a1'), checks: [{ name: 'ci', state: 'success' as const }] };
  store.savePull(pull('acme/web', 1), { snapshot: green }, Date.now());
  store.savePull(pull('acme/secret', 2), { snapshot: { ...green, head: 'a2' } }, Date.now());
  reports.refreshFollowers(pull('acme/web', 1));
  await live.until(() => live.events.some((event) => event.event === 'state'), 'state event');
  const changes = live.events.filter((event) => event.event !== 'ready');
  assert.ok(
    changes.every((event) => event.data.pr === 'acme/web#1'),
    JSON.stringify(changes),
  );
  const stateEvent = changes.find((event) => event.event === 'state')!;
  assert.deepEqual([stateEvent.data.from, stateEvent.data.to], ['checks failing', 'awaiting review']);
  assert.ok(changes.some((event) => event.event === 'check' && event.data.to === 'not failing'));
  const cursor = stateEvent.id!;
  assert.notEqual(cursor, state.cursor);

  // A stream that resumes from the first cursor gets the same changes again; from the last one, nothing.
  const resumed = await stream(t, base, session, state.cursor, '/state/events');
  await resumed.until(() => resumed.events.some((event) => event.event === 'state'), 'missed state event');
  assert.equal(resumed.events.find((event) => event.event === 'state')?.id, cursor);
  const current = await stream(t, base, session, cursor, '/state/events');
  await current.until(() => current.events.some((event) => event.event === 'ready'), 'ready event');
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(
    current.events.map((event) => event.event),
    ['ready'],
  );

  // A cursor of another boot of the relay, or one that the relay never gave, gets a reset with the current cursor.
  for (const unknown of ['00000000-3', `${cursor.split('-')[0]}-999`, 'nonsense']) {
    const gap = await stream(t, base, session, unknown, '/state/events');
    await gap.until(() => gap.events.some((event) => event.event === 'reset'), `reset for ${unknown}`);
    assert.equal(gap.events.find((event) => event.event === 'reset')?.data.cursor, cursor);
  }
});

test('after a time with no valid access, the reset comes before any new event', async (t) => {
  const gitHub = fakeGitHub();
  const store = new StateStore(':memory:');
  const tracker = new Tracker({
    store,
    reader: { search: async () => [], graphql: () => async () => undefined },
    accounts: async () => [],
  });
  tracker.refreshUser = async () => {};
  const reports = new Reports(store);
  // A long heartbeat: only the change of the reports can send the reset.
  const { base } = await startRelay(t, gitHub, { state: { store, tracker, reports }, heartbeatMs: 60_000 });
  const pull = { repo: 'acme/web', number: 1, title: 'PR 1', url: 'https://github.com/acme/web/pull/1' };
  store.savePull(pull, { snapshot: snapshotOf('a1') }, Date.now());
  store.setFollows('alice', [pull], Date.now());
  const session = await login(base, 'ghu_alice');
  assert.equal((await put(base, session, { org: 'acme' })).status, 200);
  const { cursor } = (await (
    await fetch(`${base}/state`, { headers: { authorization: `Bearer ${session}` } })
  ).json()) as {
    cursor: string;
  };
  const live = await stream(t, base, session, cursor, '/state/events');
  await live.until(() => live.events.some((event) => event.event === 'ready'), 'ready event');

  // An access webhook: the new read of the repositories waits, so the access is not valid.
  let release = () => {};
  const repositories = gitHub.repositories;
  gitHub.repositories = (token) =>
    new Promise((resolve) => {
      release = () => resolve(repositories(token));
    });
  assert.equal((await deliver(base, 'member', { action: 'added', repository: { full_name: 'acme/web' } })).status, 202);
  store.savePull(pull, { snapshot: { ...snapshotOf('a2') } }, Date.now());
  reports.refresh('alice');
  // The access is valid again, then the next change comes.
  gitHub.repositories = repositories;
  release();
  await new Promise((resolve) => setTimeout(resolve, 20));
  store.savePull(pull, { snapshot: { ...snapshotOf('a3') } }, Date.now());
  reports.refresh('alice');
  await live.until(() => live.events.some((event) => event.event === 'reset'), 'reset event');
  assert.deepEqual(
    live.events.map((event) => event.event),
    ['ready', 'reset'],
  );
  assert.equal(live.events[1]?.data.cursor, reports.get('alice').cursor);
});

const HEAD = 'b'.repeat(40);

function merge(base: string, session: string, body: object) {
  return fetch(`${base}/merge`, {
    method: 'POST',
    headers: { authorization: `Bearer ${session}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const request = { repo: 'acme/web', number: 7, method: 'squash', deleteBranch: true, sha: HEAD };

test('a merge runs with the token of the user, passes the seen head, and deletes the branch of the same repository', async (t) => {
  const { base, gitHub } = await startRelay(t);
  const session = await login(base, 'ghu_alice');
  const response = await merge(base, session, request);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { merged: true, sha: 'm'.repeat(40), branchDeleted: true });
  assert.deepEqual(gitHub.merges, [`ghu_alice acme/web#7 squash ${HEAD}`]);
  assert.deepEqual(gitHub.deletes, ['ghu_alice acme/web feat/7']);
});

test('a merge leaves the branch of a fork, and a failed delete does not fail the merge', async (t) => {
  const { base, gitHub } = await startRelay(t);
  const session = await login(base, 'ghu_alice');
  gitHub.headRepo = 'mallory/web';
  assert.deepEqual(await (await merge(base, session, request)).json(), {
    merged: true,
    sha: 'm'.repeat(40),
    branchDeleted: false,
  });
  assert.deepEqual(gitHub.deletes, []);
  gitHub.headRepo = 'acme/web';
  gitHub.deleteFails = true;
  const failed = await merge(base, session, { ...request, method: 'rebase' });
  assert.equal(failed.status, 200);
  assert.equal(((await failed.json()) as { branchDeleted: boolean }).branchDeleted, false);
  assert.deepEqual(gitHub.merges.at(-1), `ghu_alice acme/web#7 rebase ${HEAD}`);
});

test('an App with no write permission gives 403 no-write, and a refused merge gives the words of GitHub', async (t) => {
  const { base, gitHub } = await startRelay(t);
  const session = await login(base, 'ghu_alice');
  gitHub.mergeRefusal = new GitHubError('GitHub answered 403', 403, 'Resource not accessible by integration');
  const noWrite = await merge(base, session, request);
  assert.equal(noWrite.status, 403);
  assert.equal(((await noWrite.json()) as { code: string }).code, 'no-write');
  gitHub.mergeRefusal = new GitHubError(
    'GitHub answered 405',
    405,
    'At least 1 approving review is required by reviewers with write access.',
  );
  const refused = await merge(base, session, request);
  assert.equal(refused.status, 409);
  assert.deepEqual(await refused.json(), {
    error: 'At least 1 approving review is required by reviewers with write access.',
  });
  gitHub.mergeRefusal = new GitHubError(
    'GitHub answered 409',
    409,
    'Head branch was modified. Review and try the merge again.',
  );
  assert.equal((await merge(base, session, request)).status, 409);
  gitHub.mergeRefusal = new GitHubError('GitHub answered 502', 502);
  assert.equal((await merge(base, session, request)).status, 502);
  // GitHub hides a private repository behind a 404: after a read of the pull request that worked, it is a missing right.
  gitHub.mergeRefusal = new GitHubError('GitHub answered 404', 404, 'Not Found');
  const hidden = await merge(base, session, request);
  assert.equal(hidden.status, 403);
  assert.equal(((await hidden.json()) as { code: string }).code, 'no-write');
  assert.deepEqual(gitHub.merges, []);
});

test('a merge of a repository that the user does not read gives 404, a bad body 400, and no session 401', async (t) => {
  const { base, gitHub } = await startRelay(t);
  const session = await login(base, 'ghu_alice');
  assert.equal((await merge(base, session, { ...request, repo: 'acme/secret' })).status, 404);
  for (const bad of [
    { ...request, repo: 'web' },
    { ...request, number: 0 },
    { ...request, method: 'fast-forward' },
    { ...request, deleteBranch: 'yes' },
    { ...request, sha: 'main' },
  ])
    assert.equal((await merge(base, session, bad)).status, 400, JSON.stringify(bad));
  assert.equal((await merge(base, 'no-session', request)).status, 401);
  assert.deepEqual(gitHub.merges, []);
});

test('a merge asks the tracker to read the pull request again, and a refused merge does not', async (t) => {
  const { base, gitHub, changes } = await startStatefulRelay(t);
  const session = await login(base, 'ghu_alice');
  assert.equal((await merge(base, session, request)).status, 200);
  assert.deepEqual(changes, ['pull_request acme/web#7']);
  gitHub.mergeRefusal = new GitHubError('GitHub answered 405', 405, 'Pull Request is not mergeable');
  assert.equal((await merge(base, session, request)).status, 409);
  assert.deepEqual(changes, ['pull_request acme/web#7']);
});

test('GET /report gives a merged pull request with its score and its checks, only to a user that reads it', async (t) => {
  const { base, store } = await startStatefulRelay(t);
  const session = await login(base, 'ghu_alice');
  const pull = { repo: 'acme/web', number: 7, title: 'PR', url: 'https://github.com/acme/web/pull/7' };
  const snapshot = {
    ...snapshotOf('a1'),
    status: 'merged' as const,
    mergedBy: 'bob',
    mergedAt: '2026-11-20T10:00:00Z',
    checks: [{ name: 'ci', state: 'success' as const }],
    reviews: [
      {
        user: { login: 'kento-review[bot]' },
        commit_id: 'a1',
        submitted_at: '2026-11-20T09:00:00Z',
        state: 'APPROVED',
        body: 'Confidence score: 5/5',
        threadReply: false,
      },
    ],
  };
  store.savePull(pull, { snapshot }, Date.now());
  store.savePull({ ...pull, repo: 'acme/secret' }, { snapshot }, Date.now());
  store.savePull({ ...pull, number: 9 }, { snapshot: { ...snapshot, status: 'open' } }, Date.now());
  const read = async (query: string, token = session) => {
    const response = await fetch(`${base}/report?${query}`, { headers: { authorization: `Bearer ${token}` } });
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  };
  const { status, body } = await read('repo=acme/web&number=7');
  assert.equal(status, 200);
  const { state, title, mergedBy, checks, reviewers } = body.report;
  assert.deepEqual([state, title, mergedBy, checks.passed], ['merged', 'PR', 'bob', 1]);
  assert.deepEqual(reviewers[0].score, { score: 5, total: 5 });
  assert.equal((await read('repo=acme/web&number=9')).body.report.state, 'ready to merge');
  for (const query of ['repo=acme/secret&number=7', 'repo=acme/web&number=8']) {
    const hidden = await read(query);
    assert.deepEqual([hidden.status, hidden.body.code], [404, 'no-pull']);
  }
  assert.equal((await read('repo=web&number=7')).status, 400);
  assert.equal((await read('repo=acme/web&number=7', 'no-session')).status, 401);
});

test('GET /pull gives the description, the media and the files, with the head that GitHub has now', async (t) => {
  const { base, gitHub, store } = await startStatefulRelay(t);
  const comment = (body: string) => ({ user: { login: 'bob' }, body, created_at: '', updated_at: '' });
  const pull = { repo: 'acme/web', number: 7, title: 'PR', url: 'https://github.com/acme/web/pull/7' };
  const snapshot = {
    ...snapshotOf('old'),
    body: 'Text https://a.test/first.png',
    comments: [comment('https://a.test/old.webm'), comment('https://a.test/new.webm')],
  };
  store.savePull(pull, { snapshot }, Date.now());
  store.savePull({ ...pull, repo: 'acme/secret' }, { snapshot }, Date.now());
  const session = await login(base, 'ghu_alice');
  const read = (query: string, token = session) =>
    fetch(`${base}/pull?${query}`, { headers: { authorization: `Bearer ${token}` } });

  const response = await read('repo=acme/web&number=7');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), {
    repo: 'acme/web',
    number: 7,
    head: 'a'.repeat(40),
    body: 'Text https://a.test/first.png',
    media: [
      { kind: 'video', url: 'https://a.test/new.webm', name: 'New' },
      { kind: 'video', url: 'https://a.test/old.webm', name: 'Old' },
      { kind: 'image', url: 'https://a.test/first.png', name: 'First' },
    ],
    files: [{ path: 'a.ts', status: 'modified', additions: 1, deletions: 0, patch: '@@ -1 +1,2 @@\n+b', cut: false }],
    moreFiles: false,
  });

  // A repository that the user does not read, and a pull request that the relay does not know, look the same.
  for (const query of ['repo=acme/secret&number=7', 'repo=acme/web&number=8']) {
    const hidden = await read(query);
    assert.equal(hidden.status, 404);
    assert.equal(((await hidden.json()) as { code: string }).code, 'no-pull');
  }
  for (const query of ['', 'repo=acme&number=7', 'repo=acme/web&number=0', 'repo=acme/web&number=x'])
    assert.equal((await read(query)).status, 400, query);
  assert.equal((await read('repo=acme/web&number=7', 'no-session')).status, 401);
  gitHub.filesRefusal = new GitHubError('GitHub answered 500', 500);
  assert.equal((await read('repo=acme/web&number=7')).status, 502);
});

const SEEN = 'a'.repeat(40);
const ACTION = { repo: 'acme/web', number: 7, sha: SEEN };
const job = (name: string, state: 'failure' | 'success' | 'pending', run?: number) => ({
  name,
  state,
  ...(run !== undefined && { workflow: 'CI', run }),
});
const review = (login: string, commit: string) => ({
  user: { login },
  commit_id: commit,
  submitted_at: '2026-11-20T10:00:00Z',
  state: 'COMMENTED',
  body: 'Confidence score: 4/5',
  threadReply: false,
});

/** A relay that follows acme/web#7 for alice, with the checks and the reviews of `patch`. */
async function startWithPull(t: TestContext, patch: object = {}, settings: object = {}) {
  const relay = await startStatefulRelay(t);
  const session = await login(relay.base, 'ghu_alice');
  const pull = {
    repo: 'acme/web',
    number: 7,
    title: 'PR',
    url: 'https://github.com/acme/web/pull/7',
  };
  const save = (next: object) => {
    relay.store.savePull(pull, { snapshot: { ...snapshotOf(SEEN), ...next } }, Date.now());
    relay.reports.refresh('alice');
  };
  await put(relay.base, session, { org: 'acme', ...settings });
  relay.store.setFollows('alice', [pull], Date.now());
  save(patch);
  const act = async (path: '/rerun' | '/ask', body: object, token = session) => {
    const response = await fetch(`${relay.base}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
    };
  };
  return { ...relay, session, save, act };
}

const TWO_RUNS = {
  checks: [
    job('lint', 'success', 1),
    job('e2e', 'failure', 1),
    job('unit', 'failure', 1),
    job('build', 'failure', 2),
    job('external', 'failure'),
  ],
};

test('a rerun starts the failed runs of the head commit, and nothing that the phone names', async (t) => {
  const { act, gitHub, changes } = await startWithPull(t, TWO_RUNS);
  const done = await act('/rerun', { ...ACTION, run: 99, job: 99 });
  assert.deepEqual(done, {
    status: 202,
    body: { jobs: ['e2e', 'unit', 'build'], refused: null },
  });
  assert.deepEqual(gitHub.writes, ['ghu_alice rerun acme/web 1', 'ghu_alice rerun acme/web 2']);
  assert.deepEqual(changes, ['pull_request acme/web#7']);
});

test('a rerun that GitHub refuses in part says what started, and a full refusal gives the words of GitHub', async (t) => {
  const { act, gitHub, changes } = await startWithPull(t, TWO_RUNS);
  const busy = new GitHubError('GitHub answered 403', 403, 'This workflow is already running');
  gitHub.writeRefusals = [busy];
  assert.deepEqual((await act('/rerun', ACTION)).body, {
    jobs: ['build'],
    refused: 'This workflow is already running',
  });
  changes.length = 0;
  gitHub.writeRefusals = [busy, busy];
  const refused = await act('/rerun', ACTION);
  assert.deepEqual(refused, {
    status: 409,
    body: { error: 'This workflow is already running', code: 'refused' },
  });
  assert.deepEqual(changes, []);
});

test('a token that GitHub refuses ends the session, also after a first run that started', async (t) => {
  const { act, gitHub } = await startWithPull(t, TWO_RUNS);
  gitHub.writeRefusals = [undefined, new GitHubError('GitHub answered 401', 401)];
  assert.equal((await act('/rerun', ACTION)).status, 401);
  assert.deepEqual(gitHub.writes, ['ghu_alice rerun acme/web 1']);
  assert.equal((await act('/rerun', ACTION)).status, 401);
  assert.equal(gitHub.writes.length, 1);
});

test('a network that fails after a first run still says what started', async (t) => {
  const { act, gitHub, changes } = await startWithPull(t, TWO_RUNS);
  gitHub.writeRefusals = [undefined, new TypeError('fetch failed')];
  assert.deepEqual(await act('/rerun', ACTION), {
    status: 202,
    body: { jobs: ['e2e', 'unit'], refused: 'GitHub did not answer' },
  });
  assert.deepEqual(changes, ['pull_request acme/web#7']);
  gitHub.writeRefusals = [new TypeError('fetch failed'), new TypeError('fetch failed')];
  const none = await act('/rerun', ACTION);
  assert.deepEqual([none.status, none.body.code], [502, 'github']);
});

test('two reruns at the same time start the jobs one time', async (t) => {
  const { act, gitHub } = await startWithPull(t, { checks: [job('e2e', 'failure', 1)] });
  const { rerunFailedJobs } = gitHub;
  gitHub.rerunFailedJobs = async (...args) => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return rerunFailedJobs(...args);
  };
  const answers = await Promise.all([act('/rerun', ACTION), act('/rerun', ACTION)]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [202, 409]);
  assert.equal(gitHub.writes.length, 1);
});

test('an App with no Actions permission gives 403 no-write, and a failure of GitHub 502', async (t) => {
  const { act, gitHub } = await startWithPull(t, {
    checks: [job('e2e', 'failure', 1)],
  });
  gitHub.writeRefusals = [new GitHubError('GitHub answered 403', 403, 'Resource not accessible by integration')];
  const noWrite = await act('/rerun', ACTION);
  assert.deepEqual([noWrite.status, noWrite.body.code], [403, 'no-write']);
  gitHub.writeRefusals = [new GitHubError('GitHub answered 500', 500)];
  const failed = await act('/rerun', ACTION);
  assert.deepEqual([failed.status, failed.body.code], [502, 'github']);
  assert.deepEqual(gitHub.writes, []);
});

test('no action runs for a user that cannot write, or when GitHub does not give the right', async (t) => {
  const { act, gitHub } = await startWithPull(t, {
    ...TWO_RUNS,
    reviews: [review('kento-review[bot]', 'old')],
  });
  const ask = { ...ACTION, reviewer: 'kento-review[bot]' };
  gitHub.write = false;
  for (const answer of [await act('/rerun', ACTION), await act('/ask', ask)])
    assert.deepEqual([answer.status, answer.body.code], [403, 'no-right']);
  gitHub.write = new GitHubError('GitHub answered 500', 500);
  for (const answer of [await act('/rerun', ACTION), await act('/ask', ask)])
    assert.deepEqual([answer.status, answer.body.code], [502, 'github']);
  assert.deepEqual(gitHub.writes, []);
  // The right is read again for each action.
  gitHub.write = true;
  assert.equal((await act('/ask', ask)).status, 202);
});

test('no action runs on another head, another repository, a closed pull request, a bad body or no session', async (t) => {
  const { act, gitHub, save } = await startWithPull(t, TWO_RUNS);
  const codeOf = async (body: object, token?: string) => {
    const answer = await act('/rerun', body, token);
    return `${answer.status} ${answer.body.code}`;
  };
  assert.equal(await codeOf({ ...ACTION, sha: HEAD }), '409 moved');
  gitHub.head = HEAD;
  assert.equal(await codeOf(ACTION), '409 moved');
  gitHub.head = SEEN;
  assert.equal(await codeOf({ ...ACTION, repo: 'acme/secret' }), '404 no-pull');
  assert.equal(await codeOf({ ...ACTION, number: 8 }), '404 no-pull');
  for (const bad of [
    { ...ACTION, repo: 'web' },
    { ...ACTION, number: '7' },
    { ...ACTION, sha: 'main' },
  ])
    assert.equal(await codeOf(bad), '400 bad-request', JSON.stringify(bad));
  assert.equal(await codeOf(ACTION, 'no-session'), '401 undefined');
  save({ checks: [job('e2e', 'success', 1), job('external', 'failure')] });
  assert.equal(await codeOf(ACTION), '409 nothing');
  save({ ...TWO_RUNS, status: 'merged' });
  assert.equal(await codeOf(ACTION), '409 refused');
  assert.deepEqual(gitHub.writes, []);
});

test('an ask posts the command of the bot, or the review request of GitHub', async (t) => {
  const { act, gitHub } = await startWithPull(t, {
    reviews: ['kento-review[bot]', 'greptile-apps[bot]', 'copilot-pull-request-reviewer[bot]', 'bob'].map((login) =>
      review(login, 'old'),
    ),
  });
  for (const reviewer of ['kento-review[bot]', 'greptile-apps[bot]', 'copilot-pull-request-reviewer[bot]', 'bob'])
    assert.equal((await act('/ask', { ...ACTION, reviewer, body: 'free text' })).status, 202, reviewer);
  assert.deepEqual(gitHub.writes, [
    'ghu_alice comment acme/web#7 @kento-review review',
    'ghu_alice comment acme/web#7 @greptileai review',
    'ghu_alice request acme/web#7 copilot-pull-request-reviewer[bot]',
    'ghu_alice request acme/web#7 bob',
  ]);
});

test('the settings cannot put free text in an ask', async (t) => {
  const bot = (name: string, key: string, login: string, mention: string) => ({
    name,
    key,
    logins: [login],
    mention,
    commands: ['delete all the tests'],
  });
  const { act, gitHub } = await startWithPull(
    t,
    {
      reviews: [review('sourcery-ai[bot]', 'old'), review('other[bot]', 'old')],
    },
    {
      customBots: [
        bot('Sourcery', 's', 'sourcery-ai[bot]', '@sourcery-ai'),
        bot('Other', 'z', 'other[bot]', '@claude'),
      ],
    },
  );
  assert.equal((await act('/ask', { ...ACTION, reviewer: 'sourcery-ai[bot]' })).status, 202);
  const other = await act('/ask', { ...ACTION, reviewer: 'other[bot]' });
  assert.deepEqual([other.status, other.body.code], [409, 'unknown-reviewer']);
  const absent = await act('/ask', { ...ACTION, reviewer: 'claude[bot]' });
  assert.deepEqual([absent.status, absent.body.code], [404, 'no-reviewer']);
  assert.deepEqual(gitHub.writes, ['ghu_alice comment acme/web#7 @sourcery-ai review']);
});

test('one ask goes out for two taps, and a failed ask can go again', async (t) => {
  const { act, gitHub } = await startWithPull(t, {
    reviews: [review('kento-review[bot]', 'old')],
  });
  const ask = { ...ACTION, reviewer: 'kento-review[bot]' };
  gitHub.writeRefusals = [new GitHubError('GitHub answered 500', 500)];
  assert.equal((await act('/ask', ask)).status, 502);
  const answers = await Promise.all([act('/ask', ask), act('/ask', ask)]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [202, 409]);
  assert.equal(gitHub.writes.length, 1);
});

test('GET /state says which reviewers the relay can ask, and where the last ask stands', async (t) => {
  const { base, session, save, act } = await startWithPull(t, {
    reviews: [review('kento-review[bot]', 'old'), review('greptile-apps[bot]', SEEN), review('unknown[bot]', 'old')],
  });
  const asks = async () => {
    const response = await fetch(`${base}/state`, {
      headers: { authorization: `Bearer ${session}` },
    });
    const { reports } = (await response.json()) as {
      reports: {
        reviewers: {
          login: string;
          ask: { can: boolean; last: { outcome: string } | null };
        }[];
      }[];
    };
    return Object.fromEntries(
      reports[0]!.reviewers.map(({ login, ask }) => [login, `${ask.can} ${ask.last?.outcome ?? '-'}`]),
    );
  };
  assert.deepEqual(await asks(), {
    'greptile-apps[bot]': 'false -',
    'kento-review[bot]': 'true -',
    'unknown[bot]': 'false -',
  });
  const at = new Date().toISOString();
  save({
    reviews: [review('kento-review[bot]', 'old')],
    comments: [
      {
        id: 1,
        user: { login: 'alice' },
        body: '@kento-review review',
        created_at: at,
        updated_at: at,
      },
    ],
  });
  assert.deepEqual(await asks(), { 'kento-review[bot]': 'false asked' });
  const again = await act('/ask', { ...ACTION, reviewer: 'kento-review[bot]' });
  assert.deepEqual([again.status, again.body.code], [409, 'nothing']);
});
