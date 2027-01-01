import type { Color } from '../../skins';
import { MODE } from './mode';
import type { Vector } from './painter';
import { newMesh, passOf, type Corner } from './vertex';

// The pen that makes the shapes of a world: flat parts, boxes, bars, pictures that look at the camera, lights, steam.

export type P3 = [number, number, number];

export type Uv = readonly [number, number];

/** The pictures of a world: left, top, width, height, from 0 to 1, then the width for a height of 1. */
export type Atlas<Name extends string = string> = Record<Name, readonly number[]>;

/** The layers of the walls. Each world paints all of them, in this order. */
export const LAYER = {
  plaster: 0,
  boards: 1,
  tiles: 2,
  lattice: 3,
  stone: 4,
  ground: 5,
  timber: 6,
  rock: 7,
  /** One color, with no picture. */
  plain: 8,
  /** A part of the atlas, not of the walls. */
  picture: -1,
} as const;

export const mul = (a: Color, b: Color | number): Color =>
  typeof b === 'number' ? [a[0] * b, a[1] * b, a[2] * b] : [a[0] * b[0], a[1] * b[1], a[2] * b[2]];

export const mix = (a: Color, b: Color, k: number): Color => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];

export const WHITE: Color = [1, 1, 1];

const sub = (a: Vector, b: Vector): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const norm = (a: Vector): P3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

const cross = (a: Vector, b: Vector): P3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** The four corners of a rectangle, from the bottom left, as a person in front of it sees them. */
export const corners = (left: number, bottom: number, right: number, top: number): Uv[] => [
  [left, bottom],
  [right, bottom],
  [right, top],
  [left, top],
];

export interface Look {
  color: Color;
  /** One of `LAYER`. */
  layer?: number;
  uv?: readonly Uv[];
  /** The light of each corner. */
  shade?: readonly number[];
  /** How much light it gives in the night. */
  glow?: number;
  /** One of `MODE`. */
  mode?: number;
  sway?: number;
  /** Where its motion starts, so that two lamps do not move together. */
  phase?: number;
  face?: readonly Uv[];
  normal?: Vector;
  /** The chip draws the two sides: a folded shape has parts that turn their back. */
  isDouble?: boolean;
  /** A picture on a wall, or a light. Without it, the shape is full. */
  to?: 'decal' | 'glow';
}

interface CardLook {
  tint?: Color;
  sway?: number;
  phase?: number;
  /** Where it is from its point: on it, under it, or around it. */
  from?: 'foot' | 'top' | 'middle';
  /** 1: it stands straight. 0: it is flat on the screen. */
  upright?: number;
  mode?: number;
  /** How much nearer to the camera than its point, in cells. */
  nearer?: number;
  /** How far to the right of its point, on the screen. */
  beside?: number;
  glow?: number;
  isFlipped?: boolean;
}

/** How much of a cell moves when the end of a piece sticks out. */
const STRETCH = 0.72;

export class Pen<Name extends string = string> {
  readonly mesh = newMesh();
  /** The end of a piece that waits for the person sticks out: what is at this end moves with it. */
  end: { axis: 0 | 2; end: number; from: number } | undefined;

  /** The vertex that the pen writes: one object for all of them. */
  private readonly corner: Corner = {
    at: [0, 0, 0],
    u: 0,
    v: 0,
    normal: [0, 1, 0],
    layer: 0,
    color: WHITE,
    light: 1,
    glow: 0,
    mode: 0,
    push: 0,
    sway: 0,
    phase: 0,
    faceX: 0,
    faceY: 0,
  };

  constructor(private readonly atlas: Atlas<Name>) {}

  private pushOf(at: Vector): number {
    if (!this.end) return 0;
    const { axis, end, from } = this.end;
    return Math.max(0, Math.min(1, ((at[axis] - from) * end) / STRETCH));
  }

  /** The corners of a picture in the atlas. */
  uvOf(name: Name, isFlipped = false): Uv[] {
    const [u, v, width, height] = this.atlas[name] as [number, number, number, number];
    return isFlipped ? corners(u + width, v + height, u, v) : corners(u, v + height, u + width, v);
  }

  ratioOf(name: Name): number {
    return this.atlas[name][4]!;
  }

  /** A flat shape. Its corners turn to the left for a person in front of it. */
  poly(points: readonly Vector[], look: Look): void {
    const { uv, shade, face, mode = MODE.solid } = look;
    const flat = norm(cross(sub(points[1]!, points[0]!), sub(points[points.length - 1]!, points[0]!)));
    const normal = look.normal ?? flat;
    const pass = look.to ?? passOf(mode);
    const batch = this.mesh[pass];
    const { corner } = this;
    corner.normal = normal;
    corner.layer = look.layer ?? LAYER.plain;
    corner.color = look.color;
    corner.glow = look.glow ?? 0;
    corner.mode = mode;
    corner.sway = look.sway ?? 0;
    corner.phase = look.phase ?? 0;
    for (let index = 0; index < points.length; index++) {
      const at = points[index]!;
      corner.at = at;
      corner.u = uv?.[index]?.[0] ?? 0;
      corner.v = uv?.[index]?.[1] ?? 0;
      corner.light = shade?.[index] ?? 1;
      corner.push = this.pushOf(at);
      corner.faceX = face?.[index]?.[0] ?? 0;
      corner.faceY = face?.[index]?.[1] ?? 0;
      batch.add(corner);
    }
    // The chip does not draw the back of a full shape: its corners must turn to the left of its normal.
    const isBack = flat[0] * normal[0] + flat[1] * normal[1] + flat[2] * normal[2] < 0;
    batch.close(points.length, pass === 'still' && isBack);
    if (look.isDouble) batch.close(points.length, !isBack);
  }

  /** A box between two corners. `hidden` has the sides that nobody sees: top, bottom, left, right, near, far. */
  box(
    [x0, y0, z0]: Vector,
    [x1, y1, z1]: Vector,
    color: Color,
    layer: number = LAYER.timber,
    hidden = '',
    size = 1,
  ): void {
    const side = (name: string, width: number, height: number, points: Vector[]) => {
      if (!hidden.includes(name)) this.poly(points, { color, layer, uv: corners(0, 0, width * size, height * size) });
    };
    const [width, height, depth] = [x1 - x0, y1 - y0, z1 - z0];
    // prettier-ignore
    {
      side('t', width, depth, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]);
      side('n', width, height, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
      side('f', width, height, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
      side('r', depth, height, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
      side('l', depth, height, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
    }
  }

  /** A bar with four sides between two points. */
  bar(from: Vector, to: Vector, thick: number, color: Color, layer: number = LAYER.plain): void {
    const along = norm(sub(to, from));
    const across = norm(cross(along, Math.abs(along[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const up = cross(across, along);
    const mixed = (a: number, b: number): P3 => [
      across[0] * a + up[0] * b,
      across[1] * a + up[1] * b,
      across[2] * a + up[2] * b,
    ];
    const at = (foot: Vector, a: number, b: number): P3 => {
      const [x, y, z] = mixed((a * thick) / 2, (b * thick) / 2);
      return [foot[0] + x, foot[1] + y, foot[2] + z];
    };
    for (const [a, b, c, d] of [
      [-1, 1, 1, 1],
      [1, 1, 1, -1],
      [1, -1, -1, -1],
      [-1, -1, -1, 1],
    ] as const)
      this.poly([at(from, a, b), at(to, a, b), at(to, c, d), at(from, c, d)], {
        color,
        layer,
        normal: norm(mixed(a + c, b + d)),
        uv: corners(0, 0, 1, 0.1),
      });
  }

  /** A picture that looks at the camera. */
  card(name: Name, at: Vector, height: number, look: CardLook = {}): void {
    const width = height * this.ratioOf(name);
    const left = (look.beside ?? 0) - width / 2;
    const bottom = { foot: 0, top: -height, middle: -height / 2 }[look.from ?? 'foot'];
    this.poly([at, at, at, at], {
      color: look.tint ?? WHITE,
      layer: LAYER.picture,
      uv: this.uvOf(name, look.isFlipped),
      face: corners(left, bottom, left + width, bottom + height),
      // A card has no normal of its own: the chip reads these two numbers there.
      normal: [look.nearer ?? 0, look.upright ?? 1, 0],
      mode: look.mode ?? MODE.card,
      sway: look.sway ?? 0,
      phase: look.phase ?? 0,
      glow: look.glow ?? 0,
    });
  }

  private disc(at: Vector, radius: number, look: Look): void {
    const uv = corners(-1, -1, 1, 1);
    this.poly([at, at, at, at], { ...look, uv, face: uv.map(([a, b]) => [a * radius, b * radius] as const) });
  }

  /** The light around a lamp. */
  halo(at: Vector, radius: number, color: Color, glow: number, phase = 0): void {
    this.disc(at, radius, { color, normal: [0.35, 0, 0], mode: MODE.halo, glow, phase, to: 'glow' });
  }

  /** Steam that goes up again and again. `speed`: how many times in a second. */
  steam(at: Vector, radius: number, glow: number, phase: number, speed = 0.16, color: Color = WHITE): void {
    this.disc(at, radius, { color, normal: [0.3, 0, 0], mode: MODE.smoke, sway: speed, glow, phase, to: 'decal' });
  }
}
