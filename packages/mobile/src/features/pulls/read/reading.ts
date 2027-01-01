import type { MediaLink, PullReading, ReadFile } from '@sakuga-software/boo-core/reading';
import type { RelayConnection } from '@sakuga-software/boo-core/relay';
import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { displayName } from '@sakuga-software/boo-core/reviewers';
import type { Tone } from '@sakuga-software/boo-core/theme';
import { relayGet } from '@/features/quiet/quiet';
import type { IconName } from '@/ui/icons';
import { blockersOf } from '../detail/blockers';
import { jobsOf, jobsTone, jobsWords } from '../jobs/jobs';

const isReading = (body: unknown): body is PullReading =>
  typeof body === 'object' &&
  body !== null &&
  typeof (body as PullReading).head === 'string' &&
  typeof (body as PullReading).body === 'string' &&
  Array.isArray((body as PullReading).media) &&
  Array.isArray((body as PullReading).files);

// GitHub gives the files of a large pull request in several pages.
const TIMEOUT_MS = 30_000;

export const readPull = (connection: RelayConnection, fetchFn: typeof fetch, repo: string, number: string) =>
  relayGet(
    connection,
    fetchFn,
    `/pull?repo=${encodeURIComponent(repo)}&number=${encodeURIComponent(number)}`,
    isReading,
    TIMEOUT_MS,
  );

export interface Proof {
  icon: IconName;
  tone: Tone;
  text: string;
}

/**
 * The marks that ask a person to look, as lines. A relay older than the marks gives none. The app does not
 * merge less for them: it makes sure that the person sees them.
 */
export const attentionLines = (report: Partial<Pick<PullRequestReport, 'attention'>>): string[] =>
  (report.attention ?? []).map(({ kind, text }) => {
    const title = kind === 'critical' ? 'Critical change' : 'Needs human review';
    return text ? `${title}: ${text}` : title;
  });

export interface Verdict {
  title: string;
  tone: Tone;
  /** The lowest score that a reviewer gave to the head commit. */
  score?: { score: number; total: number };
  proofs: Proof[];
}

const JOB_ICONS: Partial<Record<Tone, IconName>> = { green: 'check', red: 'x' };

const RISKY: readonly { test: RegExp; words: (count: number) => string }[] = [
  {
    test: /(^|\/)migrations?\/|\.sql$/i,
    words: (count) => (count === 1 ? 'Changes a database migration' : `Changes ${count} database migration files`),
  },
  { test: /^\.github\/workflows\//, words: () => 'Changes the CI workflows' },
];

/** The files and the list are not of the same commit: a push came, and one of the two is late. */
export const headsDiffer = (report: Pick<PullRequestReport, 'headSha'>, reading: { head: string }) =>
  report.headSha !== reading.head;

/** The scores of the reviewers on the head commit. A score of an older commit does not speak of this change. */
const headScores = (report: PullRequestReport) =>
  report.reviewers.flatMap(({ login, onHead, score }) =>
    onHead && score ? [{ name: displayName(login), score }] : [],
  );

/**
 * What the known facts say of a merge. It is green only if GitHub and the policy allow the merge, a
 * reviewer gave 4/5 or more to the head commit, and no file and no mark of a review asks for a look. The proofs say why.
 * The checks and the scores of the list say nothing of a head that the list does not have yet.
 */
export function verdictOf(
  report: PullRequestReport,
  reports: readonly PullRequestReport[],
  reading: { head: string; files: readonly Pick<ReadFile, 'path'>[] } | undefined,
): Verdict {
  if (report.state === 'merged') return { title: 'Already merged', tone: 'magenta', proofs: [] };
  if (report.state === 'closed') return { title: 'Closed with no merge', tone: 'gray', proofs: [] };
  const scores = headScores(report);
  let lowest: Verdict['score'];
  for (const { score } of scores)
    if (!lowest || score.score / score.total < lowest.score / lowest.total) lowest = score;
  const good = lowest !== undefined && lowest.score / lowest.total >= 0.8;

  const proofs: Proof[] = scores.map(({ name, score }) => {
    const fine = score.score / score.total >= 0.8;
    return {
      icon: fine ? 'check' : 'warn',
      tone: fine ? 'green' : 'yellow',
      text: `${name} gives ${score.score}/${score.total} to the last commit`,
    };
  });
  if (scores.length === 0) proofs.push({ icon: 'warn', tone: 'yellow', text: 'No score on the last commit' });
  const jobs = jobsOf(report) ?? [];
  const words = jobsWords(jobs);
  if (words) {
    const tone = jobsTone(jobs);
    proofs.push({ icon: JOB_ICONS[tone] ?? 'clock', tone, text: `Checks: ${words}` });
  }
  const blockers = blockersOf(report, reports);
  // The jobs already say that a check fails.
  for (const { icon, tone: color, what } of blockers)
    if (!(words && / fails$/.test(what)))
      proofs.push({ icon, tone: color === 'claude' ? 'yellow' : color, text: what });
  const attention = attentionLines(report);
  proofs.unshift(...attention.map((text): Proof => ({ icon: 'flag', tone: 'yellow', text })));
  let risky = attention.length > 0;
  for (const { test, words: say } of RISKY) {
    const count = reading?.files.filter(({ path }) => test.test(path)).length ?? 0;
    if (count === 0) continue;
    risky = true;
    proofs.push({ icon: 'warn', tone: 'yellow', text: say(count) });
  }

  const differ = reading !== undefined && headsDiffer(report, reading);
  if (differ)
    proofs.unshift({ icon: 'warn', tone: 'yellow', text: 'A new commit came: boo does not have all of it yet' });

  const found = { proofs, ...(lowest && { score: lowest }) };
  if (report.state !== 'ready to merge' || blockers.length > 0) {
    // Red is for a thing that is wrong. A pull request that waits for its checks or its reviewers is yellow.
    const wrong = proofs.some(({ tone }) => tone === 'red');
    return { title: 'Not ready to merge', tone: wrong ? 'red' : 'yellow', ...found };
  }
  if (!reading || differ || !good || risky) return { title: 'Read it before you merge', tone: 'yellow', ...found };
  return { title: 'Looks safe to merge', tone: 'green', ...found };
}

export interface DiffLine {
  kind: 'add' | 'del' | 'same' | 'hunk';
  text: string;
}

/** The lines of a patch. The mark at the start of a line stays: the color is not the only sign. */
export function diffLines(patch: string): DiffLine[] {
  return patch
    .split('\n')
    .filter((line) => !line.startsWith('\\'))
    .map((text) => {
      const kind = ({ '+': 'add', '-': 'del', '@': 'hunk' } as const)[text[0] ?? ''] ?? 'same';
      // The line numbers of a hunk say nothing on a phone. The name of the function after them does.
      return { kind, text: kind === 'hunk' ? text.replace(/^@@[^@]*@@ ?/, '') || '…' : text };
    });
}

/** Why a file shows no line. */
export function noPatch(file: ReadFile): string {
  if (file.cut) return 'Too long for the phone. Open it on GitHub.';
  if (file.additions + file.deletions > 0) return 'GitHub finds this file too large to show.';
  return file.status === 'renamed' ? 'Only its name changes.' : 'No text to show.';
}

/** The media in the order of their use before a merge: the recordings, the pictures, then the files. */
export function sortedMedia(media: readonly MediaLink[]): MediaLink[] {
  const rank = { video: 0, image: 1, file: 2 };
  return [...media].sort((a, b) => rank[a.kind] - rank[b.kind]);
}
