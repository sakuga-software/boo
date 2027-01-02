import type { Token, TokenStream } from 'prismjs';
import type { DiffRow } from './diff';
import { tokenize } from './languages';

/** What a part of the code is. The colors are in `code-colors.ts`. */
export type Ink = 'keyword' | 'string' | 'number' | 'name' | 'type' | 'comment';

export interface Span {
  text: string;
  /** Undefined: the color of the text. */
  ink?: Ink;
  /** The part of the line that changed. */
  changed?: true;
}

const INKS: Record<string, Ink> = {
  keyword: 'keyword',
  atrule: 'keyword',
  rule: 'keyword',
  important: 'keyword',
  tag: 'keyword',
  string: 'string',
  'template-string': 'string',
  'triple-quoted-string': 'string',
  'string-literal': 'string',
  char: 'string',
  regex: 'string',
  url: 'string',
  'attr-value': 'string',
  scalar: 'string',
  number: 'number',
  boolean: 'number',
  constant: 'number',
  null: 'number',
  function: 'name',
  'function-variable': 'name',
  property: 'name',
  'attr-name': 'name',
  key: 'name',
  selector: 'name',
  variable: 'name',
  'class-name': 'type',
  builtin: 'type',
  'maybe-class-name': 'type',
  comment: 'comment',
  prolog: 'comment',
  doctype: 'comment',
};
/** What is in these parts is code again. */
const CODE = new Set(['interpolation', 'script', 'plain-text', 'punctuation', 'operator']);

function inkOf({ type, alias }: Token, around: Ink | undefined): Ink | undefined {
  if (CODE.has(type)) return undefined;
  for (const name of [type, ...(typeof alias === 'string' ? [alias] : (alias ?? []))])
    if (Object.hasOwn(INKS, name)) return INKS[name];
  return around;
}

/** The colored parts of each line of a code. */
export function linesOfCode(text: string, language: string): Span[][] {
  const lines: Span[][] = [[]];
  const add = (stream: TokenStream, ink: Ink | undefined): void => {
    if (Array.isArray(stream)) for (const part of stream) add(part, ink);
    else if (typeof stream !== 'string') add(stream.content, inkOf(stream, ink));
    else
      for (const [index, part] of stream.split('\n').entries()) {
        if (index > 0) lines.push([]);
        const line = lines.at(-1)!;
        const last = line.at(-1);
        if (!part) continue;
        if (last && last.ink === ink) last.text += part;
        else line.push({ text: part, ...(ink && { ink }) });
      }
  };
  add(tokenize(text, language), undefined);
  return lines;
}

/** Cuts the spans where the changed part of the line starts and ends. */
function withChange(spans: readonly Span[], [from, to]: readonly [number, number]): Span[] {
  const out: Span[] = [];
  let at = 0;
  for (const span of spans) {
    const end = at + span.text.length;
    for (const [start, stop, changed] of [
      [at, Math.min(end, from), false],
      [Math.max(at, from), Math.min(end, to), true],
      [Math.max(at, to), end, false],
    ] as const)
      if (stop > start)
        out.push({ ...span, text: span.text.slice(start - at, stop - at), ...(changed && { changed: true as const }) });
    at = end;
  }
  return out;
}

/** A diff can start in the middle of a comment: these lines are the rest of one. */
const IN_COMMENT = /^\s*\*(\s(?!.*\{\s*$)|\/|$)/;

/**
 * The colored lines of a part of a diff. The old and the new code are two texts: a removed line must not change the
 * colors of the line that replaces it.
 */
export function spansOf(rows: readonly DiffRow[], language: string | undefined): Span[][] {
  const colored = rows.map(({ text }): Span[] => [{ text }]);
  if (language)
    for (const other of ['del', 'add'] as const) {
      const side = [...rows.keys()].filter((index) => rows[index]!.kind !== other && rows[index]!.kind !== 'hunk');
      const lines = linesOfCode(side.map((index) => rows[index]!.text).join('\n'), language);
      side.forEach((index, line) => (colored[index] = lines[line] ?? []));
    }
  return rows.map(({ text, changed }, index) => {
    const spans: Span[] = IN_COMMENT.test(text) && language ? [{ text, ink: 'comment' }] : colored[index]!;
    return changed ? withChange(spans, changed) : spans;
  });
}
