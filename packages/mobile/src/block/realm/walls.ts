import { PITCH, YAW, type Plan } from '../city';
import { markFace } from '../mesh';
import type { Cell } from '../shape';
import type { Color } from '../skins';
import type { Body, Glyph } from '../world';
import { MODE } from './mode';
import type { Vector } from './painter';
import { corners, LAYER, mul, WHITE, type P3, type Pen, type Uv } from './pen';

// What all the worlds share on a wall: the place of a point on it, its blocks and its pictures, and the marks.

/** The cells in use at the end of all the falls. */
export type Used = (x: number, y: number, z: number) => boolean;

export interface Face {
  cell: Cell;
  axis: 0 | 2;
  end: 1 | -1;
}

/** A wall is a little behind the side of its cell: its frame, its windows and its roofs come in front of it. */
export const WALL = -0.05;

/** A point of a wall: `right` and `up` from 0 to 1, as a person in front of it sees them, and `out` from it. */
export const onFace = ({ cell: [x, y, z], axis, end }: Face, right: number, up: number, out = 0): P3 =>
  axis === 2
    ? [x + (end > 0 ? right : 1 - right), y + up, z + (end > 0 ? 1 + out : -out)]
    : [x + (end > 0 ? 1 + out : -out), y + up, z + (end > 0 ? 1 - right : right)];

export const normalOf = ({ axis, end }: Face): Vector => (axis === 0 ? [end, 0, 0] : [0, 0, end]);

/** To the right of a person in front of the wall. */
export const rightOf = ({ axis, end }: Face): Cell => (axis === 2 ? [end, 0, 0] : [0, 0, -end]);

export const isSameFace = (a: Face | undefined, b: Face): boolean =>
  a !== undefined && a.axis === b.axis && a.end === b.end && a.cell.join() === b.cell.join();

interface Slab {
  /** From the left to the right, and from the bottom to the top of the cell. */
  across: readonly [from: number, to: number];
  up: readonly [from: number, to: number];
  out: readonly [from: number, to: number];
  color: Color;
  layer?: number;
  /** The sides to draw, after the front: top, bottom, left, right. */
  sides?: string;
}

/** A block on a wall, such as a post or a beam. */
export function slab(pen: Pen, face: Face, block: Slab): void {
  const { color, layer = LAYER.timber, sides = 'tblr' } = block;
  const [[r0, r1], [u0, u1], [o0, o1]] = [block.across, block.up, block.out];
  const at = (right: number, up: number, out: number) => onFace(face, right, up, out);
  const side = (width: number, height: number, points: P3[]) =>
    pen.poly(points, { color, layer, uv: corners(r0, u0, r0 + width, u0 + height) });
  const [width, height, deep] = [r1 - r0, u1 - u0, o1 - o0];
  side(width, height, [at(r0, u0, o1), at(r1, u0, o1), at(r1, u1, o1), at(r0, u1, o1)]);
  if (sides.includes('t')) side(width, deep, [at(r0, u1, o1), at(r1, u1, o1), at(r1, u1, o0), at(r0, u1, o0)]);
  if (sides.includes('b')) side(width, deep, [at(r0, u0, o0), at(r1, u0, o0), at(r1, u0, o1), at(r0, u0, o1)]);
  if (sides.includes('l')) side(deep, height, [at(r0, u0, o0), at(r0, u0, o1), at(r0, u1, o1), at(r0, u1, o0)]);
  if (sides.includes('r')) side(deep, height, [at(r1, u0, o1), at(r1, u0, o0), at(r1, u1, o0), at(r1, u1, o1)]);
}

interface Picture {
  width: number;
  height: number;
  /** The height of its foot in the cell. */
  low: number;
  glow: number;
  tint?: Color;
  phase?: number;
  /** The place of its middle, from the left. */
  right?: number;
  /** The shadow of somebody at work goes by behind it. */
  hasWorker?: boolean;
}

/** A picture on a wall, such as a window. */
export function picture<Name extends string>(pen: Pen<Name>, face: Face, name: Name, look: Picture): void {
  const { width, height, low, right = 0.5 } = look;
  const at = (a: number, b: number) => onFace(face, right + (a - 0.5) * width, low + b * height, 0.016);
  pen.poly([at(0, 0), at(1, 0), at(1, 1), at(0, 1)], {
    color: look.tint ?? WHITE,
    layer: LAYER.picture,
    uv: pen.uvOf(name),
    normal: normalOf(face),
    mode: MODE.decal,
    glow: look.glow,
    phase: look.phase ?? 0,
    sway: look.hasWorker ? 1 : 0,
    face: corners(0, 0, 1, 1),
    to: 'decal',
  });
}

/** How much the cells around a corner hide the sky from it: 1 is free. */
export function openness(used: Used, [x, y, z]: Cell, normal: Vector, a: Vector, b: Vector): number {
  const near = (i: number, j: number) =>
    used(x + normal[0] + a[0] * i + b[0] * j, y + normal[1] + a[1] * i + b[1] * j, z + normal[2] + a[2] * i + b[2] * j);
  const [one, two] = [near(1, 0), near(0, 1)];
  return [1, 0.88, 0.76, 0.66][one && two ? 3 : Number(one) + Number(two) + Number(near(1, 1))]!;
}

/** A flat rectangle, and its height. */
export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y: number;
}
export interface Rectangle extends Box {
  cells: Cell[];
}

/** Cuts the cells of a top in rectangles, the largest first: one large roof is better than one small roof on each cell. */
export function rectangles(tops: readonly Cell[]): Rectangle[] {
  const left = new Map(tops.map((cell) => [cell.join(), cell]));
  const found: Rectangle[] = [];
  const at = ([x, y, z]: Cell, width: number, depth: number): Rectangle | undefined => {
    const cells: Cell[] = [];
    for (let a = 0; a < width; a++)
      for (let b = 0; b < depth; b++) {
        const cell = left.get([x + a, y, z + b].join());
        if (!cell) return undefined;
        cells.push(cell);
      }
    return { x0: x, z0: z, x1: x + width, z1: z + depth, y, cells };
  };
  while (left.size > 0) {
    let best: Rectangle | undefined;
    for (const cell of left.values())
      for (let width = 1; width <= 4; width++)
        for (let depth = 1; depth <= 4; depth++) {
          const next = at(cell, width, depth);
          if (next && (!best || next.cells.length > best.cells.length)) best = next;
        }
    found.push(best!);
    for (const cell of best!.cells) left.delete(cell.join());
  }
  return found;
}

/** The lines from the mark of a piece to the camera. */
export interface Sight {
  from: readonly P3[];
  to: readonly Vector[];
}

/** How far a mark is from its wall: in front of each roof. */
const SIGN = 0.5;

/** The lines of sight of a mark, from the two points of view that see its wall. `out`: how far its piece sticks out. */
export function sightOf(body: Body, plan: Plan, out: number): Sight | undefined {
  const face = body.glyph ? markFace(body, plan) : undefined;
  if (!face) return undefined;
  const normal = normalOf(face);
  const to = [0, 1, 2, 3]
    .map((quarter): Vector => {
      const yaw = YAW + (quarter * Math.PI) / 2;
      return [Math.sin(yaw) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(yaw) * Math.cos(PITCH)];
    })
    .filter((way) => way[0] * normal[0] + way[2] * normal[2] > 0.1);
  const middle: Uv = [0.5, 0.44];
  return {
    from: [middle, ...corners(0.2, 0.14, 0.8, 0.74)].map(([r, u]) => onFace(face, r, u, SIGN + 0.01 + out)),
    to,
  };
}

function crosses(from: Vector, way: Vector, { x0, x1, z0, z1, y }: Box, height: number): boolean {
  const low = [x0, y, z0];
  const high = [x1, y + height, z1];
  let [near, far] = [0.01, Infinity];
  for (const axis of [0, 1, 2] as const) {
    const [a, b] = [(low[axis]! - from[axis]) / way[axis], (high[axis]! - from[axis]) / way[axis]];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near < far;
}

/** Does something of this height, on this rectangle, hide a mark? */
export const hides = (sights: readonly Sight[], box: Box, height: number): boolean =>
  sights.some(({ from, to }) => to.some((way) => from.filter((point) => crosses(point, way, box, height)).length > 1));

const GLYPHS: Record<Glyph, readonly (readonly Uv[])[]> = {
  cross: [
    [
      [-0.2, -0.2],
      [0.2, 0.2],
    ],
    [
      [-0.2, 0.2],
      [0.2, -0.2],
    ],
  ],
  pencil: [
    [
      [-0.22, -0.22],
      [-0.2, -0.06],
      [0.1, 0.24],
      [0.24, 0.1],
      [-0.06, -0.2],
      [-0.22, -0.22],
    ],
  ],
  warn: [
    [
      [0, 0.25],
      [0, -0.04],
    ],
    [
      [0, -0.215],
      [0, -0.225],
    ],
  ],
  check: [
    [
      [-0.23, 0],
      [-0.07, -0.17],
      [0.23, 0.17],
    ],
  ],
};

export interface SignLook {
  frame: Color;
  paper: Color;
  ink: Color;
  light: Color;
  /** The two bars that hold it. */
  arm: Color;
}

/** The mark of a piece is a lamp in front of the roofs: nothing of the world can hide it. */
export function sign(pen: Pen, face: Face, glyph: Glyph, { frame, paper, ink, light, arm }: SignLook): void {
  const [left, right, low, high] = [0.05, 0.95, 0.02, 0.92];
  for (const at of [0.22, 0.78]) pen.bar(onFace(face, at, 0.76, WALL), onFace(face, at, 0.76, SIGN - 0.1), 0.06, arm);
  slab(pen, face, {
    across: [left, right],
    up: [low, high],
    out: [SIGN - 0.17, SIGN],
    color: frame,
    layer: LAYER.plain,
  });
  pen.poly(
    corners(left + 0.05, low + 0.05, right - 0.05, high - 0.05).map(([r, u]) => onFace(face, r, u, SIGN + 0.006)),
    { color: paper, layer: LAYER.plaster, uv: corners(0, 0, 0.3, 0.3), glow: 0.45 },
  );
  const [wide, size] = [0.072, 1.15];
  const middle = (low + high) / 2;
  for (const line of GLYPHS[glyph])
    line.slice(1).forEach((to, index) => {
      const from = line[index]!;
      const turn = Math.atan2(to[1] - from[1], to[0] - from[0]);
      // Both ends are round.
      const arc = ([a, b]: Uv, start: number) =>
        Array.from({ length: 7 }, (_, step) => {
          const angle = turn + start - Math.PI / 2 + (step * Math.PI) / 6;
          const [x, y] = [a + Math.cos(angle) * wide, b + Math.sin(angle) * wide];
          return onFace(face, 0.5 + x * size, middle + y * size, SIGN + 0.016);
        });
      pen.poly([...arc(to, 0), ...arc(from, Math.PI)], { color: ink, normal: normalOf(face) });
    });
  pen.halo(onFace(face, 0.5, 0.44, SIGN + 0.1), 1.15, light, 0.3, 1);
}

/** The same color with less light. */
export const darker = (color: Color, light: number): Color => mul(color, light);
