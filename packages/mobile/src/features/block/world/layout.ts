import { PITCH, YAW, type Plan } from './city';
import { keyOf, noise, SIDES, TASTES, type Cell, type Family } from './shape';

// The places of the pieces in the building. The plan (`city.ts`) says which cells it has. A piece does not come with
// its shape: it grows in the free cells of the plan. It starts from a side of the building, so a turn always shows it,
// then it goes where the plan needs it. The family of the piece gives its way to grow. No cell that shows can be a hole.
// The heart can have some, because nobody sees them.

/** A piece in the block: the places of its cubes. */
export interface Place {
  cells: readonly Cell[];
}

export type Axis = 0 | 1 | 2;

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

/** The block is a tower: its ground never has more cells than this on a side, then it only grows up. */
export const MAX_GROUND = 6;
const MIN_GROUND = 2;
/** How many times the block can be higher than wide before it needs a larger ground. */
export const SLIM = 2.5;

/** The part of the ground that a floor of the plan has, as a mean. */
const FULL_PLAN = 0.85;

/** The side of the ground for pieces of these sizes: the smallest one where the tower is not too slim. */
export function groundOf(sizes: readonly number[]): number {
  const total = sizes.reduce((sum, cubes) => sum + cubes, 0);
  let n = MIN_GROUND;
  while (n < MAX_GROUND && total > SLIM * FULL_PLAN * n ** 3) n++;
  return n;
}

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
const STARTS = 10;
const SHAPES = 4;

const stepOf = (a: number, b: number) => Math.abs(a - b) ** 1.6;

/** The free space of the plan, above the pieces. */
class Space {
  /** The first free cell of the plan in each column. */
  readonly tops: number[];
  /** The lowest column, when each one counts from its wanted height. */
  readonly low: number;
  private readonly used: Uint8Array;
  private readonly height: number;

  constructor(
    readonly plan: Plan,
    places: readonly Place[],
    room: number,
  ) {
    const { n } = plan;
    const tops = Array<number>(n * n).fill(0);
    for (const { cells } of places) for (const [x, y, z] of cells) tops[x * n + z] = Math.max(tops[x * n + z]!, y + 1);
    this.height = Math.max(...tops) + room + 8;
    this.tops = tops.map((top, at) => plan.next(Math.floor(at / n), top, at % n));
    this.low = Math.min(...this.tops.map((top, at) => top - plan.lift(Math.floor(at / n), at % n)));
    this.used = new Uint8Array(n * n * this.height);
    for (const { cells } of places) for (const cell of cells) this.used[this.at(...cell)] = 1;
  }

  at(x: number, y: number, z: number): number {
    return (y * this.plan.n + x) * this.plan.n + z;
  }

  isUsed(x: number, y: number, z: number): boolean {
    const { n } = this.plan;
    return x >= 0 && z >= 0 && y >= 0 && x < n && z < n && y < this.height && this.used[this.at(x, y, z)] === 1;
  }

  /** The cells of the plan from a floor to another one, in a column. */
  between(x: number, z: number, from: number, to: number): number[] {
    const floors: number[] = [];
    for (let y = from; y < to; y++) if (this.plan.has(x, y, z)) floors.push(y);
    return floors;
  }
}

/** One piece that grows from a start, or nothing if it has no room. */
function growFrom(space: Space, start: Cell, count: number, family: Family, seeds: [number, number]) {
  const { plan, tops, low } = space;
  const { n } = plan;
  const taste = TASTES[family];
  const cells: Cell[] = [start];
  const own = new Set([space.at(...start)]);
  // The free floor of each column that the piece already has.
  const raised = new Map([[start[0] * n + start[2], plan.next(start[0], start[1] + 1, start[2])]]);
  while (cells.length < count) {
    const last = cells.at(-1)!;
    const before = cells.at(-2);
    let best: { score: number; cell: Cell } | undefined;
    const seen = new Set<number>();
    for (const [px, py, pz] of cells)
      for (const [dx, dy, dz] of SIDES) {
        const [x, y, z] = [px + dx, py + dy, pz + dz];
        if (!plan.has(x, y, z)) continue;
        const at = space.at(x, y, z);
        if (seen.has(at) || own.has(at)) continue;
        seen.add(at);
        const top = raised.get(x * n + z) ?? tops[x * n + z]!;
        if (y < top) continue;
        // A hole must not show: from a side, or from above at the end of a band of floors.
        const holes = y === top ? [] : space.between(x, z, top, y);
        if (holes.some((floor) => plan.isSide(x, floor, z) || !plan.has(x, floor + 1, z))) continue;
        const gap = holes.length;
        let touches = 0;
        for (const [a, b, c] of SIDES)
          if (plan.has(x + a, y + b, z + c) && own.has(space.at(x + a, y + b, z + c))) touches++;
        const step = [x - last[0], y - last[1], z - last[2]];
        const isTip = Math.abs(step[0]!) + Math.abs(step[1]!) + Math.abs(step[2]!) === 1;
        const isStraight = isTip && before && step.every((part, i) => part === last[i]! - before[i]!);
        const score =
          (low + plan.lift(x, z) - y) * 0.8 +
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
    raised.set(x * n + z, plan.next(x, y + 1, z));
  }
  return { cells, raised };
}

/** How bad the building is with this piece: 0 is the roofline of the plan, with no hole. */
function costOf(
  space: Space,
  { cells, raised }: { cells: readonly Cell[]; raised: ReadonlyMap<number, number> },
  isTop: boolean,
) {
  const { plan, tops, low } = space;
  const { n } = plan;
  let [floors, touches, sides] = [0, 0, 0];
  const counts = new Map<number, number>();
  for (const [x, y, z] of cells) {
    floors += Math.max(0, y - low - plan.lift(x, z));
    if (plan.isSide(x, y, z)) sides++;
    counts.set(x * n + z, (counts.get(x * n + z) ?? 0) + 1);
    for (const [a, b, c] of SIDES) if (space.isUsed(x + a, y + b, z + c)) touches++;
  }
  let [steps, holes] = [0, 0];
  for (const [column, top] of raised) {
    const [x, z] = [Math.floor(column / n), column % n];
    holes += Math.min(4, space.between(x, z, tops[column]!, top).length - counts.get(column)!);
    for (const [a, , c] of SIDES) {
      if (a === 0 && c === 0) continue;
      const near = (x + a) * n + z + c;
      if (x + a < 0 || z + c < 0 || x + a >= n || z + c >= n) continue;
      const now = raised.get(near);
      // Two columns of the piece see each other two times.
      const wanted = plan.lift(x, z) - plan.lift(x + a, z + c);
      steps +=
        (stepOf(top - wanted, now ?? tops[near]!) - stepOf(tops[column]! - wanted, tops[near]!)) *
        (now === undefined ? 1 : 0.5);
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
  /** The piece waits for the person: it starts where the first point of view sees it. */
  inFront?: boolean;
  /** One of the last pieces of a new block. */
  isTop?: boolean;
}

/** Grows a piece on the others, at the place and with the shape that the block needs the most. */
export function placeOf(
  { family, count, seed, inFront, isTop = false }: Seedling,
  places: readonly Place[],
  plan: Plan,
): Place {
  const { n } = plan;
  const space = new Space(plan, places, count);
  const starts: { cell: Cell; order: number; rank: number }[] = [];
  for (let x = 0; x < n; x++)
    for (let z = 0; z < n; z++) {
      const y = space.tops[x * n + z]!;
      if (!isHeld([x, y, z], plan, (...cell) => space.isUsed(...cell))) continue;
      let rank = 2;
      if (plan.isSeen(x, y, z, 0)) rank = 0;
      else if ([1, 2, 3].some((face) => plan.isSeen(x, y, z, face))) rank = inFront ? 1 : 0;
      starts.push({ cell: [x, y, z], order: y - plan.lift(x, z) + noise(seed, x, z), rank });
    }
  // Every piece shows from a point of view. Only a building that is not as its plan can have no such start.
  starts.sort((a, b) => a.rank - b.rank || a.order - b.order);
  let best: { cost: number; cells: Cell[] } | undefined;
  for (const [index, { cell, rank }] of starts.entries()) {
    if (best && (index >= STARTS || rank > starts[0]!.rank)) break;
    for (let shape = 0; shape < SHAPES; shape++) {
      const grown = growFrom(space, cell, count, family, [seed, index * SHAPES + shape]);
      if (!grown) continue;
      const cost = costOf(space, grown, isTop) + noise(seed, index, shape, 5) * COST.disorder;
      if (!best || cost < best.cost) best = { cost, cells: grown.cells };
    }
  }
  // The heart of the plan goes up without an end, so there is always room for one.
  return { cells: best!.cells };
}

/** The part of the sides of the plan that is full, under the top of each column: 1 is a building with no hole to see. */
export function fullnessOf(places: readonly Place[], plan: Plan): number {
  const tops = new Map<number, number>();
  const used = new Set<number>();
  for (const { cells } of places)
    for (const [x, y, z] of cells) {
      used.add(keyOf(x, y, z));
      tops.set(x * plan.n + z, Math.max(tops.get(x * plan.n + z) ?? 0, y + 1));
    }
  let [full, all] = [0, 0];
  for (const [column, top] of tops) {
    const [x, z] = [Math.floor(column / plan.n), column % plan.n];
    for (let y = 0; y < top; y++) {
      if (!plan.has(x, y, z) || !plan.isSide(x, y, z)) continue;
      all++;
      if (used.has(keyOf(x, y, z))) full++;
    }
  }
  return all === 0 ? 1 : full / all;
}

/**
 * Something holds this cell: the ground, the cell under it, or the cell beside it where the plan has nothing under
 * it, as for a balcony.
 */
function isHeld([x, y, z]: Cell, plan: Plan, isUsed: (...cell: Cell) => boolean): boolean {
  if (y === 0 || isUsed(x, y - 1, z)) return true;
  if (plan.has(x, y - 1, z)) return false;
  return isUsed(x + 1, y, z) || isUsed(x - 1, y, z) || isUsed(x, y, z + 1) || isUsed(x, y, z - 1);
}

/** How many cells a piece falls when the pieces that hold it leave. */
export function fallOf({ cells }: Place, others: readonly Place[], plan: Plan): number {
  const used = new Set(others.flatMap((other) => other.cells.map((cell) => keyOf(...cell))));
  const isUsed = (...cell: Cell) => used.has(keyOf(...cell));
  const low = Math.min(...cells.map((cell) => cell[1]));
  let fall = 0;
  while (fall < low && !cells.some(([x, y, z]) => isHeld([x, y - fall, z], plan, isUsed))) fall++;
  return fall;
}

/** Does every piece touch the ground, or a piece that does? */
export function isOnGround(places: readonly Place[]): boolean {
  const owners = new Map(places.flatMap((place) => place.cells.map((cell) => [keyOf(...cell), place] as const)));
  const next = places.filter(({ cells }) => cells.some((cell) => cell[1] === 0));
  const seen = new Set(next);
  for (const { cells } of next)
    for (const [x, y, z] of cells)
      for (const [a, b, c] of SIDES) {
        const owner = owners.get(keyOf(x + a, y + b, z + c));
        if (!owner || seen.has(owner)) continue;
        seen.add(owner);
        next.push(owner);
      }
  return seen.size === places.length;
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

const isOn = ([x, y, z]: Cell, { axis, end }: Side, plan: Plan) =>
  plan.shows(x, y, z, axis === 0 ? end : 0, axis === 2 ? end : 0);

/** The sides of the building where a piece shows. */
export const sidesOf = ({ cells }: Place, plan: Plan): Side[] =>
  BLOCK_SIDES.filter((side) => cells.some((cell) => isOn(cell, side, plan)));

/**
 * The side where a piece sticks out, the one where it has the most cubes, and the free cells in front of them.
 * `isUsed`: another piece is in this cell.
 */
export function exitsOf(
  { cells }: Place,
  plan: Plan,
  isUsed: (cell: Cell) => boolean = () => false,
): { side: Side; exits: Cell[] } {
  let best: { side: Side; exits: Cell[]; score: number } | undefined;
  BLOCK_SIDES.forEach((side, index) => {
    const exits = cells
      .filter((cell) => isOn(cell, side, plan))
      .map((cell) => cell.map((at, i) => (i === side.axis ? at + side.end : at)) as unknown as Cell)
      .filter((cell) => !isUsed(cell));
    // The mark of the piece is on this side: one that the first point of view sees comes first.
    const isFront = index < 2 && cells.some((cell) => isOn(cell, side, plan) && plan.isSeen(...cell, 0));
    const score = exits.length === 0 ? 0 : exits.length + (isFront ? 100 : 0);
    if (!best || score > best.score) best = { side, exits, score };
  });
  return { side: best!.side, exits: best!.exits };
}
