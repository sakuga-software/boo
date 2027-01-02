import type { ReadFile } from '@sakuga-software/boo-core/reading';
import { diffRows, type DiffRow } from './diff';
import { fileGroups, madeBy, PART_TITLES, riskOf } from './files';
import { noPatch } from './reading';

/** What the list draws at one time: some lines of a diff, or a word about what the phone does not have. */
export type Piece = { key: string; rows: DiffRow[]; path: string } | { key: string; note: string };

export interface FileSection {
  key: string;
  file: ReadFile;
  /** Why a person looks at this file first. */
  risk?: string;
  /** What made this file, if a tool did. */
  made?: string;
  folded: boolean;
  /** The title of the group that starts with this file. */
  title?: { text: string; count: number };
  data: readonly Piece[];
}

/** The lines that the list draws and colors at one time. */
export const LINES_AT_ONCE = 24;

/** The diff of a file, in small parts. */
export function piecesOf(file: ReadFile): Piece[] {
  const { path, patch } = file;
  if (patch === null) return [{ key: `${path}:note`, note: noPatch(file) }];
  const rows = diffRows(patch);
  const pieces: Piece[] = [];
  for (let at = 0; at < rows.length; at += LINES_AT_ONCE)
    pieces.push({ key: `${path}:${at}`, path, rows: rows.slice(at, at + LINES_AT_ONCE) });
  if (file.cut) pieces.push({ key: `${path}:note`, note: 'The relay cuts a long diff here. GitHub has the rest.' });
  return pieces;
}

/** The files that a tool made start folded: nobody reads them line by line. */
export const startsFolded = (path: string) => madeBy(path) !== undefined;

/**
 * The files in the order that a person reads them. `toggled` has the files that the person folded or opened: each one
 * is not as it started.
 */
export function sectionsOf(
  files: readonly ReadFile[],
  pieces: ReadonlyMap<string, readonly Piece[]>,
  toggled: ReadonlySet<string>,
): FileSection[] {
  return fileGroups(files).flatMap(({ part, files: own }) =>
    own.map((file, index): FileSection => {
      const { path } = file;
      const risk = riskOf(path);
      const made = madeBy(path);
      const folded = startsFolded(path) !== toggled.has(path);
      return {
        key: path,
        file,
        ...(risk && { risk }),
        ...(made && { made }),
        folded,
        ...(index === 0 && { title: { text: PART_TITLES[part], count: own.length } }),
        data: folded ? [] : (pieces.get(path) ?? []),
      };
    }),
  );
}
