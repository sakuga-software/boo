import { Plan } from '../world/city';
import { FAMILIES, type Cell } from '../world/shape';
import { createWorld, KINDS, worldOf, type Item, type World } from '../world/world';

/** The block as the person left it. */
export interface SavedBlock {
  /** 3: a block with the older structure. Its pieces take new places. */
  version: 3 | 4;
  at: string;
  n: number;
  arrangement: number;
  pieces: (Item & { cells: Cell[] })[];
}

export function saveBlock(world: World, now: Date): SavedBlock {
  const pieces = world.bodies
    .filter(({ leaves }) => !leaves)
    .map(({ key, kind, glyph, lines, family, seed, mergedAt, cells }) => ({
      key,
      kind,
      ...(glyph && { glyph }),
      ...(mergedAt && { mergedAt }),
      lines,
      family,
      seed,
      cells: [...cells],
    }));
  return {
    version: 4,
    at: now.toISOString(),
    n: world.plan.n,

    arrangement: world.arrangement,
    pieces,
  };
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isCell = (cell: unknown): cell is Cell =>
  Array.isArray(cell) && cell.length === 3 && cell.every((part) => isCount(part) && part < 400);

function isPiece(piece: SavedBlock['pieces'][number] | null): boolean {
  return (
    typeof piece?.key === 'string' &&
    KINDS.includes(piece.kind) &&
    FAMILIES.includes(piece.family) &&
    isCount(piece.lines) &&
    isCount(piece.seed) &&
    (piece.mergedAt === undefined || !Number.isNaN(Date.parse(piece.mergedAt))) &&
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
      (saved.version === 3 || saved.version === 4) &&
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
export const restoreWorld = ({ version, n, arrangement, pieces }: SavedBlock, screen: World['screen']): World =>
  version === 3 ? createWorld(pieces, screen) : worldOf(pieces, new Plan(n, arrangement), arrangement, screen);

const AWAY_MS = 10 * 60_000;

/** The pull requests at the time that the person left. */
export interface Visit {
  at: string;
  pieces: readonly Pick<Item, 'key' | 'kind'>[];
}

/** What changed since the person left: `12 merged, 4 new, 1 now needs you`. Nothing for a short time. */
export function awayWords(left: Visit, items: readonly Item[], back: Date): string | undefined {
  if (back.getTime() - Date.parse(left.at) < AWAY_MS) return undefined;
  const before = new Map(left.pieces.map(({ key, kind }) => [key, kind]));
  const count = (test: (item: Item) => boolean) => items.filter(test).length;
  // An older merge can come back in the block when there is room for it: it is no news.
  const merged = count(({ mergedAt }) => mergedAt !== undefined && Date.parse(mergedAt) > Date.parse(left.at));
  const fresh = count(({ key, kind }) => kind !== 'merged' && !before.has(key));
  const needs = count(({ key, kind }) => kind === 'needs' && before.get(key) !== 'needs');
  const words = [
    merged > 0 && `${merged} merged`,
    fresh > 0 && `${fresh} new`,
    needs > 0 && `${needs} now need${needs === 1 ? 's' : ''} you`,
  ].filter(Boolean);
  return words.length > 0 ? words.join(', ') : undefined;
}
