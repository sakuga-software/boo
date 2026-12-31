// The places of the pieces. The ground of the block is a square of `n` cells that does not change: the
// block only grows up. Each piece has one end on the front (`z`) or on the right (`x`) of the block, so a
// new piece never hides an older one. The high floors can be wider than the ground, to the left (`x` under
// 0) and to the back (`z` under 0): a piece hides nothing there.

export type Cell = [x: number, y: number, z: number];
export type Side = 'front' | 'right';
/** The face of a piece: its width and its height, in cells. */
export type Face = [width: number, height: number];

export interface Place {
  lo: Cell;
  hi: Cell;
  side: Side;
}

/** The face shows how much the pull request changes. Half of our pull requests change less than 281 lines. */
export function faceOf(lines: number, seed: number): Face {
  const tall = seed % 2 === 1;
  if (lines < 100) return [1, 1];
  if (lines < 600) return tall ? [1, 2] : [2, 1];
  if (lines < 2_000) return [2, 2];
  return tall ? [2, 3] : [3, 2];
}

const keyOf = (x: number, y: number, z: number) => `${x},${y},${z}`;

export function cellsOf(places: Iterable<Place>): Set<string> {
  const used = new Set<string>();
  for (const { lo, hi } of places)
    for (let x = lo[0]; x < hi[0]; x++)
      for (let y = lo[1]; y < hi[1]; y++) for (let z = lo[2]; z < hi[2]; z++) used.add(keyOf(x, y, z));
  return used;
}

export const heightOf = (places: Iterable<Place>): number => {
  let height = 0;
  for (const { hi } of places) height = Math.max(height, hi[1]);
  return height;
};

/** How many cells a floor can pass the ground, on each side. A higher floor can be wider. */
export const overhangOf = (n: number, floor: number) =>
  Math.min(floor, Math.max(1, Math.round(n * 0.6)) + Math.floor(floor / 3));

/** The size of the block, in cells: `left` and `back` are 0 or less. */
export interface Extent {
  left: number;
  back: number;
  height: number;
}

export function extentOf(places: Iterable<Place>): Extent {
  const extent = { left: 0, back: 0, height: 0 };
  for (const { lo, hi } of places) {
    extent.left = Math.min(extent.left, lo[0]);
    extent.back = Math.min(extent.back, lo[2]);
    extent.height = Math.max(extent.height, hi[1]);
  }
  return extent;
}

// On a very uneven top, a wide piece can have no place where half of it is held: then one cell is enough.
const COST = { floor: 100, hole: 35, disorder: 40, weak: 10_000 };

/** A piece that passes the ground a little is good. Far from it, the pieces would make an arm. */
const outCost = (cells: number) => (cells > 0 ? 25 * cells - 55 : 0);

/** The smallest ground: the widest piece has a place on its right side, which is one cell shorter. */
const MIN_GROUND = 4;

/**
 * The place where a piece of this face falls, with nothing above it. Half of the piece or more rests on the
 * ground or on other pieces: the pieces under it do not decide its size. A low place is better, and a place
 * out of the ground too, so the block is not a pyramid. `seed` adds some disorder, so its top is not flat.
 */
export function placeOf(face: Face, seed: number, places: readonly Place[], n: number): Place {
  const used = cellsOf(places);
  const top = heightOf(places);
  const [width, height] = face;
  const out = overhangOf(n, top);
  let best: { cost: number; place: Place } | undefined;
  for (const side of ['front', 'right'] as const) {
    // The cell of the face at `at`. The front and the right show only this cell of a deep piece.
    const cell = (at: number, y: number) => (side === 'front' ? keyOf(at, y, n - 1) : keyOf(n - 1, y, at));
    for (let at = -out; at + width <= (side === 'front' ? n : n - 1); at++)
      for (let y = 0; y <= top; y++) {
        let free = true;
        let held = 0;
        for (let i = at; i < at + width && free; i++) {
          for (let up = y; up < top && free; up++) free = !used.has(cell(i, up));
          if (y === 0 ? i >= 0 : used.has(cell(i, y - 1))) held++;
        }
        if (!free || held === 0 || -at > overhangOf(n, y)) continue;
        const disorder = (at * 5 + y * 3 + (side === 'front' ? 6 : 0) + seed * 11 + 7 * n) % 7;
        const weak = held * 2 < width ? COST.weak : 0;
        const cost = weak + y * COST.floor + (width - held) * COST.hole + outCost(-at) + disorder * COST.disorder;
        if (best && cost >= best.cost) continue;
        const lo: Cell = side === 'front' ? [at, y, n - 1] : [0, y, at];
        const hi: Cell = side === 'front' ? [at + width, y + height, n] : [n, y + height, at + width];
        best = { cost, place: { lo, hi, side } };
      }
  }
  return best!.place;
}

/** How many cells a piece falls when the pieces under it leave. */
export function fallOf(place: Place, others: readonly Place[]): number {
  const used = cellsOf(others);
  const free = (y: number) => {
    if (y < 0) return false;
    for (let x = place.lo[0]; x < place.hi[0]; x++)
      for (let z = place.lo[2]; z < place.hi[2]; z++) if (used.has(keyOf(x, y, z))) return false;
    return true;
  };
  let count = 0;
  while (free(place.lo[1] - count - 1)) count++;
  return count;
}

export const YAW = 0.72;
export const PITCH = 0.5;
const MAX_CELL = 46;

/** The size on the screen of a block of cells of 1 point, seen from its first point of view. */
export function screenSize(n: number, { left, back, height }: Extent): { width: number; height: number } {
  const [x, z] = [n - left, n - back];
  return {
    width: x * Math.cos(YAW) + z * Math.sin(YAW),
    height: height * Math.cos(PITCH) + (x * Math.sin(YAW) + z * Math.cos(YAW)) * Math.sin(PITCH),
  };
}

/** The size of a cell on the screen, to show the whole block. */
export function cellSize(n: number, extent: Extent, screen: { width: number; height: number }): number {
  const size = screenSize(n, extent);
  // A piece that sticks out needs some room on each side.
  return Math.min(MAX_CELL, (screen.height * 0.84) / size.height, (screen.width * 0.8) / size.width);
}

/**
 * The ground for pieces of `area` cells of face: the smallest one that keeps the cells almost as large as
 * they can be. The high floors are then wider than the ground.
 */
export function groundOf(area: number, screen: { width: number; height: number }): number {
  const sizes: number[] = [];
  for (let n = MIN_GROUND; n <= 12; n++) {
    // Measured on blocks of 5 to 90 pieces: the floors pass the ground by 2 cells, and 1 cell of 4 is empty.
    const height = Math.ceil((area / (2 * n + 1)) * 1.3);
    const out = Math.min(2, height - 1);
    sizes.push(cellSize(n, { left: -out, back: -out, height }, screen));
  }
  const best = Math.max(...sizes);
  return MIN_GROUND + sizes.findIndex((size) => size >= best * 0.9);
}
