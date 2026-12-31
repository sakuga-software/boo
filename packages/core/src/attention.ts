import type { PullRequestSnapshot } from './github.js';

/** A mark that asks a person to look: a critical change, or a change that needs a human review. */
export interface AttentionMark {
  kind: 'critical' | 'human review';
  /** What the mark names, such as `data migrations`, or the reason. Null if it gives none. */
  text: string | null;
  /** The login of the reviewer. Null if the mark is in the description. */
  by: string | null;
}

const MAX_TEXT = 200;
// Kentō writes "Critical change (data migrations)".
const CRITICAL_CHANGE = /\bcritical change \(([^()\n]{1,120})\)/gi;
// A description starts with "**CRITICAL** — why". The capitals and the bold tell it from the word in a sentence.
const CRITICAL = /\*\*CRITICAL\*\*(?:[ \t]*[—–:-]+[ \t]*([^\n]+))?/g;
// Cubic writes "**Requires human review**: why".
const HUMAN = [
  /\b(?:requires?|needs?)[ \t]+(?:a[ \t]+)?(?:human|manual)[ \t]+review\b(?:\**[ \t]*:[ \t]*\**([^\n]+))?/gi,
  /\b(?:human|manual)[ \t]+review[ \t]+(?:is[ \t]+)?(?:required|needed)\b/gi,
];
// The mark is found first, then the text before it is read. A pattern that reads both is very slow on a long text.
const MAX_CLAUSE = 300;
// A mark that is missed costs more than a false one, so only a clear negation of the same clause counts:
// "does not really need", "no longer needs", "no human review needed". "No issue, needs human review" is a mark.
const CLAUSE_END = /[.;:!?,\n]|\b(?:and|but|so|or|then)\b/i;
const NOT = /(?:^|\s)(?:(?:not|never|\w+n['’]t)\s.*|(?:no|no longer|without)\s+)$/i;

const isDenied = (text: string, at: number) =>
  NOT.test(
    text
      .slice(Math.max(0, at - MAX_CLAUSE), at)
      .split(CLAUSE_END)
      .at(-1)!,
  );

function clean(text: string | undefined): string | null {
  const words = (text ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/\*\*|__/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (words.length <= MAX_TEXT) return words || null;
  return `${words.slice(0, words.lastIndexOf(' ', MAX_TEXT) + 1 || MAX_TEXT).trim()}…`;
}

function marksIn(text: string, by: string | null): AttentionMark[] {
  // A mark in code is a quote, not a mark.
  const prose = text.replace(/```[\s\S]*?(?:```|$)/g, '').replace(/`[^`\n]*`/g, '');
  const human = HUMAN.flatMap((mark) => [...prose.matchAll(mark)]).filter(({ index }) => !isDenied(prose, index));
  return [
    ...[...prose.matchAll(CRITICAL_CHANGE), ...prose.matchAll(CRITICAL)].map(([, why]): AttentionMark => ({
      kind: 'critical',
      text: clean(why),
      by,
    })),
    ...human.map(([, why]): AttentionMark => ({ kind: 'human review', text: clean(why), by })),
  ];
}

/**
 * The marks of the reviews, of the comments and of the description, each one once. A mark stays after a
 * newer review with no mark: that review can have read only the last commits.
 */
export function attentionOf({ reviews, comments, body }: Pick<PullRequestSnapshot, 'reviews' | 'comments' | 'body'>) {
  const found = new Map<string, AttentionMark>();
  const all = [
    ...reviews.flatMap((review) => marksIn(review.body ?? '', review.user?.login ?? null)),
    ...comments.flatMap((comment) => marksIn(comment.body, comment.user?.login ?? null)),
    ...marksIn(body ?? '', null),
  ];
  for (const mark of all) {
    const key = `${mark.kind}:${mark.text?.toLowerCase() ?? ''}`;
    if (!found.has(key)) found.set(key, mark);
  }
  const marks = [...found.values()];
  // A mark with no reason adds nothing beside one of its kind that has a reason.
  return marks.filter(({ kind, text }) => text !== null || !marks.some((other) => other.kind === kind && other.text));
}
