import type { PullRequestReport, ReportJob } from '@sakuga-software/boo-core/report';
import type { JobState } from '@sakuga-software/boo-core/reviewers';
import type { Tone } from '@sakuga-software/boo-core/theme';
import type { IconName } from '@/ui/icons';
import { formatDuration } from '@/ui/time';
import { groupOf } from '../list/triage';

export type { ReportJob };

type Report = Pick<PullRequestReport, 'checks'>;

/** How each state of a job shows, the most urgent first. */
const VIEWS: Record<JobState, { icon: IconName; tone: Tone; word: string }> = {
  failing: { icon: 'x', tone: 'red', word: 'failing' },
  'reviewer error': { icon: 'warn', tone: 'yellow', word: 'bot failed' },
  running: { icon: 'reviewing', tone: 'cyan', word: 'running' },
  waiting: { icon: 'clock', tone: 'yellow', word: 'waiting' },
  passed: { icon: 'check', tone: 'green', word: 'passed' },
  quota: { icon: 'quota', tone: 'gray', word: 'out of quota' },
  cancelled: { icon: 'stale', tone: 'gray', word: 'cancelled' },
  skipped: { icon: 'stale', tone: 'gray', word: 'skipped' },
};
const ORDER = Object.keys(VIEWS) as JobState[];

export const jobView = (state: JobState) => VIEWS[state];

/** The jobs of a pull request, the most urgent first. Undefined: the relay is older than the jobs. */
export function jobsOf(report: Report): ReportJob[] | undefined {
  const jobs = report.checks.jobs as ReportJob[] | undefined;
  // Hermes, the engine of the app, has no `toSorted`.
  return jobs && [...jobs].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
}

/** A count of jobs in one state, with its icon and its tone. */
export interface JobCount {
  state: JobState;
  count: number;
}

/** The jobs that fail, run or wait. */
const UNFINISHED: readonly JobState[] = ['failing', 'reviewer error', 'running', 'waiting'];

export const unfinishedCounts = (jobs: readonly ReportJob[]): JobCount[] =>
  UNFINISHED.map((state) => ({ state, count: jobs.filter((job) => job.state === state).length })).filter(
    ({ count }) => count > 0,
  );

/** `1 failing · 3 running`, or `all 10 passed`. Undefined: no job gives a result. */
export function jobsWords(jobs: readonly ReportJob[]): string | undefined {
  const counts = unfinishedCounts(jobs);
  if (counts.length > 0) return counts.map(({ state, count }) => `${count} ${VIEWS[state].word}`).join(' · ');
  const passed = jobs.filter((job) => job.state === 'passed').length;
  return passed > 0 ? `all ${passed} passed` : undefined;
}

/** The tone of the most urgent state. */
export const jobsTone = (jobs: readonly ReportJob[]): Tone => {
  const first = unfinishedCounts(jobs)[0];
  return first ? VIEWS[first.state].tone : 'green';
};

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** How long a job took (`1:12`), or how long it has run (`for 3 min`). */
export function jobTime(job: ReportJob, now: Date): string | undefined {
  const start = Date.parse(job.startedAt ?? '');
  if (Number.isNaN(start)) return undefined;
  if (job.state === 'running') return `for ${formatDuration(now.getTime() - start)}`;
  if (job.state === 'waiting' || job.state === 'skipped' || !job.completedAt) return undefined;
  const took = Date.parse(job.completedAt) - start;
  return took >= 0 ? clock(took) : undefined;
}

export interface CiView {
  /** The jobs of every open pull request. */
  jobs: ReportJob[];
  /** The pull requests with a job that fails, runs or waits, the most urgent first. */
  unfinished: { report: PullRequestReport; jobs: ReportJob[] }[];
  /** The count of the pull requests with green jobs only. */
  green: number;
}

/** The CI of every open pull request. Undefined: the relay is older than the jobs. */
export function ciView(reports: readonly PullRequestReport[]): CiView | undefined {
  const rows = reports.flatMap((report) => {
    const jobs = groupOf(report) && jobsOf(report);
    return jobs ? [{ report, jobs }] : [];
  });
  if (rows.length === 0) return undefined;
  const urgency = (jobs: ReportJob[]) => ORDER.indexOf(jobs[0]!.state);
  const unfinished = rows
    .filter(({ jobs }) => unfinishedCounts(jobs).length > 0)
    .sort((a, b) => urgency(a.jobs) - urgency(b.jobs));
  const green = rows.filter(
    ({ jobs }) => jobs.some((job) => job.state === 'passed') && unfinishedCounts(jobs).length === 0,
  ).length;
  return { jobs: rows.flatMap(({ jobs }) => jobs), unfinished, green };
}
