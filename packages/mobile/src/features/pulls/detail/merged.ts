import type { RelayConnection } from '@sakuga-software/boo-core/relay';
import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { dateOf, readDay, shiftDate, type MergedPull } from '@/features/day/day';
import { phoneZone, relayGet } from '@/features/quiet/quiet';

/** What the app knows of a pull request that left the list. Each part comes when its source answers. */
export interface LeftPull {
  repo: string;
  number: number;
  title?: string;
  state: string;
  base?: string | null;
  url: string;
  mergedAt?: string | null;
  mergedBy?: string | null;
  changes?: PullRequestReport['changes'];
  /** The reviewers and the checks of its last commit. Undefined: no source gives them. */
  reviewers?: PullRequestReport['reviewers'];
  checks?: PullRequestReport['checks'];
}

export const hasLeft = ({ state }: Pick<PullRequestReport, 'state'>) => state === 'merged' || state === 'closed';

const samePull = (a: { repo: string; number: number }, repo: string, number: number) =>
  a.number === number && a.repo.toLowerCase() === repo.toLowerCase();

interface Sources {
  repo: string;
  number: number;
  /** The time of the merge that the block gives. */
  mergedAt?: string;
  /** The report of the list, and the last one before the merge, if this sheet showed it. */
  listed?: PullRequestReport;
  before?: PullRequestReport;
  /** `GET /report` of the relay. */
  read?: PullRequestReport;
  /** The merge in the history of the relay. */
  day?: MergedPull;
}

/** Puts the sources together. The list gives a merge with no reviewer and no check: they come from the others. */
export function leftPull({ repo, number, mergedAt, listed, before, read, day }: Sources): LeftPull {
  const report = read ?? listed;
  const last = read ?? before;
  const merged = Boolean(mergedAt ?? day);
  return {
    repo: report?.repo ?? repo,
    number,
    state: report?.state ?? (merged ? 'merged' : 'unknown'),
    url: report?.url ?? `https://github.com/${repo}/pull/${number}`,
    title: report?.title || day?.title || undefined,
    base: report?.base,
    mergedAt: report?.mergedAt ?? day?.mergedAt ?? mergedAt,
    mergedBy: report?.mergedBy ?? day?.mergedBy,
    changes: report?.changes ?? day?.changes,
    ...(last && { reviewers: last.reviewers, checks: last.checks }),
  };
}

const isReport = (body: unknown): body is { report: PullRequestReport } => {
  const report = (body as { report?: Partial<PullRequestReport> } | null)?.report;
  return typeof report?.state === 'string' && Array.isArray(report.reviewers) && Array.isArray(report.checks?.jobs);
};

/** The relay keeps the history longer, but not the title: an older merge has nothing more to show. */
const DAYS = 7;

export type LeftRead =
  | { status: 'ok'; read?: PullRequestReport; day?: MergedPull }
  | { status: 'expired' }
  | { status: 'failed'; message: string };

/**
 * Reads a pull request that left the list: its report, or its line in the history from a relay with no
 * `GET /report`. `mergedAt` gives the day. With no `mergedAt`, the read goes back day by day.
 */
export async function readLeft(
  connection: RelayConnection,
  fetchFn: typeof fetch,
  { repo, number, mergedAt }: { repo: string; number: number; mergedAt?: string },
  now: Date,
): Promise<LeftRead> {
  const path = `/report?repo=${encodeURIComponent(repo)}&number=${number}`;
  const report = await relayGet(connection, fetchFn, path, isReport);
  if (report.status === 'ok') return { status: 'ok', read: report.value.report };
  if (report.status === 'expired') return report;
  const days = mergedAt
    ? [dateOf(new Date(mergedAt))]
    : Array.from({ length: DAYS }, (_, back) => shiftDate(dateOf(now), -back));
  for (const date of days) {
    const work = await readDay(connection, fetchFn, date, phoneZone());
    if (work.status !== 'ok') return work;
    const day = work.value.merged.find((pull) => samePull(pull, repo, number));
    if (day) return { status: 'ok', day };
  }
  return { status: 'ok' };
}
