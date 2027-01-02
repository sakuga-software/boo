import type { RelayConnection } from '@sakuga-software/boo-core/relay';
import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import type { IconName } from '@/ui/icons';
import { formatDuration } from '@/ui/time';
import type { Tone } from '@sakuga-software/boo-core/theme';
import { jobsOf, type ReportJob } from '../jobs/jobs';

/** What the relay can do in an account. `relay`: it is too old. `permission`: its GitHub App has no permission. */
export type Power = 'yes' | 'relay' | 'permission' | 'unknown';

interface Permissions {
  account: string;
  canRerun?: boolean;
  canAsk?: boolean;
}

/** `unknown`: the relay did not answer yet. Then an action tries. */
export function powerIn(installations: readonly Permissions[] | undefined, repo: string, key: 'canRerun' | 'canAsk') {
  const owner = repo.slice(0, repo.indexOf('/')).toLowerCase();
  const found = installations?.find(({ account }) => account.toLowerCase() === owner);
  if (!found) return 'unknown';
  if (found[key] === undefined) return 'relay';
  return found[key] ? 'yes' : 'permission';
}

/** The state of the asks of a reviewer, from `GET /state`. A relay older than `POST /ask` gives none. */
export interface AskState {
  can: boolean;
  last: { createdAt: string; outcome: string; reason?: string } | null;
}
export const askStateOf = (reviewer: PullRequestReport['reviewers'][number]): AskState | undefined =>
  (reviewer as { ask?: AskState }).ask;

/** The answer of the relay to an action. */
export type ActionResult =
  | { status: 'done'; jobs: string[]; refused?: string }
  /** The relay cannot do it, and GitHub can: an old relay, or an App with no permission. */
  | { status: 'github'; message: string }
  | { status: 'failed'; message: string }
  | { status: 'expired' };

const TIMEOUT_MS = 30_000;

/** Sends `POST /rerun` or `POST /ask`. A redirect could send the session token to another host, so it is refused. */
export async function postAction(
  connection: RelayConnection,
  fetchFn: typeof fetch,
  path: '/rerun' | '/ask',
  request: { repo: string; number: number; sha: string; reviewer?: string },
  timeoutMs = TIMEOUT_MS,
): Promise<ActionResult> {
  let response: Response;
  try {
    response = await fetchFn(`${connection.url}${path}`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${connection.session}` },
      body: JSON.stringify(request),
    });
  } catch (error) {
    // The relay can do the action and its answer can be lost: the person must look before a second try.
    const message =
      error instanceof Error && error.name === 'TimeoutError'
        ? `No answer in ${timeoutMs / 1000} s. Look at GitHub before you try again.`
        : 'The relay did not answer. Check the network.';
    return { status: 'failed', message };
  }
  if (response.status === 401) return { status: 'expired' };
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.status === 202)
    return {
      status: 'done',
      jobs: Array.isArray(body.jobs) ? body.jobs.filter((name): name is string => typeof name === 'string') : [],
      ...(typeof body.refused === 'string' && { refused: body.refused }),
    };
  // Each refusal of these routes has a code. A 404 with none is a relay with no such route.
  if (response.status === 404 && body.code === undefined) return { status: 'github', message: WHY_GITHUB.relay };
  if (body.code === 'no-write') return { status: 'github', message: WHY_GITHUB.permission };
  return {
    status: 'failed',
    message: typeof body.error === 'string' ? `${body.error}.` : `The relay answered ${response.status}.`,
  };
}

export const WHY_GITHUB = {
  relay: 'This relay is too old to do it: use GitHub',
  permission: 'The GitHub App of boo does not have the permission: use GitHub',
};

/** An action that the person started on this phone. */
export interface PullAction {
  kind: 'rerun' | 'ask';
  /** The login of the reviewer of an `ask`. */
  reviewer?: string;
  sha: string;
  /** The time of the tap on this phone. */
  at: number;
  /** The jobs of a `rerun`, and the start of their last run, by `jobKey`. */
  before: Record<string, string | null>;
  result?: Exclude<ActionResult, { status: 'expired' }>;
}

export const jobKey = (job: Pick<ReportJob, 'name' | 'workflow'>) => `${job.workflow ?? ''}/${job.name}`;

/** The jobs of GitHub Actions that failed. Another check cannot run again from here. */
export const rerunnable = (report: PullRequestReport): ReportJob[] =>
  (jobsOf(report) ?? []).filter(
    (job) => job.workflow !== null && (job.state === 'failing' || job.state === 'reviewer error'),
  );

/** True if a workflow with a failed job still runs: GitHub runs a job again only after its workflow ends. */
export function stillRuns(report: PullRequestReport): boolean {
  const failed = new Set(rerunnable(report).map(({ workflow }) => workflow));
  return (jobsOf(report) ?? []).some(
    ({ workflow, state }) => failed.has(workflow) && (state === 'running' || state === 'waiting'),
  );
}

/** What the card of an action shows. `busy`: it did not end, so the same action must not start again. */
export interface Progress {
  icon: IconName;
  tone: Tone;
  title: string;
  detail?: string;
  busy: boolean;
  /** GitHub can say more, or do the action. */
  github: boolean;
}

const NO_START_MS = 5 * 60_000;
const short = (name: string) => name.replace(/\s*\(.*\)$/, '');
/** `e2e`, or `3 jobs`. */
export const namesOf = (names: readonly string[]) => (names.length === 1 ? short(names[0]!) : `${names.length} jobs`);

/** Where a rerun stands, from the jobs of the last report: a job is new if it left its failed state, or if its start changed. */
export function rerunProgress(action: PullAction, report: PullRequestReport, now: Date): Progress {
  const names = Object.keys(action.before).map((key) => key.slice(key.indexOf('/') + 1));
  const what = namesOf(names);
  const going = { icon: 'reviewing', tone: 'cyan', busy: true, github: false } as const;
  const { result } = action;
  if (!result) return { ...going, title: `Asking GitHub to run ${what} again` };
  if (result.status === 'github')
    return {
      icon: 'external',
      tone: 'gray',
      title: `Run ${what} again on GitHub`,
      detail: result.message,
      busy: false,
      github: true,
    };
  if (result.status !== 'done')
    return {
      icon: 'x',
      tone: 'red',
      title: `Could not run ${what} again`,
      detail: result.message,
      busy: false,
      github: true,
    };
  const part = result.refused && `GitHub refused a part: ${result.refused}`;
  if (report.headSha !== action.sha)
    return {
      icon: 'stale',
      tone: 'gray',
      title: 'A new commit came',
      detail: 'Its own jobs run now',
      busy: false,
      github: false,
    };
  const jobs = (jobsOf(report) ?? []).filter((job) => jobKey(job) in action.before);
  const fresh = jobs.filter((job) => job.state !== 'failing' || job.startedAt !== action.before[jobKey(job)]);
  const unfinished = fresh.filter(({ state }) => state === 'running' || state === 'waiting');
  if (fresh.length === 0) {
    const late = now.getTime() - action.at > NO_START_MS;
    return late
      ? {
          icon: 'clock',
          tone: 'yellow',
          title: `No start yet: ${what}`,
          detail: 'GitHub took the request 5 minutes ago or more',
          busy: false,
          github: true,
        }
      : { ...going, title: `Waiting to run ${what} again`, detail: part ?? 'GitHub has the request' };
  }
  if (unfinished.length > 0 || fresh.length < names.length) {
    const started = unfinished.find(({ state, startedAt }) => state === 'running' && startedAt)?.startedAt;
    const ran = started ? now.getTime() - Date.parse(started) : undefined;
    let time = 'It waits for a free machine';
    if (ran !== undefined) time = ran < 30_000 ? 'It just started' : `For ${formatDuration(ran)}`;
    const ended = fresh.length - unfinished.length;
    const count = names.length > 1 ? `${ended} of ${names.length} ended` : undefined;
    return { ...going, title: `Running ${what} again`, detail: part ?? [count, time].filter(Boolean).join(' · ') };
  }
  const failed = fresh.filter(({ state }) => state === 'failing' || state === 'reviewer error');
  if (failed.length > 0)
    return {
      icon: 'x',
      tone: 'red',
      title: `${namesOf(failed.map(({ name }) => name))} failed again`,
      detail: part ?? 'It is probably not by chance: read the log',
      busy: false,
      github: true,
    };
  const passed = fresh.every(({ state }) => state === 'passed');
  return {
    icon: passed ? 'check' : 'stale',
    tone: passed ? 'green' : 'gray',
    title: passed ? `${what} passed` : `${what} ended with no result`,
    ...(part && { detail: part }),
    busy: false,
    github: !passed,
  };
}

/** Where the ask of a reviewer stands. `busy`: the same ask must not start again. Undefined: nobody asked. */
export interface AskLine {
  words: string;
  tone: Tone;
  busy: boolean;
}

/** The ask that this phone sent wins until the relay reads it. Then the relay gives the answer of the bot. */
export function askLine(
  reviewer: PullRequestReport['reviewers'][number],
  action: PullAction | undefined,
  now: Date,
): AskLine | undefined {
  const last = askStateOf(reviewer)?.last ?? undefined;
  const asks = reviewer.mark === 'requested' || reviewer.mark === 'reviewing';
  if (action && !action.result) return { words: 'asking…', tone: 'cyan', busy: true };
  if (action?.result?.status === 'github' && !asks) return { words: action.result.message, tone: 'gray', busy: false };
  if (action?.result?.status === 'failed' && !asks)
    return { words: `not asked · ${action.result.message}`, tone: 'red', busy: false };
  if (reviewer.onHead || asks) return undefined;
  if (last?.outcome === 'acknowledged') return { words: 'it reads the new commit', tone: 'cyan', busy: true };
  if (last?.outcome === 'asked') return { words: 'asked · no answer yet', tone: 'cyan', busy: true };
  // The relay did not read the ask of this phone yet: an older outcome is not its answer.
  if (action && now.getTime() - action.at < NO_START_MS)
    return { words: 'asked · no answer yet', tone: 'cyan', busy: true };
  if (last?.outcome === 'failed')
    return { words: `could not review${last.reason ? ` · ${last.reason}` : ''}`, tone: 'red', busy: false };
  if (last?.outcome === 'stale') return { words: 'asked · it never answered', tone: 'yellow', busy: false };
  return undefined;
}
