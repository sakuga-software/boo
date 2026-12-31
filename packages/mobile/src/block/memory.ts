import { FAMILIES, type Cell } from './shape';
import { KINDS, worldOf, type Item, type World } from './world';

/** The block as the person left it. */
export interface SavedBlock {
  version: 1;
  at: string;
  n: number;
  arrangement: number;
  pieces: (Item & { cells: Cell[] })[];
}

export function saveBlock(world: World, now: Date): SavedBlock {
  const pieces = world.bodies
    .filter(({ leaves }) => !leaves)
    .map(({ key, kind, glyph, lines, family, seed, cells }) => ({
      key,
      kind,
      ...(glyph && { glyph }),
      lines,
      family,
      seed,
      cells: [...cells],
    }));
  return { version: 1, at: now.toISOString(), n: world.n, arrangement: world.arrangement, pieces };
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isCell = (cell: unknown): cell is Cell =>
  Array.isArray(cell) && cell.length === 3 && cell.every((part) => Number.isInteger(part) && Math.abs(part) < 400);

function isPiece(piece: SavedBlock['pieces'][number] | null): boolean {
  return (
    typeof piece?.key === 'string' &&
    KINDS.includes(piece.kind) &&
    FAMILIES.includes(piece.family) &&
    isCount(piece.lines) &&
    isCount(piece.seed) &&
    Array.isArray(piece.cells) &&
    piece.cells.length > 0 &&
    piece.cells.every(isCell)
  );
}

/** Reads a saved block. A file that is not one gives `undefined`: the app then makes a new block. */
export function parseBlock(text: string | undefined): SavedBlock | undefined {
  if (!text) return undefined;
  try {
    const saved = JSON.parse(text) as SavedBlock;
    const good =
      saved.version === 1 &&
      !Number.isNaN(Date.parse(saved.at)) &&
      isCount(saved.n) &&
      saved.n > 0 &&
      isCount(saved.arrangement) &&
      Array.isArray(saved.pieces) &&
      saved.pieces.every(isPiece);
    return good ? saved : undefined;
  } catch {
    return undefined;
  }
}

/** The block that the person left, on this screen. */
export const restoreWorld = ({ n, arrangement, pieces }: SavedBlock, screen: World['screen']): World =>
  worldOf(pieces, n, arrangement, screen);

const AWAY_MS = 10 * 60_000;

/** What changed since the person left: `12 merged, 4 new, 1 needs you`. Nothing for a short time. */
export function awayWords(saved: SavedBlock, items: readonly Item[], now: Date): string | undefined {
  if (now.getTime() - Date.parse(saved.at) < AWAY_MS) return undefined;
  const before = new Map(saved.pieces.map(({ key, kind }) => [key, kind]));
  const count = (test: (item: Item) => boolean) => items.filter(test).length;
  const merged = count(({ key, kind }) => kind === 'merged' && before.get(key) !== 'merged');
  const fresh = count(({ key, kind }) => kind !== 'merged' && !before.has(key));
  const needs = count(({ key, kind }) => kind === 'needs' && before.get(key) !== 'needs');
  const words = [
    merged > 0 && `${merged} merged`,
    fresh > 0 && `${fresh} new`,
    needs > 0 && `${needs} now need${needs === 1 ? 's' : ''} you`,
  ].filter(Boolean);
  return words.length > 0 ? words.join(', ') : undefined;
}
