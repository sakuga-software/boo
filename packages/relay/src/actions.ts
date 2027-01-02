import { isReviewerOf, type Bot } from '@sakuga-software/boo-core/actions';
import { activeBots } from '@sakuga-software/boo-core/bots';
import { requestStates, type RequestState } from '@sakuga-software/boo-core/events';
import type { PullRequestSnapshot } from '@sakuga-software/boo-core/github';
import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { isBotLogin, type Check } from '@sakuga-software/boo-core/reviewers';
import type { Settings } from '@sakuga-software/boo-core/settings';
import type { Access } from './access.js';
import { GitHubError, type GitHubApi } from './github.js';
import { HttpError } from './http.js';
import type { Reports, UserState } from './reports.js';
import type { Session } from './sessions.js';
import type { StateStore } from './state-store.js';
import type { Tracker } from './tracker.js';

// An action is some tens of bytes.
export const MAX_ACTION_BYTES = 4 * 1024;
const REPO = /^[\w.-]+\/[\w.-]+$/;
const SHA = /^[0-9a-f]{40}$/i;

type ReportReviewer = PullRequestReport['reviewers'][number];

/** How the relay asks a reviewer for a new pass: a comment that starts a bot, or the review request of GitHub. */
export type Ask = { kind: 'comment'; body: string } | { kind: 'request'; login: string };

/** What the phone knows of the asks of a reviewer. */
export interface AskState {
  /** The relay can ask this reviewer now. */
  can: boolean;
  /** The last ask by comment, and where it stands. Null: nobody asked, or the ask left no comment. */
  last: Pick<RequestState, 'createdAt' | 'outcome' | 'reason'> | null;
}

const KENTO = 'kento-review[bot]';
const nameOf = (login: string) => login.replace(/\[bot\]$/, '');

/** Undefined: the relay does not know how to ask this reviewer. */
export function askOf(login: string, settings: Settings): Ask | undefined {
  const bot = activeBots(settings).find((item) => isReviewerOf(item, { login }));
  if (bot && !bot.custom) return knownAsk(bot);
  if (login === KENTO || (bot && bot.mention === `@${nameOf(login)}`))
    return { kind: 'comment', body: `@${nameOf(login)} review` };
  return isBotLogin(login) ? undefined : { kind: 'request', login };
}

function knownAsk(bot: Bot): Ask | undefined {
  // A mention of @copilot starts its coding agent, which pushes commits. Only the review request is safe.
  if (bot.reviewer) return { kind: 'request', login: bot.logins[0]! };
  return bot.mention ? { kind: 'comment', body: `${bot.mention} ${bot.commands[0]!.command}` } : undefined;
}

const ASKABLE = new Set(['stale', 'to retry', 'skipped', 'paused']);
const WAITING = new Set<RequestState['outcome']>(['asked', 'acknowledged']);

/** Where the asks of a reviewer stand. A bot does not review a commit two times, but a person can read it again. */
export function askStateOf(
  reviewer: Pick<ReportReviewer, 'login' | 'mark' | 'onHead'>,
  requests: readonly RequestState[],
  settings: Settings,
): AskState {
  const last = requests
    .filter(({ bot }) => nameOf(bot) === nameOf(reviewer.login))
    .reduce<RequestState | undefined>((a, b) => (a && a.createdAt > b.createdAt ? a : b), undefined);
  const again = ASKABLE.has(reviewer.mark) || (reviewer.onHead && !isBotLogin(reviewer.login));
  return {
    can: again && !(last && WAITING.has(last.outcome)) && askOf(reviewer.login, settings) !== undefined,
    last: last
      ? {
          createdAt: last.createdAt,
          outcome: last.outcome,
          ...(last.reason && { reason: last.reason }),
        }
      : null,
  };
}

/** The reports with the state of the asks of each reviewer, for the phone. */
export function withAsks(state: UserState, login: string, store: StateStore, now: Date) {
  const settings = store.config(login)?.settings;
  if (!settings) return state;
  return {
    ...state,
    reports: state.reports.map((report) => {
      const snapshot = store.pull(report)?.snapshot;
      if (!snapshot || report.reviewers.length === 0) return report;
      const requests = requestStates(snapshot, settings, now);
      return {
        ...report,
        reviewers: report.reviewers.map((reviewer) => ({
          ...reviewer,
          ask: askStateOf(reviewer, requests, settings),
        })),
      };
    }),
  };
}

/** The workflow runs of GitHub Actions with a job that failed, and the names of these jobs. */
export function failedRuns(report: PullRequestReport, checks: readonly Check[]): { run: number; jobs: string[] }[] {
  const runs = new Map<number, string[]>();
  // The report and the read list the same checks in the same order: `buildReport` gives one job for each check.
  for (const [index, job] of report.checks.jobs.entries()) {
    const check = checks[index];
    const run = check?.name === job.name ? check.run : undefined;
    if (run === undefined || (job.state !== 'failing' && job.state !== 'reviewer error')) continue;
    runs.set(run, [...(runs.get(run) ?? []), job.name]);
  }
  return [...runs].map(([run, jobs]) => ({ run, jobs }));
}

// A double tap, or a second phone, must not post two comments before the relay reads the first one.
const ASK_AGAIN_MS = 2 * 60_000;

export interface ActionDeps {
  gitHub: GitHubApi;
  access: Access;
  store: StateStore;
  reports: Reports;
  tracker: Tracker;
  now: () => number;
}

interface Target {
  repo: string;
  number: number;
  report: PullRequestReport;
  snapshot: PullRequestSnapshot;
  settings: Settings;
}

/**
 * The actions of the phone on a pull request. The phone names only the pull request, the commit that the
 * person saw, and a reviewer. The relay finds the workflow runs and the text of a comment in its own read,
 * so a stolen session cannot run another workflow or post free text.
 *
 * Each action uses the token of the user, after a new read of the rights of this user on the repository.
 * Each refusal has a code: a 404 with no code comes from a relay with no such route.
 */
export function createActions({ gitHub, access, store, reports, tracker, now }: ActionDeps) {
  const running = new Set<string>();
  const asked = new Map<string, number>();

  async function targetOf(session: Session, body: unknown): Promise<Target> {
    const { repo, number, sha } = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
    if (typeof repo !== 'string' || !REPO.test(repo))
      throw new HttpError(400, 'repo must be "owner/name"', 'bad-request');
    if (typeof number !== 'number' || !Number.isInteger(number) || number < 1)
      throw new HttpError(400, 'number must be the number of a pull request', 'bad-request');
    if (typeof sha !== 'string' || !SHA.test(sha))
      throw new HttpError(400, 'sha must be the head commit', 'bad-request');
    const unknown = new HttpError(404, `No pull request ${repo}#${number} for this session`, 'no-pull');
    if (!(await access.repos(session)).has(repo.toLowerCase())) throw unknown;
    const login = session.user.login;
    const report = reports
      .get(login)
      .reports.find((item) => item.repo.toLowerCase() === repo.toLowerCase() && item.number === number);
    const snapshot = store.pull({ repo, number })?.snapshot;
    const settings = store.config(login)?.settings;
    if (!report || !snapshot || !settings) throw unknown;
    if (snapshot.status !== 'open' && snapshot.status !== 'draft')
      throw new HttpError(409, 'This pull request is no longer open', 'refused');
    if (snapshot.head !== sha) throw moved();
    return { repo: report.repo, number, report, snapshot, settings };
  }

  /** Runs `act` with the token of the user, if the user can write to the repository now and the head did not move. */
  async function asWriter<T>(session: Session, target: Target, act: (token: string) => Promise<T>): Promise<T> {
    return access
      .withToken(session, async (token) => {
        const [write, head] = await Promise.all([
          gitHub.canWrite(token, target.repo),
          gitHub.pullHead(token, target.repo, target.number),
        ]).catch((error: unknown) => {
          throw error instanceof GitHubError && error.status !== 401
            ? new HttpError(502, `GitHub did not give the rights of ${session.user.login}`, 'github')
            : error;
        });
        if (!write) throw new HttpError(403, `${session.user.login} cannot write to ${target.repo}`, 'no-right');
        if (head.state !== 'open') throw new HttpError(409, 'This pull request is no longer open', 'refused');
        if (head.sha !== target.snapshot.head) throw moved();
        return act(token);
      })
      .catch((error: unknown) => {
        throw actionError(error);
      });
  }

  const readAgain = ({ repo, number }: Target) =>
    tracker.onChange({
      type: 'pull_request',
      action: 'synchronize',
      repo,
      number,
    });

  async function rerun(session: Session, body: unknown): Promise<{ jobs: string[]; refused: string | null }> {
    const target = await targetOf(session, body);
    const runs = failedRuns(target.report, target.snapshot.checks);
    if (runs.length === 0) throw new HttpError(409, 'No failed job of GitHub Actions on this commit', 'nothing');
    const key = `${target.repo}#${target.number}`.toLowerCase();
    const done = await asWriter(session, target, async (token) => {
      // The guard comes after the check of the rights: a user with no right must not hold it.
      if (running.has(key)) throw new HttpError(409, 'The relay runs these jobs again now', 'too-soon');
      running.add(key);
      try {
        return await rerunEach(token, target.repo, runs);
      } finally {
        running.delete(key);
      }
    });
    readAgain(target);
    return done;
  }

  async function rerunEach(token: string, repo: string, runs: ReturnType<typeof failedRuns>) {
    const jobs: string[] = [];
    let refusal: GitHubError | undefined;
    for (const { run, jobs: names } of runs)
      try {
        await gitHub.rerunFailedJobs(token, repo, run);
        jobs.push(...names);
      } catch (error) {
        // A 401 ends the session, also after a first run that started.
        if (error instanceof GitHubError && error.status === 401) throw error;
        refusal ??= error instanceof GitHubError ? error : new GitHubError(String(error), 502, 'GitHub did not answer');
      }
    if (refusal && jobs.length === 0) throw refusal;
    return { jobs, refused: refusal ? (refusal.detail ?? `GitHub answered ${refusal.status}`) : null };
  }

  async function ask(session: Session, body: unknown): Promise<{ reviewer: string; how: Ask['kind'] }> {
    const target = await targetOf(session, body);
    const login = (body as Record<string, unknown>).reviewer;
    const reviewer = target.report.reviewers.find((item) => item.login === login);
    if (!reviewer) throw new HttpError(404, 'This account does not review this pull request', 'no-reviewer');
    const how = askOf(reviewer.login, target.settings);
    if (!how) throw new HttpError(409, `The relay does not know how to ask ${reviewer.login}`, 'unknown-reviewer');
    const requests = requestStates(target.snapshot, target.settings, new Date(now()));
    if (!askStateOf(reviewer, requests, target.settings).can)
      throw new HttpError(409, `${reviewer.login} has nothing new to review, or reviews now`, 'nothing');
    const key = `${target.repo}#${target.number} ${reviewer.login}`.toLowerCase();
    await asWriter(session, target, async (token) => {
      for (const [old, at] of asked) if (now() - at >= ASK_AGAIN_MS) asked.delete(old);
      if (asked.has(key)) throw new HttpError(409, `${reviewer.login} got a request a moment ago`, 'too-soon');
      asked.set(key, now());
      try {
        if (how.kind === 'comment') await gitHub.comment(token, target.repo, target.number, how.body);
        else await gitHub.requestReview(token, target.repo, target.number, how.login);
      } catch (error) {
        asked.delete(key);
        throw error;
      }
    });
    readAgain(target);
    return { reviewer: reviewer.login, how: how.kind };
  }

  return { rerun, ask };
}

const moved = () => new HttpError(409, 'A new commit came: read the pull request again', 'moved');

/**
 * GitHub answers 403 for a missing permission of the App, and also for a run that cannot start again: it
 * still runs, or it is too old. Only the message tells them apart.
 */
function actionError(error: unknown): unknown {
  if (!(error instanceof GitHubError)) return error;
  if (error.status === 403 && /not accessible by integration/i.test(error.detail ?? ''))
    return new HttpError(403, 'The GitHub App of the relay does not have the permission for this action', 'no-write');
  if ([403, 404, 409, 410, 422].includes(error.status))
    return new HttpError(409, error.detail ?? `GitHub refused (${error.status})`, 'refused');
  return new HttpError(502, `GitHub did not do it: ${error.detail ?? `it answered ${error.status}`}`, 'github');
}
