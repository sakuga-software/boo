import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GitHubError, gitHubApi, MAX_FILES, MAX_PATCH_CHARS } from './github.js';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: unknown;
}

function fakeFetch(answer: (call: Call) => { status?: number; body: unknown }) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const call = {
      url,
      method: init.method ?? 'GET',
      headers: init.headers as Record<string, string>,
      ...(init.body && { body: JSON.parse(init.body as string) }),
    };
    calls.push(call);
    const { status = 200, body } = answer(call);
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { calls, fetchFn };
}

const app = { clientId: 'Iv1.abc', clientSecret: 'shh' };

test('a token check uses the credentials of the App, and a token of another App gives no user', async () => {
  const { calls, fetchFn } = fakeFetch(({ body }) =>
    (body as { access_token: string }).access_token === 'ghu_ok'
      ? { body: { user: { id: 1, login: 'alice', extra: true } } }
      : { status: 404, body: {} },
  );
  const gitHub = gitHubApi(app, fetchFn);
  assert.deepEqual(await gitHub.checkToken('ghu_ok'), { id: 1, login: 'alice' });
  assert.equal(await gitHub.checkToken('ghp_other'), undefined);
  assert.equal(calls[0]!.url, 'https://api.github.com/applications/Iv1.abc/token');
  assert.equal(calls[0]!.headers.authorization, `Basic ${Buffer.from('Iv1.abc:shh').toString('base64')}`);
});

test('a token check that GitHub cannot answer fails', async () => {
  const gitHub = gitHubApi(app, fakeFetch(() => ({ status: 502, body: {} })).fetchFn);
  await assert.rejects(gitHub.checkToken('ghu_ok'), (error) => error instanceof GitHubError && error.status === 502);
});

test('a refresh gives the new tokens and their end, and a refused refresh fails with 401', async () => {
  const { calls, fetchFn } = fakeFetch(({ body }) =>
    (body as { refresh_token: string }).refresh_token === 'ghr_ok'
      ? { body: { access_token: 'ghu_new', refresh_token: 'ghr_new', expires_in: 28_800 } }
      : { body: { error: 'bad_refresh_token' } },
  );
  const gitHub = gitHubApi(app, fetchFn, () => 1_000);
  assert.deepEqual(await gitHub.refresh('ghr_ok'), {
    accessToken: 'ghu_new',
    refreshToken: 'ghr_new',
    expiresAt: 1_000 + 28_800_000,
  });
  assert.deepEqual(calls[0]!.body, {
    client_id: 'Iv1.abc',
    client_secret: 'shh',
    grant_type: 'refresh_token',
    refresh_token: 'ghr_ok',
  });
  await assert.rejects(gitHub.refresh('ghr_bad'), (error) => error instanceof GitHubError && error.status === 401);
});

test('the repositories of a user come from each installation, page by page', async () => {
  const page = (count: number, offset: number) =>
    Array.from({ length: count }, (_, index) => ({ full_name: `acme/repo-${offset + index}` }));
  const { calls, fetchFn } = fakeFetch(({ url }) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/user/installations')
      return {
        body: {
          installations: [
            {
              id: 1,
              account: { login: 'acme' },
              permissions: {
                contents: 'write',
                pull_requests: 'write',
                actions: 'read',
              },
            },
            {
              id: 2,
              account: { login: 'alice' },
              permissions: {
                contents: 'read',
                pull_requests: 'write',
                actions: 'write',
              },
            },
          ],
        },
      };
    if (pathname === '/user/installations/1/repositories')
      return { body: { repositories: searchParams.get('page') === '1' ? page(100, 0) : page(1, 100) } };
    return { body: { repositories: [{ full_name: 'alice/dotfiles' }] } };
  });
  const gitHub = gitHubApi(app, fetchFn);
  const repos = await gitHub.repositories('ghu_ok');
  assert.equal(repos.length, 102);
  assert.ok(repos.includes('acme/repo-100'));
  assert.ok(repos.includes('alice/dotfiles'));
  assert.ok(calls.every((call) => call.headers.authorization === 'Bearer ghu_ok'));
  assert.deepEqual(await gitHub.installations('ghu_ok'), [
    { id: 1, account: 'acme', canMerge: true, canRerun: false, canAsk: true },
    { id: 2, account: 'alice', canMerge: false, canRerun: true, canAsk: true },
  ]);
});

test('a merge reads the head, merges with the seen sha, and deletes the branch, all with the token of the user', async () => {
  const { calls, fetchFn } = fakeFetch(({ method }) => {
    if (method === 'GET')
      return { body: { state: 'open', head: { ref: 'feat/a', sha: 'abc', repo: { full_name: 'acme/web' } } } };
    if (method === 'PUT') return { body: { sha: 'merged', merged: true } };
    return { status: 204, body: null };
  });
  const gitHub = gitHubApi(app, fetchFn);
  assert.deepEqual(await gitHub.pullHead('ghu_ok', 'acme/web', 7), {
    ref: 'feat/a',
    sha: 'abc',
    repo: 'acme/web',
    state: 'open',
  });
  assert.equal(await gitHub.merge('ghu_ok', 'acme/web', 7, { method: 'squash', sha: 'abc' }), 'merged');
  await gitHub.deleteBranch('ghu_ok', 'acme/web', 'feat/a');
  assert.deepEqual(
    calls.map(({ method, url }) => `${method} ${new URL(url).pathname}`),
    [
      'GET /repos/acme/web/pulls/7',
      'PUT /repos/acme/web/pulls/7/merge',
      'DELETE /repos/acme/web/git/refs/heads/feat/a',
    ],
  );
  assert.deepEqual(calls[1]!.body, { merge_method: 'squash', sha: 'abc' });
  assert.ok(calls.every((call) => call.headers.authorization === 'Bearer ghu_ok'));
});

test('a refused merge keeps the message of GitHub', async () => {
  const gitHub = gitHubApi(
    app,
    fakeFetch(() => ({ status: 405, body: { message: 'Pull Request is not mergeable' } })).fetchFn,
  );
  await assert.rejects(
    gitHub.merge('ghu_ok', 'acme/web', 7, { method: 'merge', sha: 'abc' }),
    (error) => error instanceof GitHubError && error.status === 405 && error.detail === 'Pull Request is not mergeable',
  );
});

test('the files come page by page, a long patch stops at a line, and a binary file has none', async () => {
  const long = `@@ -1 +1 @@\n${'+line\n'.repeat(MAX_PATCH_CHARS / 6)}+end`;
  const file = (filename: string, patch?: string) => ({ filename, status: 'added', additions: 1, deletions: 0, patch });
  const { calls, fetchFn } = fakeFetch(({ url }) => ({
    body: url.endsWith('&page=1')
      ? [file('long.ts', long), file('logo.png'), ...Array.from({ length: 98 }, (_, i) => file(`${i}.ts`, '+a'))]
      : [file('last.ts', '+z')],
  }));
  const { files, more } = await gitHubApi(app, fetchFn).pullFiles('ghu_ok', 'acme/web', 7);
  assert.equal(calls[0]!.url, 'https://api.github.com/repos/acme/web/pulls/7/files?per_page=100&page=1');
  assert.equal(calls[0]!.headers.authorization, 'Bearer ghu_ok');
  assert.equal(files.length, 101);
  assert.equal(more, false);
  assert.equal(files[0]!.cut, true);
  assert.ok(files[0]!.patch!.length <= MAX_PATCH_CHARS && files[0]!.patch!.endsWith('+line'));
  assert.deepEqual([files[1]!.patch, files[1]!.cut], [null, false]);
  assert.deepEqual([files[100]!.patch, files[100]!.cut], ['+z', false]);
});

test('the files stop at the limit, and the patches at their total size', async () => {
  const patch = '+a\n'.repeat(7_000);
  const { calls, fetchFn } = fakeFetch(() => ({
    body: Array.from({ length: 100 }, () => ({
      filename: 'a.ts',
      status: 'modified',
      additions: 1,
      deletions: 0,
      patch,
    })),
  }));
  const { files, more } = await gitHubApi(app, fetchFn).pullFiles('ghu_ok', 'acme/web', 7);
  assert.equal(calls.length, MAX_FILES / 100);
  assert.equal(files.length, MAX_FILES);
  assert.equal(more, true);
  assert.deepEqual([files[299]!.patch, files[299]!.cut], [null, true]);
});

test('the actions of the phone call GitHub with the token of the user', async () => {
  const { calls, fetchFn } = fakeFetch(({ method }) =>
    method === 'GET' ? { body: { permissions: { pull: true, push: true } } } : { status: 201, body: {} },
  );
  const gitHub = gitHubApi(app, fetchFn);
  assert.equal(await gitHub.canWrite('ghu_ok', 'acme/web'), true);
  await gitHub.rerunFailedJobs('ghu_ok', 'acme/web', 42);
  await gitHub.requestReview('ghu_ok', 'acme/web', 7, 'bob');
  await gitHub.comment('ghu_ok', 'acme/web', 7, '@kento-review review');
  assert.deepEqual(
    calls.map(({ method, url }) => `${method} ${new URL(url).pathname}`),
    [
      'GET /repos/acme/web',
      'POST /repos/acme/web/actions/runs/42/rerun-failed-jobs',
      'POST /repos/acme/web/pulls/7/requested_reviewers',
      'POST /repos/acme/web/issues/7/comments',
    ],
  );
  assert.deepEqual(
    calls.slice(2).map(({ body }) => body),
    [{ reviewers: ['bob'] }, { body: '@kento-review review' }],
  );
  assert.ok(calls.every((call) => call.headers.authorization === 'Bearer ghu_ok'));
});

test('a user that only reads, and an answer with no rights, cannot write', async () => {
  for (const body of [{ permissions: { pull: true, triage: true, push: false } }, {}]) {
    const gitHub = gitHubApi(app, fakeFetch(() => ({ body })).fetchFn);
    assert.equal(await gitHub.canWrite('ghu_ok', 'acme/web'), false);
  }
});
