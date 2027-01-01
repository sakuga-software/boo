// What a piece of the block is before it has a place: its count of cubes, from the size of the pull request, and its
// way to grow, from its type. `layout.ts` makes the shape, in the free space of the block.

export type Cell = readonly [x: number, y: number, z: number];

/**
 * `branch`: feat has arms, `hook`: fix is long with a bend, `twist`: refactor and perf turn at each cube, `brick`:
 * chore, build and ci are compact, `slab`: docs and style are flat, `comb`: test goes up and down.
 */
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
  [0, 2],
  [30, 3],
  [100, 4],
  [250, 5],
  [500, 6],
  [1_000, 7],
  [2_500, 9],
  [6_000, 12],
];

export function cubesOf(lines: number): number {
  let count = SIZES[0]![1];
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

/** What each family likes when it grows by one cube: a positive weight is good. */
export interface Taste {
  /** For each cube of the piece that the new one touches, after the first. */
  touch: number;
  /** The new cube continues from the last one. */
  tip: number;
  /** It continues in the same direction. */
  straight: number;
  /** It goes to another floor. */
  up: number;
}

export const TASTES: Record<Family, Taste> = {
  branch: { touch: -1, tip: -0.6, straight: 0, up: 0.7 },
  hook: { touch: -1.1, tip: 1.3, straight: 0.4, up: 0.6 },
  twist: { touch: -1.1, tip: 1.3, straight: -1.2, up: 1 },
  brick: { touch: 0.9, tip: 0, straight: 0, up: 0.6 },
  slab: { touch: 0.5, tip: 0, straight: 0, up: -0.9 },
  comb: { touch: -0.7, tip: 0.2, straight: 0.6, up: 1.1 },
  free: { touch: 0, tip: 0, straight: 0, up: 0.6 },
};
