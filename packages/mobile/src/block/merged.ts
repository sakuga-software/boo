import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { dateOf, type MergedPull } from '../day/day';
import { reportKey } from '../pulls/view';
import { familyOf } from './shape';
import type { Item } from './world';

/** A merged pull request that stays in the block. */
export interface MergedItem extends Item {
  repo: string;
  number: number;
  mergedAt: string;
}

/** The merges of these last days stay in the block, today included. */
export const MERGED_DAYS = 7;
/** With more pieces than this, they are too small for a finger: the oldest merges leave the block. */
const MAX_PIECES = 64;
const MIN_MERGED = 12;
/** The size of a pull request that nobody knows any more: 3 cubes. */
const UNKNOWN_LINES = 150;

type Merged = Pick<MergedPull, 'repo' | 'number' | 'title' | 'changes'> & { mergedAt: string | null };

/**
 * Adds merges to the ones that the app knows. The relay takes a merged pull request out of its list some
 * minutes later, but its history has it. The first known size stays, so the piece does not change.
 */
export function withMerges(
  known: ReadonlyMap<string, MergedItem>,
  pulls: readonly Merged[],
): ReadonlyMap<string, MergedItem> {
  const next = new Map(known);
  for (const pull of pulls) {
    const key = reportKey(pull);
    const { repo, number, title, changes, mergedAt } = pull;
    if (!mergedAt || next.has(key)) continue;
    const lines = changes ? changes.additions + changes.deletions : UNKNOWN_LINES;
    next.set(key, { key, repo, number, mergedAt, kind: 'merged', lines, family: familyOf(title), seed: number });
  }
  // The same map means the same block: nothing to do for the screen.
  return next.size === known.size ? known : next;
}

export const mergedReports = (reports: readonly PullRequestReport[]) =>
  reports.filter(({ state }) => state === 'merged');

/** The merges that stay in a block with `open` other pieces, the oldest first: they are the base of the block. */
export function keptMerges(known: ReadonlyMap<string, MergedItem>, open: number, now: Date): MergedItem[] {
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - MERGED_DAYS + 1).getTime();
  return [...known.values()]
    .filter(({ mergedAt }) => Date.parse(mergedAt) >= first)
    .sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt) || (a.key < b.key ? -1 : 1))
    .slice(0, Math.max(MIN_MERGED, MAX_PIECES - open))
    .reverse();
}

export const mergedOn = (known: ReadonlyMap<string, MergedItem>, date: string): number =>
  [...known.values()].filter(({ mergedAt }) => dateOf(new Date(mergedAt)) === date).length;
