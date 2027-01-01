import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { dateOf, type MergedPull } from '@/features/day/day';
import { reportKey } from '@/features/pulls/view';
import { familyOf } from '../world/shape';
import type { Item } from '../world/world';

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
/** The size of a pull request that nobody knows any more: 4 cubes. */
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

/** The merges of a block that the person left. The history of the relay can be late, or not come at all. */
export function withSaved(
  known: ReadonlyMap<string, MergedItem>,
  pieces: readonly Item[],
): ReadonlyMap<string, MergedItem> {
  const next = new Map(known);
  for (const { key, kind, lines, family, seed, mergedAt } of pieces) {
    if (kind !== 'merged' || !mergedAt || next.has(key)) continue;
    const at = key.lastIndexOf('#');
    next.set(key, {
      key,
      kind,
      lines,
      family,
      seed,
      mergedAt,
      repo: key.slice(0, at),
      number: Number(key.slice(at + 1)),
    });
  }
  return next.size === known.size ? known : next;
}

/** The merges leave by groups: one by one, each new piece would make the whole block fall. */
const GROUP = 12;

/** The merges that stay in a block with `open` other pieces, the oldest first: they are the base of the block. */
export function keptMerges(known: ReadonlyMap<string, MergedItem>, open: number, now: Date): MergedItem[] {
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - MERGED_DAYS + 1).getTime();
  const merges = [...known.values()]
    .filter(({ mergedAt }) => Date.parse(mergedAt) >= first)
    .sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt) || (a.key < b.key ? -1 : 1));
  const over = merges.length - Math.max(MIN_MERGED + GROUP, MAX_PIECES - open);
  return over > 0 ? merges.slice(Math.ceil(over / GROUP) * GROUP) : merges;
}

export const mergedOn = (known: ReadonlyMap<string, MergedItem>, date: string): number =>
  [...known.values()].filter(({ mergedAt }) => dateOf(new Date(mergedAt)) === date).length;
