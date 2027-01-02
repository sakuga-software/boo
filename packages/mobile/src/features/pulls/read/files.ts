import type { ReadFile } from '@sakuga-software/boo-core/reading';

/** The parts of a change, in the order that a person reads them. */
export const PARTS = ['first', 'code', 'tests', 'docs', 'made'] as const;
export type Part = (typeof PARTS)[number];

export const PART_TITLES: Record<Part, string> = {
  first: 'Look here first',
  code: 'Code',
  tests: 'Tests',
  docs: 'Docs',
  made: 'Made by a tool',
};

/** The paths that always ask for a look before a merge. `many` is for the count of these files. */
export const RISKS: readonly { test: RegExp; label: string; one: string; many: (count: number) => string }[] = [
  {
    test: /(^|\/)migrations?\/|\.sql$/i,
    label: 'Database migration',
    one: 'Changes a database migration',
    many: (count) => `Changes ${count} database migration files`,
  },
  {
    test: /^\.github\/workflows\//,
    label: 'CI workflow',
    one: 'Changes the CI workflows',
    many: () => 'Changes the CI workflows',
  },
];

const MADE: readonly { test: RegExp; word: string }[] = [
  {
    test: /(^|\/)(pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|bun\.lockb?|composer\.lock|Gemfile\.lock|Podfile\.lock|Cargo\.lock|poetry\.lock|uv\.lock|go\.sum)$/i,
    word: 'Lockfile',
  },
  { test: /\.snap$|(^|\/)__snapshots__\//i, word: 'Snapshot' },
  { test: /\.min\.(js|css)$|\.generated\.|(^|\/)__generated__\//i, word: 'Generated' },
];
const TESTS = /(^|\/)(__tests__|tests?|e2e|cypress|playwright)\/|[._-](test|spec)\.\w+$/i;
const DOCS = /\.(mdx?|rst|adoc|txt)$|^docs\//i;

export const riskOf = (path: string): string | undefined => RISKS.find(({ test }) => test.test(path))?.label;

/** What made a file, if a tool did: `Lockfile`, `Snapshot` or `Generated`. */
export const madeBy = (path: string): string | undefined => MADE.find(({ test }) => test.test(path))?.word;

export function partOf(path: string): Part {
  if (riskOf(path)) return 'first';
  if (madeBy(path)) return 'made';
  if (TESTS.test(path)) return 'tests';
  return DOCS.test(path) ? 'docs' : 'code';
}

export const linesOf = (file: Pick<ReadFile, 'additions' | 'deletions'>) => file.additions + file.deletions;

export interface FileGroup {
  part: Part;
  files: ReadFile[];
  lines: number;
}

/** The files of a change by part, the largest ones first. A part with no file is not there. */
export function fileGroups(files: readonly ReadFile[]): FileGroup[] {
  return PARTS.flatMap((part) => {
    const own = files.filter(({ path }) => partOf(path) === part);
    if (own.length === 0) return [];
    own.sort((a, b) => linesOf(b) - linesOf(a) || (a.path < b.path ? -1 : 1));
    return [{ part, files: own, lines: own.reduce((sum, file) => sum + linesOf(file), 0) }];
  });
}
