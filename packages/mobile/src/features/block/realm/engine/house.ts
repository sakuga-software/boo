import type { Color } from '../../skins';
import type { Plan } from '../../world/city';
import { markFace, type Face } from '../../world/mark';
import { keyOf, noise, type Cell } from '../../world/shape';
import type { Body } from '../../world/world';
import { holdFloors } from './brackets';
import { corners, LAYER, mul, type P3, type Pen } from './pen';
import type { Surroundings } from './realm';
import type { Mesh } from './vertex';
import {
  isSameFace,
  normalOf,
  openness,
  rectangles,
  rightOf,
  sign,
  slab,
  WALL,
  type Box,
  type Rectangle,
  type SignLook,
  type Used,
} from './walls';

// A pull request as a part of a building, in any world. This file knows which walls show, where a roof fits, and that
// nothing can hide a mark. A `Craft` says how each part looks.

/** What is beside the end of a wall: nothing, a wall in front, the same piece, or another piece. */
export type Beside = 'out' | 'in' | 'own' | 'other';

export interface BaseLook {
  tint: Color;
  /** What shows of a wall while the piece in front of it falls. */
  boards: Color;
  tile: Color;
  wood: Color;
  isDraft: boolean;
  /** Nobody is in a merged piece or in one that waits for a long time: the lights are off. */
  isLit: boolean;
}

/** A wall, with all that its world needs to dress it. */
export interface WallJob<Name extends string, L extends BaseLook> {
  pen: Pen<Name>;
  face: Face;
  look: L;
  body: Body;
  around: Surroundings;
  isOwn: Used;
  left: Beside;
  right: Beside;
  /** A number of its own, for the choices. */
  order: number;
  /** Where its motions start. */
  phase: number;
  /** A small roof is over it. */
  hasEave: boolean;
  /** It is the end of a piece that sticks out. */
  isFront: boolean;
  /** True one time for each name: a piece has one flag at most. */
  once(name: string): boolean;
}

/** A rectangle of the top of a piece. */
export interface TopJob<Name extends string, L extends BaseLook> {
  pen: Pen<Name>;
  /** With the part that goes over the walls. A flat top has none. */
  box: Box;
  look: L;
  body: Body;
  around: Surroundings;
  cells: readonly Cell[];
  /** The free floors over it. */
  room: number;
  /** From 0 to 1, for the choices. */
  roll: number;
  /** Nothing high goes on it: it is in front of a mark. */
  isBare: boolean;
  /** Does something of this height hide a mark? `by`: how much larger than the cells it is. */
  hides(by: number, height: number): boolean;
}

export interface Craft<Name extends string, L extends BaseLook> {
  newPen(): Pen<Name>;
  lookOf(body: Body): L;
  signs: Record<'needs' | 'ready', SignLook>;
  /** How far a roof goes over its walls. */
  overhang: number;
  /** The height of a roof, for half of its smaller side. */
  roofHeight(half: number): number;
  /** The part of the tops that are flat, from 0 to 1. */
  flatPart(body: Body): number;
  roof(job: TopJob<Name, L>): void;
  deck(job: TopJob<Name, L>): void;
  /** The wall itself, with its frame. */
  surface(job: Omit<WallJob<Name, L>, 'hasEave' | 'isFront'>): void;
  /** A small roof along the top of a wall. */
  eave(job: Omit<WallJob<Name, L>, 'hasEave' | 'isFront'>): void;
  /** The windows, and what hangs on the wall. */
  opening(job: WallJob<Name, L>): void;
  /** What is on the wall of a draft, in place of a window. */
  site(job: Omit<WallJob<Name, L>, 'hasEave' | 'isFront'>): void;
  worksite(pen: Pen<Name>, tops: readonly Cell[], seed: number): void;
  /** What holds a floor that hangs, on the wall under it. */
  bracket(pen: Pen<Name>, face: Face, look: L): void;
}

const NO_EDGE = 0.02;

/** A piece while its shape grows. */
interface Work<Name extends string, L extends BaseLook> {
  craft: Craft<Name, L>;
  pen: Pen<Name>;
  body: Body;
  around: Surroundings;
  look: L;
  isOwn: Used;
  /** The cells with a large roof: they need no small one on their walls. */
  roofed: Set<number>;
  marked: Face | undefined;
  done: Set<string>;
}

export function houseMesh<Name extends string, L extends BaseLook>(
  craft: Craft<Name, L>,
  body: Body,
  around: Surroundings,
  plan: Plan,
): Mesh {
  const own = new Set(body.cells.map((cell) => keyOf(...cell)));
  const work: Work<Name, L> = {
    craft,
    pen: craft.newPen(),
    body,
    around,
    look: craft.lookOf(body),
    isOwn: (x, y, z) => own.has(keyOf(x, y, z)),
    roofed: new Set(),
    marked: body.glyph ? markFace(body, plan) : undefined,
    done: new Set(),
  };
  const { pen, look } = work;
  const tops = body.cells.filter(([x, y, z]) => !around.used(x, y + 1, z));
  if (!look.isDraft)
    for (const part of rectangles(tops.filter((cell) => roomOver(cell, around.used) >= 2))) cover(work, part, tops);
  for (const cell of body.cells) {
    aim(work, [cell]);
    for (const axis of [0, 2] as const) for (const end of [1, -1] as const) wall(work, { cell, axis, end });
    top(work, cell);
  }
  pen.end = undefined;
  holdFloors(pen, body.cells, around, look.wood, (face) => craft.bracket(pen, face, look));
  if (look.isDraft) craft.worksite(pen, tops, body.seed);
  return pen.mesh;
}

/** The free floors over a cell, up to 5. */
function roomOver([x, y, z]: Cell, used: Used): number {
  let room = 1;
  while (room < 5 && !used(x, y + 1 + room, z)) room++;
  return room;
}

/** Is this cell at the end that sticks out? */
function isAtEnd({ side, exits }: Body, [x, y, z]: Cell): boolean {
  const [dx, dz] = [side.axis === 0 ? side.end : 0, side.axis === 2 ? side.end : 0];
  return exits.some((exit) => exit[0] === x + dx && exit[1] === y && exit[2] === z + dz);
}

/** What the pen draws next is on these cells: it moves with them if they are at the end that sticks out. */
function aim<Name extends string, L extends BaseLook>({ pen, body }: Work<Name, L>, cells: readonly Cell[]): void {
  const { axis, end } = body.side;
  const last = cells.filter((cell) => isAtEnd(body, cell)).map((cell) => cell[axis]);
  pen.end =
    axis === 1 || last.length === 0
      ? undefined
      : { axis, end, from: end > 0 ? Math.max(...last) : Math.min(...last) + 1 };
}

/** Covers a rectangle of the top with a roof or a terrace. */
function cover<Name extends string, L extends BaseLook>(
  work: Work<Name, L>,
  part: Rectangle,
  tops: readonly Cell[],
): void {
  const { craft, pen, body, around, look, roofed } = work;
  const { used } = around;
  const { cells, x0, z0, x1, z1 } = part;
  const y = part.y + 1;
  const grown = (by: number) => ({ x0: x0 - by, z0: z0 - by, x1: x1 + by, z1: z1 + by, y });
  const hides = (by: number, height: number) => around.hides(grown(by), height);
  const room = Math.min(...cells.map((cell) => roomOver(cell, used)));
  const roll = noise(body.seed, x0, part.y, z0, 62);
  const job = { pen, look, body, around, cells, room, roll, hides };
  aim(work, cells);
  // A roof that would hide the mark of a piece becomes a terrace, with nothing on it if that is not enough.
  const height = craft.roofHeight(Math.min(x1 - x0, z1 - z0) / 2);
  if (roll < craft.flatPart(body) || hides(0.3, height))
    return craft.deck({ ...job, box: grown(0), isBare: hides(0, 1.1) });
  for (const cell of cells) roofed.add(keyOf(...cell));
  const isIn = (x: number, z: number) => x >= x0 && x < x1 && z >= z0 && z < z1;
  const isTop = (x: number, z: number) => tops.some((cell) => cell[0] === x && cell[1] === part.y && cell[2] === z);
  /** A roof goes over its walls only where nothing stops it. */
  const over = (dx: number, dz: number) =>
    cells.every(([x, , z]) => isIn(x + dx, z + dz) || (!used(x + dx, y, z + dz) && !isTop(x + dx, z + dz)))
      ? craft.overhang
      : NO_EDGE;
  const box = { x0: x0 - over(-1, 0), x1: x1 + over(1, 0), z0: z0 - over(0, -1), z1: z1 + over(0, 1), y };
  craft.roof({ ...job, box, isBare: false });
}

/** The top of a cell, under a roof or under the next piece. */
function top<Name extends string, L extends BaseLook>({ pen, around, look, isOwn }: Work<Name, L>, cell: Cell): void {
  const [x, y, z] = cell;
  if (isOwn(x, y + 1, z)) return;
  const uv = corners(0, 0, 1, 1);
  pen.poly(
    uv.map(([right, up]): P3 => [x + right, y + 1, z + 1 - up]),
    {
      color: look.isDraft ? look.tint : mul(look.tile, 0.8),
      layer: look.isDraft ? LAYER.timber : LAYER.plain,
      uv,
      shade: uv.map(([right, up]) =>
        openness(around.used, cell, [0, 1, 0], [right ? 1 : -1, 0, 0], [0, 0, up ? -1 : 1]),
      ),
    },
  );
}

function wall<Name extends string, L extends BaseLook>(work: Work<Name, L>, face: Face): void {
  const { craft, pen, body, around, look, isOwn, roofed, done } = work;
  const { used } = around;
  const [x, y, z] = face.cell;
  const [dx, , dz] = normalOf(face);
  if (isOwn(x + dx, y, z + dz)) return;
  const isHidden = used(x + dx, y, z + dz);
  if (isHidden && !pen.end && !isAtEnd(body, [x + dx, y, z + dz])) {
    // The next piece hides it. It shows only while that piece falls.
    const plain = { color: mul(look.boards, 0.9), layer: LAYER.boards, sides: '' };
    return slab(pen, face, { across: [0, 1], up: [0, 1], out: [0, WALL], ...plain });
  }
  const way = rightOf(face);
  const beside = (side: 1 | -1): Beside => {
    const [a, b] = [x + way[0] * side, z + way[2] * side];
    if (used(a + dx, y, b + dz)) return 'in';
    if (isOwn(a, y, b)) return 'own';
    return used(a, y, b) ? 'other' : 'out';
  };
  const key = keyOf(...face.cell);
  const job = {
    pen,
    face,
    look,
    body,
    around,
    isOwn,
    left: beside(-1),
    right: beside(1),
    order: key + face.axis + face.end * 7,
    phase: noise(body.seed, key, face.axis + face.end, 63) * 2 * Math.PI,
    once: (name: string) => !done.has(name) && done.add(name) !== undefined,
  };
  craft.surface(job);
  if (isHidden) return;
  if (look.isDraft) return craft.site(job);
  const hasEave = !isOwn(x, y + 1, z) && !roofed.has(key);
  if (hasEave) craft.eave(job);
  if (body.glyph && isSameFace(work.marked, face))
    return sign(pen, face, body.glyph, craft.signs[body.kind === 'ready' ? 'ready' : 'needs']);
  const isFront = pen.end !== undefined && face.axis === body.side.axis && face.end === body.side.end;
  craft.opening({ ...job, hasEave, isFront });
}
