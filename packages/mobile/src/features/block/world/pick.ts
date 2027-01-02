import type { Axis } from './layout';
import { keyOf, type Cell } from './shape';
import type { Body, World } from './world';

// Finds the piece under a finger. The graphics chip draws the block, and tells nothing about a tap.

export type Point = [x: number, y: number];

/** The outline of a face on the screen. */
export interface Target {
  key: string;
  /** The piece needs the person, or can merge: a finger near it is for it. */
  waits: boolean;
  points: Point[];
}

const AXES = [0, 1, 2] as const;
const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

const moved = ([x, y, z]: Cell, axis: Axis, step: number): Cell => [
  x + (axis === 0 ? step : 0),
  y + (axis === 1 ? step : 0),
  z + (axis === 2 ? step : 0),
];
/** The person sees through this piece, so a finger goes through it too. */
const isClear = ({ ghost, veiled }: Body) => ghost || veiled;
const isStill = (body: Body) => !body.leaves && body.wait <= 0 && body.drop === 0;

/** The faces that the camera sees, from the back to the front. A piece that falls has none until it is at its place. */
export function targetsOf({ bodies, camera, screen, dip }: World): Target[] {
  const [ca, sa] = [Math.cos(camera.yaw), Math.sin(camera.yaw)];
  const [cb, sb] = [Math.cos(camera.pitch), Math.sin(camera.pitch)];
  const signs = [sa, sb, ca].map((part) => (part > 0 ? 1 : -1));
  const project = (point: readonly number[]): Point => {
    const [x, y, z] = AXES.map((i) => point[i]! - camera.middle[i]) as [number, number, number];
    return [
      screen.width / 2 + (x * ca - z * sa) * camera.size,
      camera.y + dip - (y * cb - (x * sa + z * ca) * sb) * camera.size,
    ];
  };
  const still = new Set(
    bodies.flatMap((body) => (isStill(body) && !isClear(body) ? body.cells.map((cell) => keyOf(...cell)) : [])),
  );
  const faces: { at: Cell; target: Target }[] = [];
  for (const body of bodies) {
    if (!isStill(body) || isClear(body)) continue;
    const { side, out, key, kind } = body;
    const waits = kind === 'needs' || kind === 'ready';
    /** `part`: how much of the cell the piece has, from the building. */
    const add = (at: Cell, part: number) => {
      const low: number[] = [...at];
      const high = at.map((value) => value + 1);
      if (part < 1 && side.end > 0) high[side.axis] = low[side.axis]! + part;
      else if (part < 1) low[side.axis] = high[side.axis]! - part;
      for (const axis of AXES) {
        const isEnd = part < 1 && axis === side.axis;
        if (isEnd ? signs[axis] !== side.end : still.has(keyOf(...moved(at, axis, signs[axis]!)))) continue;
        const [a, b] = [(axis + 1) % 3, (axis + 2) % 3];
        const points = CORNERS.map(([u, v]) => {
          const point = [0, 0, 0];
          point[axis] = signs[axis]! > 0 ? high[axis]! : low[axis]!;
          point[a] = u ? high[a]! : low[a]!;
          point[b] = v ? high[b]! : low[b]!;
          return project(point);
        });
        faces.push({ at, target: { key, waits, points } });
      }
    };
    for (const cell of body.cells) add(cell, 1);
    if (out > 0.001) for (const cell of body.exits) add(cell, out);
  }
  // All of a face is in its cell of the grid, so the order of the grid is the order of the depth.
  return faces
    .sort(({ at: a }, { at: b }) => (a[1] - b[1]) * signs[1]! || (a[2] - b[2]) * signs[2]! || (a[0] - b[0]) * signs[0]!)
    .map(({ target }) => target);
}

function isInside([x, y]: Point, points: readonly Point[]): boolean {
  let inside = false;
  for (let a = 0, b = points.length - 1; a < points.length; b = a++) {
    const [[ax, ay], [bx, by]] = [points[a]!, points[b]!];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/**
 * The piece under a finger. A finger is larger than a small piece: a piece that waits for the person wins when
 * it is `reach` points away or less, and out of the block the nearest piece in `slop` points counts.
 */
export function pieceAt(targets: readonly Target[], at: Point, slop = 22, reach = 14): string | undefined {
  let inside: Target | undefined;
  let near: { target: Target; distance: number } | undefined;
  let waiting: { target: Target; distance: number } | undefined;
  for (let index = targets.length - 1; index >= 0; index--) {
    const target = targets[index]!;
    const { points } = target;
    if (!inside && isInside(at, points)) inside = target;
    const x = points.reduce((sum, point) => sum + point[0], 0) / points.length;
    const y = points.reduce((sum, point) => sum + point[1], 0) / points.length;
    const distance = Math.hypot(at[0] - x, at[1] - y);
    if (distance <= slop && (!near || distance < near.distance)) near = { target, distance };
    if (target.waits && distance <= Math.min(slop, reach) && (!waiting || distance < waiting.distance))
      waiting = { target, distance };
  }
  if (inside?.waits) return inside.key;
  return (waiting?.target ?? inside ?? near?.target)?.key;
}
