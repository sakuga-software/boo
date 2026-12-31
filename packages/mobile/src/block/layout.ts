import { keyOf, noise, SIDES, TASTES, type Cell, type Family } from './shape';

// The places of the pieces in the block. The block is a full cube with four sides and a top, and it looks finished
// from each of them. A piece does not come with its shape: it grows in the free space. It starts from a side of the
// block, so a turn of the block always shows it, then it goes where the block needs it. The family of the piece
// gives its way to grow. No side can have a hole. The heart of the block can have some, because nobody sees them.

/** A piece in the block: the places of its cubes. */
export interface Place {
  cells: readonly Cell[];
}

export type Axis = 0 | 1 | 2;

export const YAW = 0.72;
export const PITCH = 0.5;
const MAX_CELL = 46;

/** The box around the pieces. `height` starts from the ground. */
export interface Extent {
  x: readonly [from: number, to: number];
  z: readonly [from: number, to: number];
  height: number;
}

export function extentOf(places: Iterable<Place>, n: number): Extent {
  let height = 1;
  for (const { cells } of places) for (const cell of cells) height = Math.max(height, cell[1] + 1);
  return { x: [0, n], z: [0, n], height };
}

/** The size on the screen of a block of cells of 1 point, seen from its first point of view. */
export function screenSize({ x, z, height }: Extent): { width: number; height: number } {
  const [wide, deep] = [x[1] - x[0], z[1] - z[0]];
  return {
    width: wide * Math.cos(YAW) + deep * Math.sin(YAW),
    height: height * Math.cos(PITCH) + (wide * Math.sin(YAW) + deep * Math.cos(YAW)) * Math.sin(PITCH),
  };
}

/** The size of a cell on the screen, to show the whole block. */
export function cellSize(extent: Extent, screen: { width: number; height: number }): number {
  const size = screenSize(extent);
  // A piece that sticks out needs some room on each side.
  return Math.min(MAX_CELL, (screen.height * 0.82) / size.height, (screen.width * 0.8) / size.width);
}

/** Is this column on one of the four sides of the block? */
const isSide = (x: number, z: number, n: number) => x === 0 || z === 0 || x === n - 1 || z === n - 1;

/** The side of the ground that makes the block the nearest to a cube, with the largest cells. */
export function groundOf(sizes: readonly number[], screen: { width: number; height: number }): number {
  const total = sizes.reduce((sum, cubes) => sum + cubes, 0);
  let best = { n: MIN_GROUND, size: 0 };
  for (let n = MIN_GROUND; n <= 14; n++) {
    const height = total / (n * n);
    // A block that is wider than high is a plate.
    if (n > MIN_GROUND && height < n * 0.8) break;
    const size = cellSize({ x: [0, n], z: [0, n], height: Math.ceil(height) + 0.5 }, screen);
    if (size > best.size) best = { n, size };
  }
  return best.n;
}

const MIN_GROUND = 2;

const COST = {
  /** For each cube, the floors under it. */
  floor: 1.1,
  /** The steps between a column and its neighbors: the top of the block stays almost flat. */
  step: 0.45,
  /** The same for the last pieces of a new block: they make a clean top. */
  topStep: 1.1,
  /** An empty cell under a cube, in the heart of the block. */
  hole: 0.1,
  touch: 0.2,
  /** One cube more or less on the sides than the part of the sides in the block. */
  side: 0.4,
  /** The piece is on one floor only. Such pieces make rows, as bricks do. */
  flat: 2.4,
  topFlat: 0.3,
  disorder: 1.3,
};
/** How many starts a piece tries, and how many shapes from each one. */
const STARTS = 14;
const SHAPES = 5;

const stepOf = (a: number, b: number) => Math.abs(a - b) ** 1.6;

/** The free space above the pieces. */
class Space {
  /** The first free floor of each column. */
  readonly tops: number[];
  readonly low: number;
  private readonly used: Uint8Array;

  constructor(
    readonly n: number,
    places: readonly Place[],
    room: number,
  ) {
    this.tops = Array<number>(n * n).fill(0);
    for (const { cells } of places)
      for (const [x, y, z] of cells) this.tops[x * n + z] = Math.max(this.tops[x * n + z]!, y + 1);
    this.low = Math.min(...this.tops);
    this.used = new Uint8Array(n * n * (Math.max(...this.tops) + room + 2));
    for (const { cells } of places) for (const cell of cells) this.used[this.at(...cell)] = 1;
  }

  at(x: number, y: number, z: number): number {
    return (y * this.n + x) * this.n + z;
  }

  isIn(x: number, y: number, z: number): boolean {
    return x >= 0 && z >= 0 && x < this.n && z < this.n && y >= 0;
  }

  isUsed(x: number, y: number, z: number): boolean {
    return this.isIn(x, y, z) && this.used[this.at(x, y, z)] === 1;
  }
}

/** One piece that grows from a start, or nothing if it has no room. */
function growFrom(space: Space, start: Cell, count: number, family: Family, seeds: [number, number]) {
  const { n, tops, low } = space;
  const taste = TASTES[family];
  const cells: Cell[] = [start];
  const own = new Set([space.at(...start)]);
  // The free floor of each column that the piece already has.
  const raised = new Map([[start[0] * n + start[2], start[1] + 1]]);
  while (cells.length < count) {
    const last = cells.at(-1)!;
    const before = cells.at(-2);
    let best: { score: number; cell: Cell } | undefined;
    const seen = new Set<number>();
    for (const [px, py, pz] of cells)
      for (const [dx, dy, dz] of SIDES) {
        const [x, y, z] = [px + dx, py + dy, pz + dz];
        if (!space.isIn(x, y, z)) continue;
        const at = space.at(x, y, z);
        if (seen.has(at) || own.has(at)) continue;
        seen.add(at);
        const gap = y - (raised.get(x * n + z) ?? tops[x * n + z]!);
        if (gap < 0 || (gap > 0 && isSide(x, z, n))) continue;
        let touches = 0;
        for (const [a, b, c] of SIDES)
          if (space.isIn(x + a, y + b, z + c) && own.has(space.at(x + a, y + b, z + c))) touches++;
        const step = [x - last[0], y - last[1], z - last[2]];
        const isTip = Math.abs(step[0]!) + Math.abs(step[1]!) + Math.abs(step[2]!) === 1;
        const isStraight = isTip && before && step.every((part, i) => part === last[i]! - before[i]!);
        const score =
          (low - y) * 0.8 +
          // To cover a well in the heart is good: the next pieces can then go over it.
          Math.min(gap, 4) * 0.3 +
          (touches - 1) * taste.touch +
          (isTip ? taste.tip : 0) +
          (isStraight ? taste.straight : 0) +
          (dy !== 0 ? taste.up : 0) +
          noise(...seeds, cells.length, at) * 2.4;
        if (!best || score > best.score) best = { score, cell: [x, y, z] };
      }
    if (!best) return undefined;
    const [x, y, z] = best.cell;
    cells.push(best.cell);
    own.add(space.at(x, y, z));
    raised.set(x * n + z, y + 1);
  }
  return { cells, raised };
}

/** How bad the block is with this piece: 0 is a flat block with no hole. */
function costOf(
  space: Space,
  { cells, raised }: { cells: readonly Cell[]; raised: ReadonlyMap<number, number> },
  isTop: boolean,
) {
  const { n, tops, low } = space;
  let [floors, touches, sides] = [0, 0, 0];
  const counts = new Map<number, number>();
  for (const [x, y, z] of cells) {
    floors += y - low;
    if (isSide(x, z, n)) sides++;
    counts.set(x * n + z, (counts.get(x * n + z) ?? 0) + 1);
    for (const [a, b, c] of SIDES) if (space.isUsed(x + a, y + b, z + c)) touches++;
  }
  let [steps, holes] = [0, 0];
  for (const [column, top] of raised) {
    holes += Math.min(4, top - tops[column]! - counts.get(column)!);
    const [x, z] = [Math.floor(column / n), column % n];
    for (const [a, , c] of SIDES) {
      if (a === 0 && c === 0) continue;
      const near = (x + a) * n + z + c;
      if (x + a < 0 || z + c < 0 || x + a >= n || z + c >= n) continue;
      const now = raised.get(near);
      // Two columns of the piece see each other two times.
      steps += (stepOf(top, now ?? tops[near]!) - stepOf(tops[column]!, tops[near]!)) * (now === undefined ? 1 : 0.5);
    }
  }
  const wanted = Math.max(1, (cells.length * 4 * (n - 1)) / (n * n));
  const flat = isTop ? COST.topFlat : COST.flat;
  const isFlat = cells.length > 2 && cells.every((cell) => cell[1] === cells[0]![1]);
  return (
    (floors / Math.sqrt(cells.length)) * COST.floor +
    steps * (isTop ? COST.topStep : COST.step) +
    holes * COST.hole -
    touches * COST.touch +
    Math.abs(sides - wanted) * COST.side +
    (isFlat ? flat : 0)
  );
}

export interface Seedling {
  family: Family;
  /** The count of cubes. */
  count: number;
  seed: number;
  /** The piece waits for the person: it starts from one of the two sides in front. */
  inFront?: boolean;
  /** One of the last pieces of a new block. */
  isTop?: boolean;
}

/** Grows a piece on the others, at the place and with the shape that the block needs the most. */
export function placeOf(
  { family, count, seed, inFront, isTop = false }: Seedling,
  places: readonly Place[],
  n: number,
): Place {
  const space = new Space(n, places, count);
  const starts: { cell: Cell; order: number }[] = [];
  for (let x = 0; x < n; x++)
    for (let z = 0; z < n; z++) {
      if (!isSide(x, z, n) || (inFront && x < n - 1 && z < n - 1)) continue;
      const y = space.tops[x * n + z]!;
      starts.push({ cell: [x, y, z], order: y + noise(seed, x, z) });
    }
  starts.sort((a, b) => a.order - b.order);
  let best: { cost: number; cells: Cell[] } | undefined;
  starts.slice(0, STARTS).forEach(({ cell }, index) => {
    for (let shape = 0; shape < SHAPES; shape++) {
      const grown = growFrom(space, cell, count, family, [seed, index * SHAPES + shape]);
      if (!grown) continue;
      const cost = costOf(space, grown, isTop) + noise(seed, index, shape, 5) * COST.disorder;
      if (!best || cost < best.cost) best = { cost, cells: grown.cells };
    }
  });
  // A piece can always go up from its start, so there is always one.
  return { cells: best!.cells };
}

/** The part of the four sides that is full, under the top of each column: 1 is a block with no hole to see. */
export function fullnessOf(places: readonly Place[], n: number): number {
  const tops = new Map<number, number>();
  let count = 0;
  for (const { cells } of places)
    for (const [x, y, z] of cells) {
      if (!isSide(x, z, n)) continue;
      count++;
      tops.set(x * n + z, Math.max(tops.get(x * n + z) ?? 0, y + 1));
    }
  const space = [...tops.values()].reduce((sum, top) => sum + top, 0);
  return space === 0 ? 1 : count / space;
}

/** How many cells a piece falls when the pieces under it leave. */
export function fallOf({ cells }: Place, others: readonly Place[]): number {
  const used = new Set(others.flatMap((other) => other.cells.map((cell) => keyOf(...cell))));
  let count = Math.min(...cells.map((cell) => cell[1]));
  for (const [x, y, z] of cells) {
    let fall = 0;
    while (fall < count && !used.has(keyOf(x, y - fall - 1, z))) fall++;
    count = fall;
  }
  return count;
}

/** A side of the block: an axis, and its high end (1) or its low end (-1). */
export interface Side {
  axis: Axis;
  end: 1 | -1;
}

/** The two sides in front come first. */
const BLOCK_SIDES: readonly Side[] = [
  { axis: 2, end: 1 },
  { axis: 0, end: 1 },
  { axis: 2, end: -1 },
  { axis: 0, end: -1 },
];

const isOn = (cell: Cell, { axis, end }: Side, n: number) => cell[axis] === (end > 0 ? n - 1 : 0);

/** The sides of the block where a piece shows. */
export const sidesOf = ({ cells }: Place, n: number): Side[] =>
  BLOCK_SIDES.filter((side) => cells.some((cell) => isOn(cell, side, n)));

/** The side where a piece sticks out, the one where it has the most cubes, and the free cells in front of them. */
export function exitsOf({ cells }: Place, n: number): { side: Side; exits: Cell[] } {
  let best: { side: Side; exits: Cell[]; score: number } | undefined;
  BLOCK_SIDES.forEach((side, index) => {
    const on = cells.filter((cell) => isOn(cell, side, n));
    const score = on.length === 0 ? 0 : on.length + (index < 2 ? 1.5 : 0);
    if (best && score <= best.score) return;
    const exits = on.map((cell) => cell.map((at, i) => (i === side.axis ? at + side.end : at)) as unknown as Cell);
    best = { side, exits, score };
  });
  return { side: best!.side, exits: best!.exits };
}
