// The places of the pieces. The ground of the block is a square of `n` cells that does not change: the
// block only grows up. Each piece has one end on the front (`z`) or on the right (`x`) of the block, so a
// new piece never hides an older one.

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

const FALLEN = { ground: 100, hole: 1_000, disorder: 45 };

/**
 * The place where a piece of this face falls. It rests on the ground or on other pieces, with nothing above
 * it. A low place is better, and `seed` adds some disorder, so the top of the block is not flat.
 */
export function placeOf(face: Face, seed: number, places: readonly Place[], n: number): Place {
  const used = cellsOf(places);
  const top = heightOf(places);
  const [width, height] = [Math.min(face[0], n - 1), face[1]];
  let best: { cost: number; place: Place } | undefined;
  for (const side of ['front', 'right'] as const)
    for (let at = 0; at + width <= (side === 'front' ? n : n - 1); at++)
      for (let y = 0; y <= top; y++) {
        const lo: Cell = side === 'front' ? [at, y, n - 1] : [0, y, at];
        const hi: Cell = side === 'front' ? [at + width, y + height, n] : [n, y + height, at + width];
        let free = true;
        let holes = 0;
        for (let x = lo[0]; x < hi[0] && free; x++)
          for (let z = lo[2]; z < hi[2] && free; z++) {
            for (let up = y; up < top && free; up++) free = !used.has(keyOf(x, up, z));
            if (y > 0 && !used.has(keyOf(x, y - 1, z))) holes++;
          }
        if (!free || holes === (hi[0] - lo[0]) * (hi[2] - lo[2])) continue;
        const disorder = (at * 5 + (side === 'front' ? 6 : 0) + seed) % 7;
        const cost = y * FALLEN.ground + (holes > 0 ? FALLEN.hole : 0) + disorder * FALLEN.disorder + (n - at - width);
        if (!best || cost < best.cost) best = { cost, place: { lo, hi, side } };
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

/** The size of a cell on the screen for a block of `n` by `height` cells, seen from its first point of view. */
export function cellSize(n: number, height: number, screen: { width: number; height: number }): number {
  const tall = height * Math.cos(PITCH) + n * (Math.sin(YAW) + Math.cos(YAW)) * Math.sin(PITCH);
  const wide = n * (Math.sin(YAW) + Math.cos(YAW));
  // A piece that sticks out needs some room on each side.
  return Math.min(MAX_CELL, (screen.height * 0.84) / tall, (screen.width * 0.78) / wide);
}

/** The ground that gives the largest cells to pieces of `area` cells of face. */
export function groundOf(area: number, screen: { width: number; height: number }): number {
  let best = { n: 3, size: 0 };
  for (let n = 3; n <= 14; n++) {
    // The top is not flat, so a part of the last floors is empty.
    const height = Math.ceil((area / (2 * n - 1)) * 1.15);
    const size = cellSize(n, height, screen);
    if (size > best.size + 0.5) best = { n, size };
  }
  return best.n;
}
