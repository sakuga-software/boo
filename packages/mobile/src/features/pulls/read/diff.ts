export interface DiffRow {
  kind: 'add' | 'del' | 'same' | 'hunk';
  /** The line with no mark, and with no indentation that all the lines of its hunk have. */
  text: string;
  /** The part of the line that changed, when the line before or after the change is almost the same. */
  changed?: readonly [from: number, to: number];
}

/** A longer line, such as one of a file with no line break, would fill many screens. */
const MAX_CHARS = 600;
const KINDS = { '+': 'add', '-': 'del', '@': 'hunk' } as const;
const isWord = (char: string | undefined) => char !== undefined && /\w/.test(char);

/** The part of `a` that `b` does not have, made longer to full words. */
function changedPart(a: string, start: number, end: number): readonly [number, number] | undefined {
  if (start >= end) return undefined;
  let [from, to] = [start, end];
  while (from > 0 && isWord(a[from - 1]) && isWord(a[from])) from--;
  while (to < a.length && isWord(a[to]) && isWord(a[to - 1])) to++;
  return [from, to];
}

/** Marks what changed between an old line and its new one. Two lines with little in common get no mark. */
function markPair(del: DiffRow, add: DiffRow): void {
  const [a, b] = [del.text, add.text];
  const short = Math.min(a.length, b.length);
  let start = 0;
  while (start < short && a[start] === b[start]) start++;
  let end = 0;
  while (end < short - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const indent = a.length - a.trimStart().length;
  if (Math.max(0, start - indent) + end < (Math.max(a.length, b.length) - indent) * 0.35) return;
  const [old, now] = [changedPart(a, start, a.length - end), changedPart(b, start, b.length - end)];
  if (old) del.changed = old;
  if (now) add.changed = now;
}

function markPairs(rows: readonly DiffRow[]): void {
  for (let at = 0; at < rows.length;) {
    const first = at;
    while (rows[at]?.kind === 'del') at++;
    const middle = at;
    while (rows[at]?.kind === 'add') at++;
    const count = Math.min(middle - first, at - middle);
    for (let i = 0; i < count; i++) markPair(rows[first + i]!, rows[middle + i]!);
    if (at === first) at++;
  }
}

/** Removes the indentation that all the lines of a hunk have: on a phone, it only breaks the lines. */
function outdent(rows: readonly DiffRow[]): void {
  const full = rows.filter(({ text }) => text.trim());
  const indent = Math.min(...full.map(({ text }) => text.length - text.trimStart().length));
  if (indent > 0 && Number.isFinite(indent)) for (const row of rows) row.text = row.text.slice(indent);
}

/** The lines of a patch, ready for a small screen. */
export function diffRows(patch: string): DiffRow[] {
  const hunks: DiffRow[][] = [[]];
  for (const line of patch.replace(/\n$/, '').split('\n')) {
    // `\ No newline at end of file`
    if (line.startsWith('\\')) continue;
    const kind = KINDS[line[0] as keyof typeof KINDS] ?? 'same';
    if (kind === 'hunk') {
      // The line numbers of a hunk say nothing on a phone. The name of the function after them does.
      hunks.push([{ kind, text: line.replace(/^@@[^@]*@@ ?/, '').trim() }], []);
      continue;
    }
    const text = line.slice(1).replace(/\t/g, '  ');
    hunks.at(-1)!.push({ kind, text: text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)} …` : text });
  }
  for (const rows of hunks) {
    if (rows[0]?.kind === 'hunk') continue;
    outdent(rows);
    markPairs(rows);
  }
  const rows = hunks.flat();
  // Nothing is before the first lines: a mark that says nothing only takes their place.
  return rows[0]?.kind === 'hunk' && !rows[0].text ? rows.slice(1) : rows;
}
