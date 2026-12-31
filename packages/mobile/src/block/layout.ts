import { keyOf, noise, SIDES, turnsOf, type Cell } from './shape';

// The places of the pieces in the block. A piece falls on the others. It holds to a wall that the person sees,
// the front (the last `z`) or the right (the last `x`), and the rest of it goes in the block. Nothing can come
// before a wall, so no piece hides another one. Among its turns and its places, a piece takes the one where it
// fits best. The high floors can pass the ground to the left and to the back, where a piece hides nothing.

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
  let [x0, x1, z0, z1, height] = [0, n, 0, n, 1];
  for (const { cells } of places)
    for (const [x, y, z] of cells) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z + 1);
      height = Math.max(height, y + 1);
    }
  return { x: [x0, x1], z: [z0, z1], height };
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

/** The cubes that a piece has on a wall, when it goes well in the block. */
const onWall = (cubes: number) => Math.max(1, Math.round(cubes * 0.45));

/** The side of the ground that gives the largest cells to these pieces. The block is a little high. */
export function groundOf(sizes: readonly number[], screen: { width: number; height: number }): number {
  const area = sizes.reduce((sum, cubes) => sum + onWall(cubes), 0);
  const found: number[] = [];
  for (let n = MIN_GROUND; n <= 14; n++) {
    // Measured on blocks of 5 to 100 pieces: a part of the walls stays empty, and the block passes its ground.
    const height = Math.ceil((area / (2 * n)) * 1.25);
    const out = Math.min(1, height - 1);
    found.push(cellSize({ x: [-out, n], z: [-out, n], height }, screen));
  }
  const best = Math.max(...found);
  return MIN_GROUND + found.findIndex((size) => size >= best * 0.87);
}

const MIN_GROUND = 4;

/** How many cells a floor can pass the ground: the high floors can be wider. */
export const overhangOf = (n: number, floor: number): number =>
  Math.min(floor, Math.round(n * 0.4) + Math.floor(floor / 4));

const COST = {
  /** The middle of the piece is one floor higher. */
  floor: 1,
  /** An empty cell that nothing can fill any more, on a wall and in the block. */
  wallHole: 0.6,
  hole: 0.1,
  /** A side that touches another piece: a good place is a place where the piece fits. */
  touch: 0.2,
  /** One cube more or less on the walls than the piece must have. */
  wall: 0.45,
  disorder: 1.5,
};

/** A piece that passes the ground a little is good. Far from it, the pieces would make an arm. */
const outCost = (cells: number) => (cells > 0 ? 0.3 * cells - 0.6 : 0);

const columnOf = (x: number, z: number) => (x + 500) * 1_000 + z + 500;

/** For each column of a piece, its lowest cube. */
function bottomsOf(cells: readonly Cell[]): Cell[] {
  const columns = new Map<number, Cell>();
  for (const cell of cells) {
    const found = columns.get(columnOf(cell[0], cell[2]));
    if (!found || cell[1] < found[1]) columns.set(columnOf(cell[0], cell[2]), cell);
  }
  return [...columns.values()];
}

/** The place where a piece falls. `seed` adds some disorder: two blocks are never the same. */
export function placeOf(cells: readonly Cell[], seed: number, places: readonly Place[], n: number): Place {
  const used = new Set<number>();
  // The first floor with nothing on it nor above it, for each column of the block.
  const floors = new Map<number, number>();
  let top = 0;
  for (const place of places)
    for (const [x, y, z] of place.cells) {
      used.add(keyOf(x, y, z));
      floors.set(columnOf(x, z), Math.max(floors.get(columnOf(x, z)) ?? 0, y + 1));
      top = Math.max(top, y + 1);
    }
  const last = n - 1;
  const wanted = onWall(cells.length);
  const out = overhangOf(n, top + 1);
  let best: { cost: number; cells: Cell[] } | undefined;
  turnsOf(cells).forEach((turn, index) => {
    const bottoms = bottomsOf(turn);
    const [wide, deep] = [0, 2].map((i) => Math.max(...turn.map((cell) => cell[i]!)) + 1) as [number, number];
    const middle = turn.reduce((sum, cell) => sum + cell[1] + 0.5, 0) / turn.length;
    const tryAt = (x: number, z: number) => {
      const y = bottoms.reduce((floor, [a, b, c]) => Math.max(floor, (floors.get(columnOf(x + a, z + c)) ?? 0) - b), 0);
      let [cost, held] = [0, false];
      for (const [a, b, c] of bottoms) {
        const [cx, floor, cz] = [x + a, y + b, z + c];
        const passes = Math.max(-cx, -cz, 0);
        if (passes > overhangOf(n, floor)) return;
        const below = floors.get(columnOf(cx, cz)) ?? 0;
        if (below === floor && (floor > 0 || passes === 0)) held = true;
        // Out of the ground, the empty cells under a piece are air.
        else if (passes === 0)
          cost += Math.min(3, floor - below) * (cx === last || cz === last ? COST.wallHole : COST.hole);
      }
      if (!held) return;
      let walls = 0;
      for (const [a, b, c] of turn) {
        if (x + a === last || z + c === last) walls++;
        for (const [da, db, dc] of SIDES) if (used.has(keyOf(x + a + da, y + b + db, z + c + dc))) cost -= COST.touch;
      }
      cost +=
        (y + middle) * COST.floor +
        Math.abs(walls - wanted) * COST.wall +
        outCost(Math.max(-x, -z)) +
        noise(seed, x, z, index) * COST.disorder;
      if (!best || cost < best.cost) best = { cost, cells: turn.map(([a, b, c]): Cell => [x + a, y + b, z + c]) };
    };
    // One side of the piece is on a wall.
    for (let x = -out; x + wide <= n; x++) tryAt(x, n - deep);
    for (let z = -out; z + deep < n; z++) tryAt(n - wide, z);
  });
  return { cells: best!.cells };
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

/** The wall where a piece sticks out, the one where it has the most cubes, and the free cells in front of them. */
export function exitsOf({ cells }: Place, n: number): { axis: Axis; exits: Cell[] } {
  const front = cells.filter((cell) => cell[2] === n - 1).map(([x, y]): Cell => [x, y, n]);
  const right = cells.filter((cell) => cell[0] === n - 1).map(([, y, z]): Cell => [n, y, z]);
  return front.length >= right.length ? { axis: 2, exits: front } : { axis: 0, exits: right };
}
