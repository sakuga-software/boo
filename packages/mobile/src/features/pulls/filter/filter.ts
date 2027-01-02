import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { groupOf } from '../list/triage';

/** The repositories that the person wants to see, as `owner/name`. Empty: every repository. */
export type Choice = readonly string[];

/** The repository of a key such as `owner/name#12`. */
export const repoOfKey = (key: string) => key.slice(0, key.lastIndexOf('#'));

export const showsRepo = (choice: Choice, repo: string) => choice.length === 0 || choice.includes(repo);

export interface RepoRow {
  repo: string;
  /** The name with no owner, if no other repository has the same one. */
  label: string;
  open: number;
  needs: number;
  ready: number;
}

/**
 * The repositories that the person can choose. `others` has the ones with no pull request in the list: a chosen
 * repository stays here after its last pull request left, so the person can always remove it.
 */
export function repoRows(reports: readonly PullRequestReport[], others: Iterable<string>): RepoRow[] {
  const rows = new Map<string, Omit<RepoRow, 'label'>>();
  const rowOf = (repo: string) => {
    const row = rows.get(repo) ?? { repo, open: 0, needs: 0, ready: 0 };
    rows.set(repo, row);
    return row;
  };
  for (const repo of others) rowOf(repo);
  for (const report of reports) {
    const row = rowOf(report.repo);
    const group = groupOf(report);
    if (!group) continue;
    row.open++;
    if (group !== 'reviewing') row[group]++;
  }
  const nameOf = (repo: string) => repo.slice(repo.indexOf('/') + 1);
  const names = new Map<string, number>();
  for (const repo of rows.keys()) names.set(nameOf(repo), (names.get(nameOf(repo)) ?? 0) + 1);
  return [...rows.values()]
    .map((row) => ({
      ...row,
      label: names.get(nameOf(row.repo)) === 1 ? nameOf(row.repo) : row.repo,
    }))
    .sort((a, b) => a.label.localeCompare(b.label) || (a.repo < b.repo ? -1 : 1));
}

/**
 * The choice after a tap on a repository. The last one that leaves gives every repository. All of them is also « every
 * repository »: a new one then shows too.
 */
export function toggled(choice: Choice, repo: string, rows: readonly Pick<RepoRow, 'repo'>[]): Choice {
  const next = choice.includes(repo) ? choice.filter((other) => other !== repo) : [...choice, repo];
  return rows.every((row) => next.includes(row.repo)) ? [] : next;
}

/** The choice in a few words: the first name, and `+2` for the two others. A long name must not hide the count. */
export function choiceWords(choice: Choice, rows: readonly RepoRow[]): { name: string; more?: string } {
  const chosen = rows.filter(({ repo }) => choice.includes(repo));
  const name = chosen[0]?.label ?? '';
  return chosen.length > 1 ? { name, more: `+${chosen.length - 1}` } : { name };
}

/** How many pull requests need the person in the repositories that do not show. */
export const hiddenNeeds = (choice: Choice, rows: readonly RepoRow[]) =>
  rows.reduce((sum, { repo, needs }) => sum + (showsRepo(choice, repo) ? 0 : needs), 0);

/** A choice read from a file. A file that is not one gives every repository. */
export function parseChoice(text: string | undefined): Choice {
  if (!text) return [];
  try {
    const value: unknown = JSON.parse(text);
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((repo): repo is string => typeof repo === 'string' && repo.includes('/')))];
  } catch {
    return [];
  }
}
