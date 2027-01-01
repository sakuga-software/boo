// The pieces of the block. Each one is made of cubes that touch by a side, as in the Soma cube. The count of
// cubes shows how much the pull request changes, and the family of the shape shows its type. A few rules make
// each shape from its seed, so each pull request has its own piece.

export type Cell = readonly [x: number, y: number, z: number];

/** `branch`: feat, `hook`: fix, `twist`: refactor and perf, `brick`: chore, build and ci, `slab`: docs and style, `comb`: test. */
export const FAMILIES = ['branch', 'hook', 'twist', 'brick', 'slab', 'comb', 'free'] as const;
export type Family = (typeof FAMILIES)[number];

const FAMILY_OF_TYPE: Record<string, Family> = {
  feat: 'branch',
  fix: 'hook',
  hotfix: 'hook',
  revert: 'hook',
  refactor: 'twist',
  perf: 'twist',
  chore: 'brick',
  build: 'brick',
  ci: 'brick',
  deps: 'brick',
  docs: 'slab',
  style: 'slab',
  design: 'slab',
  test: 'comb',
  tests: 'comb',
};

/** The family of a title such as `fix(auth): keep the session`. A title with no type has a free shape. */
export function familyOf(title: string): Family {
  const type = /^\s*(\w+)\s*(?:\([^)]*\))?!?\s*:/.exec(title)?.[1]?.toLowerCase() ?? '';
  return Object.hasOwn(FAMILY_OF_TYPE, type) ? FAMILY_OF_TYPE[type]! : 'free';
}

/** The first count of lines of each size, and its count of cubes. Half of our pull requests change less than 281 lines. */
const SIZES: readonly (readonly [lines: number, cubes: number])[] = [
  [0, 1],
  [30, 2],
  [100, 3],
  [250, 4],
  [500, 5],
  [1_000, 6],
  [2_500, 8],
  [6_000, 10],
];

export function cubesOf(lines: number): number {
  let count = 1;
  for (const [from, cubes] of SIZES) if (lines >= from) count = cubes;
  return count;
}

/** A number from 0 to 1 that looks random, and that is always the same for the same values. */
export function noise(...values: number[]): number {
  let hash = 2_166_136_261;
  for (const value of values) {
    hash = Math.imul(hash ^ (value + 1_013), 16_777_619);
    hash ^= hash >>> 13;
  }
  hash = Math.imul(hash ^ (hash >>> 15), 2_246_822_519);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4_294_967_296;
}

export const SIDES: readonly Cell[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export const keyOf = (x: number, y: number, z: number): number => ((y + 50) * 1_000 + z + 500) * 1_000 + x + 500;

/** What each family likes when a cube comes: a positive weight is good. */
interface Taste {
  /** For each cube of the piece that the new one touches, after the first. */
  touch: number;
  /** The new cube continues from the last one. */
  tip: number;
  /** It continues in the same direction. */
  straight: number;
  /** It touches the first cube. */
  hub: number;
  /** It leaves the plane of the piece. */
  deep: number;
  random: number;
}

const TASTES: Record<Exclude<Family, 'comb'>, Taste> = {
  branch: { touch: -3, tip: 0, straight: 0, hub: 2, deep: 0.6, random: 3 },
  hook: { touch: -4, tip: 5, straight: 0.7, hub: 0, deep: -6, random: 2.4 },
  twist: { touch: -4, tip: 5, straight: -2.5, hub: 0, deep: 1.6, random: 2.4 },
  brick: { touch: 2.5, tip: 0, straight: 0, hub: 0, deep: 0, random: 3 },
  slab: { touch: 1.2, tip: 0, straight: 0, hub: 0, deep: -9, random: 3 },
  free: { touch: 0.4, tip: 0, straight: 0, hub: 0, deep: 0.3, random: 3 },
};

/** A bar with teeth on one side. */
function comb(count: number, seed: number): Cell[] {
  const bar = Math.max(1, Math.min(5, Math.ceil(count * 0.6) + (count > 3 && noise(seed) < 0.4 ? 1 : 0)));
  const first = noise(seed, 1) < 0.5 || bar < 3 ? 0 : 1;
  const cells: Cell[] = Array.from({ length: bar }, (_, x): Cell => [x, 0, 0]);
  for (let level = 1; cells.length < count; level++)
    for (let x = first; x < bar && cells.length < count; x += 2) cells.push([x, level, 0]);
  return cells;
}

/** The piece of a pull request, from the point 0. The same seed always gives the same piece. */
export function pieceOf(family: Family, count: number, seed: number): Cell[] {
  if (family === 'comb') return comb(count, seed);
  const taste = TASTES[family];
  const longest = count > 6 ? 4 : 3;
  const cells: Cell[] = [[0, 0, 0]];
  const used = new Set([keyOf(0, 0, 0)]);
  while (cells.length < count) {
    const last = cells.at(-1)!;
    const before = cells.at(-2);
    const lo = [0, 1, 2].map((i) => Math.min(...cells.map((cell) => cell[i]!)));
    const hi = [0, 1, 2].map((i) => Math.max(...cells.map((cell) => cell[i]!)));
    let best: { score: number; cell: Cell } | undefined;
    for (const [x, y, z] of cells)
      for (const [dx, dy, dz] of SIDES) {
        const cell: Cell = [x + dx, y + dy, z + dz];
        if (used.has(keyOf(...cell))) continue;
        if (cell.some((at, i) => Math.max(hi[i]!, at) - Math.min(lo[i]!, at) >= longest)) continue;
        const touches = SIDES.filter(([a, b, c]) => used.has(keyOf(cell[0] + a, cell[1] + b, cell[2] + c))).length;
        const step = cell.map((at, i) => at - last[i]!);
        const isTip = step.reduce((sum, part) => sum + Math.abs(part), 0) === 1;
        const isStraight = isTip && before && step.every((part, i) => part === last[i]! - before[i]!);
        const flat = lo.map((from, i) => from === hi[i]).filter(Boolean).length;
        const isDeep = flat === 1 && lo.some((from, i) => from === hi[i] && cell[i] !== from);
        const isHub = cell.reduce((sum, part) => sum + Math.abs(part), 0) === 1;
        const score =
          (touches - 1) * taste.touch +
          (isTip ? taste.tip : 0) +
          (isStraight ? taste.straight : 0) +
          (isHub ? taste.hub : 0) +
          (isDeep ? taste.deep : 0) +
          noise(seed, cells.length, ...cell) * taste.random;
        if (!best || score > best.score) best = { score, cell };
      }
    cells.push(best!.cell);
    used.add(keyOf(...best!.cell));
  }
  return cells;
}

/** The piece from the corner 0, with its cubes in order: two turns that look the same are then equal. */
function atCorner(cells: readonly Cell[]): Cell[] {
  const lo = [0, 1, 2].map((i) => Math.min(...cells.map((cell) => cell[i]!)));
  return cells
    .map(([x, y, z]): Cell => [x - lo[0]!, y - lo[1]!, z - lo[2]!])
    .sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
}

/** The turns of a piece in space, each one once: 24 at most. */
export function turnsOf(cells: readonly Cell[]): Cell[][] {
  const found = new Map<string, Cell[]>();
  let turned = [...cells];
  const turn = (use: (cell: Cell) => Cell) => {
    turned = turned.map(use);
  };
  // Six sides can be on the top, and each one has four turns.
  for (let side = 0; side < 6; side++) {
    for (let quarter = 0; quarter < 4; quarter++) {
      const placed = atCorner(turned);
      found.set(placed.join(' '), placed);
      turn(([x, y, z]) => [z, y, -x]);
    }
    if (side % 2 === 0) turn(([x, y, z]) => [x, -z, y]);
    else turn(([x, y, z]) => [-y, x, z]);
  }
  return [...found.values()];
}
