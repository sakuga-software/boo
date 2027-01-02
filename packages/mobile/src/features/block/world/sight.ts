import { RAYS } from './city';
import { keyOf } from './shape';
import type { Body } from './world';

// How much of a piece shows from a side of the block, and which pieces hide the rest.

/** A part of a wall of the piece: its size on the screen, in cells, and the pieces in front of it. */
interface Patch {
  size: number;
  hiddenBy: ReadonlySet<Body>;
}

/** The place of the four points of a wall that the camera looks for. */
const POINTS = [0.25, 0.75] as const;
/** The camera must see this much of a piece, in cells, or this part of a small one. */
const ENOUGH = { size: 1.7, part: 0.6 } as const;
const STEP = 0.2;

/** The patches of a piece that its own cubes do not hide. */
function patchesOf(piece: Body, bodies: readonly Body[], n: number, face: number): Patch[] {
  const owners = new Map<number, Body>();
  // The end of a piece that waits for the person sticks out in the next cells.
  for (const body of bodies)
    if (!body.ghost && (body.kind === 'needs' || body.kind === 'ready'))
      for (const cell of body.exits) owners.set(keyOf(...cell), body);
  for (const body of bodies) if (!body.ghost) for (const cell of body.cells) owners.set(keyOf(...cell), body);
  for (const cell of piece.cells) owners.set(keyOf(...cell), piece);
  const high = Math.max(...bodies.flatMap(({ cells }) => cells.map((cell) => cell[1] + 1)));
  const ray = RAYS[face]!;
  /** The pieces between a point and the camera. Undefined: the piece hides this point itself. */
  const between = (point: readonly number[]): Set<Body> | undefined => {
    const found = new Set<Body>();
    let [x, y, z] = point.map((value, axis) => value + ray[axis]! * 0.1) as [number, number, number];
    while (x > -1 && z > -1 && x < n + 1 && z < n + 1 && y < high) {
      const owner = owners.get(keyOf(Math.floor(x), Math.floor(y), Math.floor(z)));
      if (owner === piece) return undefined;
      if (owner) found.add(owner);
      x += ray[0];
      y += ray[1];
      z += ray[2];
    }
    return found;
  };
  const patches: Patch[] = [];
  for (const cell of piece.cells)
    for (const axis of [0, 1, 2] as const) {
      const isFar = ray[axis] > 0;
      const size = Math.abs(ray[axis]) / STEP / POINTS.length ** 2;
      for (const a of POINTS)
        for (const b of POINTS) {
          const point: number[] = [...cell];
          point[axis] = cell[axis] + (isFar ? 1 : 0);
          point[(axis + 1) % 3]! += a;
          point[(axis + 2) % 3]! += b;
          const hiddenBy = between(point);
          if (hiddenBy) patches.push({ size, hiddenBy });
        }
    }
  return patches;
}

const sizeOf = (patches: readonly Patch[]) => patches.reduce((sum, { size }) => sum + size, 0);

/** How much of a piece each of the four sides shows, in cells on the screen. */
export const shownFrom = (piece: Body, bodies: readonly Body[], n: number): number[] =>
  [0, 1, 2, 3].map((face) => sizeOf(patchesOf(piece, bodies, n, face).filter(({ hiddenBy }) => hiddenBy.size === 0)));

/** The fewest pieces that must be almost clear, so that this side shows enough of a piece. */
export function coversOf(piece: Body, bodies: readonly Body[], n: number, face: number): ReadonlySet<Body> {
  const patches = patchesOf(piece, bodies, n, face);
  const enough = Math.min(ENOUGH.size, sizeOf(patches) * ENOUGH.part);
  const clear = new Set<Body>();
  const isSeen = ({ hiddenBy }: Patch, more?: ReadonlySet<Body>) =>
    [...hiddenBy].every((body) => clear.has(body) || more?.has(body));
  while (sizeOf(patches.filter((patch) => isSeen(patch))) < enough) {
    let best: { bodies: ReadonlySet<Body>; gain: number } | undefined;
    for (const patch of patches) {
      if (isSeen(patch)) continue;
      const count = [...patch.hiddenBy].filter((body) => !clear.has(body)).length;
      const gain = sizeOf(patches.filter((other) => !isSeen(other) && isSeen(other, patch.hiddenBy))) / count;
      if (!best || gain > best.gain) best = { bodies: patch.hiddenBy, gain };
    }
    if (!best) break;
    for (const body of best.bodies) clear.add(body);
  }
  return clear;
}
