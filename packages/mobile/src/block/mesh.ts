import type { Plan } from './city';
import { STRIDE, type PieceMesh } from './gl';

import { keyOf, noise, type Cell } from './shape';
import {
  LOOKS,
  SIZES,
  type Color,
  type Look,
  type Dress,
  type Roof,
  type Sprite,
  type Theme,
  type Wall,
} from './skins';
import type { Body, Glyph, Kind } from './world';

// The shapes that the graphics chip draws: the walls of each piece, then the details of its skin. A piece has its own
// shape, so it can fall without the others. The depth of the chip hides what is behind, so nothing needs an order.

/** The place of each sprite in the picture of a skin, from 0 to 1, and its width for a height of 1. */
export type Atlas = Record<Sprite, { u: number; v: number; w: number; h: number; ratio: number }>;

type Point3 = [x: number, y: number, z: number];
type Uv = readonly [u: number, v: number];

const LIGHT = [0.74, 1.1, 0.9] as const;
const WHITE: Color = [1, 1, 1];
const WALL_TILES = 2;

interface Corner {
  at: readonly [x: number, y: number, z: number];
  uv: Uv;
  /** The place on the face, for the line around the piece. */
  face?: Uv;
  push?: number;
  light?: number;
}

interface Paint {
  color: Color;
  edges?: number;
  glow?: number;
}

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
      [-0.24, -0.24],
      [-0.22, -0.06],
      [0.1, 0.26],
      [0.26, 0.1],
      [-0.06, -0.22],
      [-0.24, -0.24],
    ],
  ],
  warn: [
    [
      [0, 0.27],
      [0, -0.04],
    ],
    [
      [0, -0.235],
      [0, -0.245],
    ],
  ],
  check: [
    [
      [-0.24, 0],
      [-0.07, -0.17],
      [0.24, 0.17],
    ],
  ],
};

const times = (a: Color, b: Color, light = 1): Color => [
  Math.min(1, a[0] * b[0] * light),
  Math.min(1, a[1] * b[1] * light),
  Math.min(1, a[2] * b[2] * light),
];
const mix = (a: Color, b: Color, part: number): Color => [
  a[0] + (b[0] - a[0]) * part,
  a[1] + (b[1] - a[1]) * part,
  a[2] + (b[2] - a[2]) * part,
];
const pick = <T>(list: readonly T[], ...seeds: number[]): T => list[Math.floor(noise(...seeds) * list.length)]!;
const isGlazed = (sprite: Sprite) => ['window', 'opening', 'round', 'shutters', 'double'].includes(sprite);

/** Writes triangles in a list of numbers. */
class Pen {
  readonly mesh: PieceMesh = { solid: [], clear: [], glow: [] };

  constructor(readonly atlas: Atlas | undefined) {}

  polygon(corners: readonly Corner[], { color, edges = 0, glow = 0 }: Paint, isClear = false): void {
    const out = isClear ? this.mesh.clear : this.mesh.solid;
    for (let index = 1; index + 1 < corners.length; index++)
      for (const { at, uv, face = [0.5, 0.5], push = 0, light = 1 } of [
        corners[0]!,
        corners[index]!,
        corners[index + 1]!,
      ])
        out.push(...at, ...uv, ...face, edges, push, color[0] * light, color[1] * light, color[2] * light, glow);
  }

  /** A place in a sprite: `u` goes to the right and `v` goes up, from 0 to 1. */
  uv(sprite: Sprite, u: number, v: number): Uv {
    const box = this.atlas?.[sprite];
    return box ? [box.u + u * box.w, box.v + (1 - v) * box.h] : [0.5, 0.5];
  }

  ratio(sprite: Sprite): number {
    return this.atlas?.[sprite].ratio ?? 1;
  }

  /** A flat part with the texture of a wall or a roof, one cell for a half of the texture. */
  surface(
    points: readonly Point3[],
    sprite: Wall | 'roof',
    color: Color,
    along: readonly Uv[],
    light = 1,
    push = 0,
  ): void {
    this.polygon(
      points.map((at, index) => ({ at, uv: this.uv(sprite, along[index]![0], along[index]![1]), light, push })),
      { color },
    );
  }

  /** A box of one color, with no texture of its own: a post, a floor. */
  box([x0, y0, z0]: Point3, [x1, y1, z1]: Point3, color: Color, sprite: Wall = 'wallB'): void {
    const side = (points: readonly Point3[], light: number) =>
      this.surface(
        points,
        sprite,
        color,
        [
          [0.1, 0.1],
          [0.4, 0.1],
          [0.4, 0.4],
          [0.1, 0.4],
        ],
        light,
      );
    side(
      [
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
        [x0, y1, z0],
      ],
      LIGHT[1],
    );
    side(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      LIGHT[2],
    );
    side(
      [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
      ],
      LIGHT[2],
    );
    side(
      [
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
      ],
      LIGHT[0],
    );
    side(
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      LIGHT[0],
    );
  }

  /** A light around a point, in the air. */
  halo(at: Point3, radius: number, color: Color, light: number): void {
    const corners = (
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const
    ).map(([a, b]): Corner => ({ at, uv: [a, b], face: [a * radius, b * radius] }));
    for (const index of [0, 1, 2, 0, 2, 3]) {
      const { uv, face } = corners[index]!;
      this.mesh.glow.push(...at, ...uv, ...face!, -2, 0, color[0] * light, color[1] * light, color[2] * light, 0);
    }
  }

  /** An object that always looks at the camera. Its foot is at `at`. */
  object(sprite: Sprite, at: Point3, height: number, light = 1, beside = 0): void {
    const half = (height * this.ratio(sprite)) / 2;
    const corner = (right: number, up: number): Corner => ({
      at,
      uv: this.uv(sprite, right, up),
      face: [beside + (right - 0.5) * 2 * half, up * height],
    });
    this.polygon(
      [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)],
      { color: [light, light, light], edges: -1 },
      true,
    );
  }
}

/** The cells in use at the end of all the falls, to know what each face sees. */
export type Used = (x: number, y: number, z: number) => boolean;

/** A wall: its piece, its cell and its side. */
interface Face {
  cell: Cell;
  axis: 0 | 2;
  end: 1 | -1;
}

/** A point of a wall: `right` and `up` from 0 to 1, as a person in front of it sees them, and `out` from it. */
function onFace({ cell: [x, y, z], axis, end }: Face, right: number, up: number, out = 0): Point3 {
  if (axis === 2) return [x + (end > 0 ? right : 1 - right), y + up, z + (end > 0 ? 1 + out : -out)];
  return [x + (end > 0 ? 1 + out : -out), y + up, z + (end > 0 ? 1 - right : right)];
}

/** How much the cells around a corner hide the sky from it: 1 is free. */
function openness(used: Used, [x, y, z]: Cell, normal: Cell, a: Cell, b: Cell): number {
  const near = (i: number, j: number) =>
    used(x + normal[0] + a[0] * i + b[0] * j, y + normal[1] + a[1] * i + b[1] * j, z + normal[2] + a[2] * i + b[2] * j);
  const [one, two] = [near(1, 0), near(0, 1)];
  const count = one && two ? 3 : Number(one) + Number(two) + Number(near(1, 1));
  return [1, 0.86, 0.74, 0.62][count]!;
}

export interface Setting {
  skin: Dress;
  atlas: Atlas | undefined;
  used: Used;
  plan: Plan;
}

/** The shape of a piece. */
export function meshOf(body: Body, tint: Color, { skin, atlas, used, plan }: Setting): PieceMesh {
  const look = skin === 'plain' ? undefined : LOOKS[skin];
  const pen = new Pen(look && atlas);
  const own = new Set(body.cells.map((cell) => keyOf(...cell)));
  const isOwn = (x: number, y: number, z: number) => own.has(keyOf(x, y, z));
  const exits = new Set(body.exits.map((cell) => keyOf(...cell)));
  const wall = look ? (look.walls[body.family] ?? look.walls.other) : 'wallA';
  const shade = 1 + (noise(body.seed, 3) - 0.5) * 0.14 + { fast: 0.08, slow: -0.18, none: 0 }[body.pace ?? 'none'];
  // Painted walls are less vivid than plain cubes.
  const grey = (tint[0] + tint[1] + tint[2]) / 3;
  const color = look
    ? times(mix(tint, [grey * 1.25, grey * 1.2, grey * 1.15], 0.2), look.light, 1.2 * shade)
    : times(tint, WHITE, shade);
  // It is darker near the ground.
  const rise = (y: number) => (look ? Math.min(1.1, 0.84 + y * 0.03) : 1);
  // In the plain skin, the shadows are light: the cubes stay simple.
  const soften = (light: number) => (look ? light : 1 - (1 - light) * 0.45);
  const isPushed = ([x, y, z]: Cell) => {
    const { axis, end } = body.side;
    return exits.has(keyOf(x + (axis === 0 ? end : 0), y, z + (axis === 2 ? end : 0)));
  };

  const faces: Face[] = [];
  for (const cell of body.cells) {
    const [x, y, z] = cell;
    const pushed = isPushed(cell);
    for (const axis of [0, 2] as const)
      for (const end of [1, -1] as const) {
        const [dx, dz] = axis === 0 ? [end, 0] : [0, end];
        if (isOwn(x + dx, y, z + dz)) continue;
        const face: Face = { cell, axis, end };
        const isFront = pushed && axis === body.side.axis && end === body.side.end;
        // To the right of the person in front of the wall.
        const right: Cell = axis === 2 ? [end, 0, 0] : [0, 0, -end];
        const left: Cell = [-right[0] || 0, 0, -right[2] || 0];
        const isOpen = ([a, b, c]: Cell) => isOwn(x + a, y + b, z + c) && !isOwn(x + a + dx, y + b, z + c + dz);
        const edges =
          (isOpen(left) ? 0 : 1) + (isOpen(right) ? 0 : 2) + (isOpen([0, -1, 0]) ? 0 : 4) + (isOpen([0, 1, 0]) ? 0 : 8);
        const column = axis === 2 ? x * end : -z * end;
        const tile = (value: number, part: number) =>
          ((((value % WALL_TILES) + WALL_TILES) % WALL_TILES) + part) / WALL_TILES;
        const corner = (r: number, u: number): Corner => {
          const at = onFace(face, r, u);
          const light =
            soften(openness(used, cell, [dx, 0, dz], r ? right : left, [0, u ? 1 : -1, 0])) * LIGHT[axis] * rise(y + u);
          // The walls beside an end that sticks out go with it.
          const isOuter =
            pushed &&
            axis !== body.side.axis &&
            at[body.side.axis] === cell[body.side.axis] + (body.side.end > 0 ? 1 : 0);
          return {
            at,
            uv: pen.uv(wall, tile(column, r * 0.99), tile(y, u * 0.99)),
            face: [r, u],
            light,
            push: isFront || isOuter ? 1 : 0,
          };
        };
        pen.polygon([corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], { color, edges });
        if (!used(x + dx, y, z + dz)) faces.push(face);
      }
    if (isOwn(x, y + 1, z)) continue;
    const isOpen = (a: number, c: number) => isOwn(x + a, y, z + c) && !isOwn(x + a, y + 1, z + c);
    const edges = (isOpen(-1, 0) ? 0 : 1) + (isOpen(1, 0) ? 0 : 2) + (isOpen(0, 1) ? 0 : 4) + (isOpen(0, -1) ? 0 : 8);
    const corner = (r: number, u: number): Corner => {
      const at: Point3 = [x + r, y + 1, z + 1 - u];
      const isOuter = pushed && at[body.side.axis] === cell[body.side.axis] + (body.side.end > 0 ? 1 : 0);
      return {
        at,
        uv: pen.uv('wallA', 0.05 + r * 0.4, 0.05 + u * 0.4),
        face: [r, u],
        light: rise(y + 1) * soften(openness(used, cell, [0, 1, 0], [r ? 1 : -1, 0, 0], [0, 0, u ? -1 : 1])) * LIGHT[1],
        push: isOuter ? 1 : 0,
      };
    };
    pen.polygon([corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], { color, edges });
  }

  const marked = body.glyph ? markFace(body, plan) : undefined;
  if (look) dress(pen, body, { look, color, faces, used, isOwn, marked, isPushed });
  if (marked && body.glyph) drawGlyph(pen, marked, body.glyph, body.kind);
  return pen.mesh;
}

interface Dressing {
  look: Look;
  color: Color;
  faces: readonly Face[];
  used: Used;
  isOwn: Used;
  marked: Face | undefined;
  isPushed: (cell: Cell) => boolean;
}

function dress(pen: Pen, body: Body, { look, color, faces, used, isOwn, marked, isPushed }: Dressing): void {
  const { seed, kind, pace, family, cells } = body;
  const isDraft = kind === 'draft';
  // Nobody is in a merged piece or in one that waits for a long time: the light is off.
  const isLit = kind !== 'merged' && pace !== 'slow';
  const same = (a: Face | undefined, b: Face) =>
    a !== undefined && a.axis === b.axis && a.end === b.end && a.cell.join() === b.cell.join();
  let hasBanner = false;

  for (const face of faces) {
    const [x, y, z] = face.cell;
    const order = keyOf(...face.cell) + face.axis + face.end;
    const isFront = isPushed(face.cell) && face.axis === body.side.axis && face.end === body.side.end;
    if (isDraft) {
      scaffold(pen, face, look.trim);
      continue;
    }
    if (same(marked, face)) continue;
    const put = (sprite: Sprite, width: number, height: number, low: number, out = 0.012, light = 1) => {
      const spot = (r: number, u: number): Corner => ({
        at: onFace(face, 0.5 + (r - 0.5) * width, low + u * height, out),
        uv: pen.uv(sprite, r, u),
        push: isFront ? 1 : 0,
        light,
      });
      pen.polygon([spot(0, 0), spot(1, 0), spot(1, 1), spot(0, 1)], { color: WHITE }, true);
    };
    const [dx, dz] = face.axis === 0 ? [face.end, 0] : [0, face.end];
    const shade = LIGHT[face.axis] + 0.1;

    // A long banner on two floors of the same piece.
    if (!hasBanner && !isFront && isOwn(x, y - 1, z) && !used(x + dx, y - 1, z + dz) && noise(seed, order, 31) < 0.3) {
      const width = SIZES.banner * pen.ratio('banner');
      put('banner', Math.min(0.9, width), SIZES.banner, -0.36, 0.03, shade);
      if (look.lamp[0] > look.glow[0] * 0.9 && look.roof[2] > 0.3 && !look.curved)
        pen.halo(onFace(face, 0.5, 0.3, 0.15), 1.1, look.lamp, 0.4);
      hasBanner = true;
      continue;
    }
    let sprite = pick(look.openings, seed, order, 32);
    if (y === 0 && noise(seed, order, 33) < 0.45) sprite = 'door';
    if (!sprite) {
      if (!used(x, y + 1, z) && noise(seed, order, 34) < 0.5) {
        const height = SIZES.hanging;
        put('hanging', Math.min(0.9, height * pen.ratio('hanging')), height, 0.02, 0.03, shade);
      }
      continue;
    }
    if (sprite === 'balcony') {
      const inside = isLit ? 1 : 0.5;
      put('window', SIZES.window * pen.ratio('window'), SIZES.window, 0.12, 0.012, shade * inside);
      if (!isFront) balcony(pen, face, look.trim, shade);
      continue;
    }
    const size = SIZES[sprite as keyof typeof SIZES];
    const ratio = pen.ratio(sprite);
    const height = ratio > 1 ? size / ratio : size;
    const isOff = isGlazed(sprite) && (!isLit || noise(seed, order, 35) < 0.18);
    put(sprite, height * ratio, height, sprite === 'door' ? 0.02 : (1 - height) / 2, 0.012, shade * (isOff ? 0.5 : 1));
    if (isGlazed(sprite) && !isOff && noise(seed, order, 37) < 0.5)
      pen.halo(onFace(face, 0.5, 0.5, 0.12), 0.75, look.glow, 0.34);
  }

  const tops = cells.filter(([x, y, z]) => !used(x, y + 1, z));
  if (!isDraft)
    roofs(pen, { tops, kind: pick(look.roofs[family] ?? look.roofs.other, seed, 36), look, color, seed, used });
  posts(pen, cells, look, used, isOwn);
}

/** A building site: planks and bars in front of the wall. */
function scaffold(pen: Pen, face: Face, trim: Color): void {
  const bar = (from: Uv, to: Uv, wide: number, out: number) => {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const size = Math.hypot(dx, dy);
    const [nx, ny] = [(-dy / size) * wide, (dx / size) * wide];
    const at = ([r, u]: Uv, side: number) => onFace(face, r + nx * side, u + ny * side, out);
    pen.surface(
      [at(from, -1), at(to, -1), at(to, 1), at(from, 1)],
      'wallB',
      mix(trim, [0.75, 0.62, 0.45], 0.55),
      [
        [0.05, 0.05],
        [0.45, 0.05],
        [0.45, 0.12],
        [0.05, 0.12],
      ],
      LIGHT[face.axis] + 0.15,
    );
  };
  bar([0.08, 0.1], [0.92, 0.9], 0.03, 0.05);
  bar([0.92, 0.1], [0.08, 0.9], 0.03, 0.06);
  for (const r of [0.06, 0.94]) bar([r, 0], [r, 1], 0.035, 0.09);
  bar([0, 0.5], [1, 0.5], 0.05, 0.1);
}

function balcony(pen: Pen, face: Face, trim: Color, light: number): void {
  const deep = 0.26;
  const height = SIZES.balcony / pen.ratio('balcony');
  const floor = (r: number, out: number, up: number) => onFace(face, r, up, out);
  const along: Uv[] = [
    [0.05, 0.05],
    [0.45, 0.05],
    [0.45, 0.2],
    [0.05, 0.2],
  ];
  pen.surface(
    [floor(0.02, deep, 0.08), floor(0.98, deep, 0.08), floor(0.98, 0, 0.08), floor(0.02, 0, 0.08)],
    'wallB',
    trim,
    along,
    1.3,
  );
  pen.surface(
    [floor(0.02, deep, 0), floor(0.98, deep, 0), floor(0.98, deep, 0.08), floor(0.02, deep, 0.08)],
    'wallB',
    trim,
    along,
  );
  const rail = (from: readonly [number, number], to: readonly [number, number], part: number) => {
    const spot = (u: number, v: number): Corner => {
      const [r, out] = u === 0 ? from : to;
      return { at: onFace(face, r, 0.05 + v * height, out), uv: pen.uv('balcony', u * part, v), light };
    };
    pen.polygon([spot(0, 0), spot(1, 0), spot(1, 1), spot(0, 1)], { color: WHITE }, true);
  };
  rail([0.01, deep], [0.99, deep], 1);
  rail([0.02, 0], [0.02, deep], 0.3);
  rail([0.98, deep], [0.98, 0], 0.3);
}

interface Roofing {
  tops: readonly Cell[];
  kind: Roof;
  look: Look;
  color: Color;
  seed: number;
  used: Used;
}

function roofs(pen: Pen, { tops, kind, look, color, seed, used }: Roofing): void {
  const isTop = (x: number, y: number, z: number) => tops.some((top) => top[0] === x && top[1] === y && top[2] === z);
  // The roof has the color of its skin, with enough of the piece to tell its state.
  const tile = times(mix(look.roof, color, 0.66), [1.12, 1.12, 1.12]);
  const main = tops.reduce<Cell | undefined>((best, cell) => (!best || cell[1] > best[1] ? cell : best), undefined);
  for (const cell of tops) {
    const [x, y, z] = cell;
    const joins = {
      left: isTop(x - 1, y, z),
      right: isTop(x + 1, y, z),
      back: isTop(x, y, z - 1),
      front: isTop(x, y, z + 1),
    };
    const isAlone = !joins.left && !joins.right && !joins.back && !joins.front;
    const base: Point3 = [x, y + 1, z];
    const isMain = cell === main;
    // A floor that hangs over this one leaves little room for a roof.
    let room = 1;
    while (room < 4 && !used(x, y + 1 + room, z)) room++;
    if (room < 2) {
      parapet(pen, base, joins, color);
      continue;
    }
    if (kind === 'spire' && isMain && room === 4) spire(pen, base, look, tile, color);
    else if (kind === 'battlement' || kind === 'spire') battlement(pen, base, joins, color, used);
    else if (kind === 'hip' && isAlone) hip(pen, base, look, tile);
    else if (kind === 'gable' || kind === 'hip') gable(pen, base, joins, look, tile, color);
    else {
      parapet(pen, base, joins, color);
      const object = pick(look.objects, seed, keyOf(...cell), 41);
      if (object && (isMain || noise(seed, keyOf(...cell), 42) < 0.35)) {
        // A tree needs the sky around it.
        const isWide =
          SIZES[object as keyof typeof SIZES] > room - 1 ||
          (object === 'tree' &&
            [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ].some(([a, c]) => used(x + a!, y + 2, z + c!)));
        const sprite = isWide ? 'small' : object;
        const size = SIZES[sprite as keyof typeof SIZES];
        pen.object(sprite, [x + 0.5, y + 1, z + 0.5], size);
        if (sprite === 'lamp') pen.halo([x + 0.5, y + 1 + size * 0.75, z + 0.5], 0.9, look.lamp, 0.5);
      }
    }
  }
}

interface Joined {
  left: boolean;
  right: boolean;
  back: boolean;
  front: boolean;
}

/** A roof with two slopes, which goes on over the next cells of the piece. */
function gable(pen: Pen, [x, y, z]: Point3, joins: Joined, look: Look, tile: Color, wall: Color): void {
  const alongX = joins.left || joins.right || !(joins.back || joins.front);
  const { eaves, gable: high, curved } = look;
  const turn = (a: number, up: number, b: number): Point3 => (alongX ? [x + a, y + up, z + b] : [x + b, y + up, z + a]);
  const [from, to] = alongX ? [joins.left, joins.right] : [joins.back, joins.front];
  const [start, end] = [from ? 0 : -eaves, to ? 1 : 1 + eaves];
  for (const side of [0, 1] as const) {
    const edge = side ? 1 + eaves : -eaves;
    const middle = side ? 0.74 : 0.26;
    const low = -eaves * (curved ? 0.35 : 0.8);
    // A curved roof is less steep at its foot.
    const knee = curved ? high * 0.36 : high * 0.5;
    const strip = (b0: number, y0: number, b1: number, y1: number, v0: number, v1: number, light: number) =>
      pen.surface(
        [turn(start, y0, b0), turn(end, y0, b0), turn(end, y1, b1), turn(start, y1, b1)],
        'roof',
        tile,
        [
          [0, v0],
          [0.5, v0],
          [0.5, v1],
          [0, v1],
        ],
        light,
      );
    const light = alongX ? 1.02 : 0.9;
    strip(edge, low, middle, knee, 0, 0.3, light * (curved ? 1.06 : 1));
    strip(middle, knee, 0.5, high, 0.3, 0.5, light * 0.95);
    // The thick edge of the roof.
    strip(edge, low - 0.07, edge, low, 0, 0.04, light * 0.55);
  }
  for (const [isJoined, a] of [
    [from, 0.02],
    [to, 0.98],
  ] as const) {
    if (isJoined) continue;
    pen.surface(
      [
        turn(a, 0, 0),
        turn(a, 0, 1),
        turn(a, high * (curved ? 0.36 : 0.5), 0.74),
        turn(a, high - 0.03, 0.5),
        turn(a, high * (curved ? 0.36 : 0.5), 0.26),
      ],
      'wallB',
      wall,
      [
        [0, 0],
        [0.5, 0],
        [0.4, 0.25],
        [0.25, 0.45],
        [0.1, 0.25],
      ],
      alongX ? LIGHT[0] : LIGHT[2],
    );
  }
}

/** A roof with four slopes on one cell, as on a pagoda. */
function hip(pen: Pen, [x, y, z]: Point3, look: Look, tile: Color): void {
  const { eaves, gable: high, curved } = look;
  const rings = curved
    ? [
        [0.5 + eaves, 0.02],
        [0.34, high * 0.42],
        [0.08, high * 1.25],
      ]
    : [
        [0.5 + eaves, -eaves * 0.6],
        [0.02, high * 1.2],
      ];
  const signs = [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ] as const;
  rings.slice(1).forEach(([radius, up], ring) => {
    const [before, low] = rings[ring]!;
    signs.forEach((sign, index) => {
      const next = signs[(index + 1) % 4]!;
      const lift = curved && ring === 0 ? 0.09 : 0;
      const at = (s: readonly [number, number], r: number, u: number): Point3 => [
        x + 0.5 + s[0] * r,
        y + u,
        z + 0.5 + s[1] * r,
      ];
      const edge: Point3 = [
        x + 0.5 + ((sign[0] + next[0]) / 2) * before!,
        y + low!,
        z + 0.5 + ((sign[1] + next[1]) / 2) * before!,
      ];
      pen.surface(
        [
          at(sign, before!, low! + lift),
          edge,
          at(next, before!, low! + lift),
          at(next, radius!, up!),
          at(sign, radius!, up!),
        ],
        'roof',
        tile,
        [
          [0, 0],
          [0.25, 0],
          [0.5, 0],
          [0.35, 0.4],
          [0.15, 0.4],
        ],
        index % 2 === 0 ? 1 : 0.84,
      );
    });
  });
  pen.box([x + 0.44, y + high * 1.15, z + 0.44], [x + 0.56, y + high * 1.15 + 0.16, z + 0.56], look.trim);
}

/** A round tower with a pointed roof. */
function spire(pen: Pen, [x, y, z]: Point3, look: Look, tile: Color, wall: Color): void {
  const count = 10;
  const at = (index: number, radius: number, up: number, lean = 0): Point3 => {
    const angle = (index * 2 * Math.PI) / count;
    return [x + 0.5 + Math.cos(angle) * radius + lean, y + up, z + 0.5 + Math.sin(angle) * radius];
  };
  // The point of a haunted roof leans a little.
  const lean = look.curved ? 0.1 : 0;
  const ring = (
    r0: number,
    y0: number,
    r1: number,
    y1: number,
    l0: number,
    l1: number,
    sprite: Wall | 'roof',
    color: Color,
  ) => {
    for (let index = 0; index < count; index++) {
      const middle = ((index + 0.5) * 2 * Math.PI) / count;
      const light = 0.78 + 0.16 * Math.sin(middle) + 0.1 * Math.cos(middle - 2.4) + (r0 > r1 ? 0.08 : 0);
      pen.surface(
        [at(index, r0, y0, l0), at(index + 1, r0, y0, l0), at(index + 1, r1, y1, l1), at(index, r1, y1, l1)],
        sprite,
        color,
        [
          [(index % 5) * 0.1, (y0 * 0.4) % 0.5],
          [(index % 5) * 0.1 + 0.1, (y0 * 0.4) % 0.5],
          [(index % 5) * 0.1 + 0.1, ((y0 * 0.4) % 0.5) + Math.min(0.45, (y1 - y0) * 0.4)],
          [(index % 5) * 0.1, ((y0 * 0.4) % 0.5) + Math.min(0.45, (y1 - y0) * 0.4)],
        ],
        light,
      );
    }
  };
  ring(0.46, 0, 0.46, 0.42, 0, 0, 'wallA', wall);
  ring(0.62, 0.34, 0.34, 0.42 + look.spire * 0.3, 0, lean * 0.2, 'roof', tile);
  ring(0.34, 0.42 + look.spire * 0.3, 0.02, 0.42 + look.spire, lean * 0.2, lean, 'roof', tile);
  const top = 0.42 + look.spire;
  pen.box([x + 0.48 + lean, y + top - 0.06, z + 0.48], [x + 0.52 + lean, y + top + 0.3, z + 0.52], look.trim);
}

function battlement(pen: Pen, [x, y, z]: Point3, joins: Joined, color: Color, used: Used): void {
  const size = 0.26;
  const spots = [0, 0.5 - size / 2, 1 - size];
  spots.forEach((a, i) =>
    spots.forEach((c, j) => {
      const isEdge =
        (i === 0 && !joins.left) || (i === 2 && !joins.right) || (j === 0 && !joins.back) || (j === 2 && !joins.front);
      if (!isEdge || (i === 1 && j === 1)) return;
      const isBlocked =
        (i === 0 && used(x - 1, y, z)) ||
        (i === 2 && used(x + 1, y, z)) ||
        (j === 0 && used(x, y, z - 1)) ||
        (j === 2 && used(x, y, z + 1));
      if (isBlocked) return;
      const out = 0.03;
      pen.box([x + a - out, y, z + c - out], [x + a + size + out, y + 0.3, z + c + size + out], color, 'wallA');
    }),
  );
}

function parapet(pen: Pen, [x, y, z]: Point3, joins: Joined, color: Color): void {
  const [thin, high] = [0.08, 0.14];
  if (!joins.left) pen.box([x, y, z], [x + thin, y + high, z + 1], color, 'wallA');
  if (!joins.right) pen.box([x + 1 - thin, y, z], [x + 1, y + high, z + 1], color, 'wallA');
  if (!joins.back) pen.box([x, y, z], [x + 1, y + high, z + thin], color, 'wallA');
  if (!joins.front) pen.box([x, y, z + 1 - thin], [x + 1, y + high, z + 1], color, 'wallA');
}

/** Posts under the cells that hang, down to what is under them. */
function posts(pen: Pen, cells: readonly Cell[], look: Look, used: Used, isOwn: Used): void {
  for (const [x, y, z] of cells) {
    if (y === 0 || used(x, y - 1, z) || isOwn(x, y - 1, z)) continue;
    let low = y;
    while (low > 0 && !used(x, low - 1, z)) low--;
    // Only the corners of the floor have a post: more of them hide the pieces behind.
    for (const [a, besideX] of [
      [0.1, -1],
      [0.82, 1],
    ] as const)
      for (const [c, besideZ] of [
        [0.1, -1],
        [0.82, 1],
      ] as const)
        if (!used(x + besideX, y, z) && !used(x, y, z + besideZ))
          pen.box([x + a, low, z + c], [x + a + 0.08, y, z + c + 0.08], mix(look.trim, WHITE, 0.15));
    // A beam under the floor.
    pen.box([x + 0.02, y - 0.1, z + 0.02], [x + 0.98, y, z + 0.98], look.trim);
  }
}

/** The mark of a piece goes on its highest cell in front that sticks out. */
export function markFace(body: Body, plan: Plan): Face | undefined {
  const { axis, end } = body.side;
  const inner = body.exits.map((cell): Cell => [
    cell[0] - (axis === 0 ? end : 0),
    cell[1],
    cell[2] - (axis === 2 ? end : 0),
  ]);
  // The first point of view comes first: the block shows it the most.
  const seen = [0, 1, 2, 3]
    .map((face) => inner.filter((cell) => plan.isSeen(...cell, face)))
    .find(({ length }) => length > 0);
  const across = (cell: Cell) => cell[1] * 2 + (axis === 2 ? cell[0] : cell[2]);
  const cell = (seen ?? inner).reduce<Cell | undefined>(
    (best, one) => (!best || across(one) > across(best) ? one : best),
    undefined,
  );
  return cell && axis !== 1 ? { cell, axis, end } : undefined;
}

function drawGlyph(pen: Pen, face: Face, glyph: Glyph, kind: Kind): void {
  const stroke = (wide: number, out: number, color: Color) => {
    for (const line of GLYPHS[glyph])
      line.slice(1).forEach((to, index) => {
        const from = line[index]!;
        const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
        const size = Math.hypot(dx, dy);
        const [ux, uy] = [(dx / size) * wide, (dy / size) * wide];
        // Both ends are round.
        const ends = [...Array.from({ length: 7 }, (_, step) => -Math.PI / 2 + (step * Math.PI) / 6)];
        const arc = ([a, b]: Uv, sign: number) =>
          ends.map((angle) => {
            const [c, s] = [Math.cos(angle) * sign, Math.sin(angle) * sign];
            return onFace(face, 0.5 + a + ux * c - uy * s, 0.5 + b + uy * c + ux * s, out);
          });
        pen.polygon(
          [...arc(to, 1), ...arc(from, -1)].map((at) => ({ at, uv: pen.uv('wallA', 0.25, 0.25), push: 1 })),
          // More than white: the picture of the wall is not white.
          { color: times(color, WHITE), glow: color[0] > 0.5 ? 1 : 0 },
        );
      });
  };
  const isDark = kind !== 'needs';
  if (pen.atlas) stroke(0.13, 0.02, isDark ? [0.05, 0.1, 0.06] : [0.24, 0.02, 0.02]);
  stroke(0.055, 0.03, isDark && !pen.atlas ? [0.08, 0.06, 0.1] : WHITE);
}

/** The island under the building, and what is on it. */
export function groundMesh(skin: Theme, atlas: Atlas, { n, seed }: Plan, height: number): PieceMesh {
  const look = LOOKS[skin];
  const pen = new Pen(atlas);
  const count = 18;
  const middle = n / 2;
  const radius = (index: number) => n * 0.5 * 1.38 + 0.5 + noise(seed, index % count, 51) * 0.5;
  const at = (index: number, part: number, up: number): Point3 => {
    const angle = ((index % count) * 2 * Math.PI) / count;
    // Between a circle and a square, as the building.
    const square = 1 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
    const far = radius(index) * (0.72 + 0.28 * (square / 1.2)) * part;
    return [middle + Math.cos(angle) * far, up, middle + Math.sin(angle) * far];
  };
  const layers = [
    { part: 1, up: -0.02 },
    { part: 0.98, up: -0.35 },
    { part: 0.8, up: -0.9 },
    { part: 0.45, up: -1.7 },
    { part: 0.12, up: -2.3 },
  ];
  // The rock is not regular, except for its top.
  const jag = (index: number, layer: number) => (layer < 2 ? 0 : (noise(seed, index % count, layer, 52) - 0.5) * 0.5);
  // One picture for the whole top: no line goes from the middle to the edge.
  const spot = (at: Point3, light: number): Corner => ({
    at,
    uv: pen.uv('wallA', 0.5 + (at[0] - middle) / (n * 2.4), 0.5 + (at[2] - middle) / (n * 2.4)),
    light,
  });
  for (let index = 0; index < count; index++) {
    // The building hides the light from the ground beside it.
    const [a0, a1] = [at(index, 0.66, -0.02), at(index + 1, 0.66, -0.02)];
    const [b0, b1] = [at(index, 1, -0.02), at(index + 1, 1, -0.02)];
    pen.polygon([spot([middle, -0.02, middle], 0.4), spot(a1, 0.62), spot(a0, 0.62)], { color: look.ground });
    pen.polygon([spot(a0, 0.62), spot(a1, 0.62), spot(b1, 1.3), spot(b0, 1.3)], { color: look.ground });
    layers.slice(1).forEach(({ part, up }, layer) => {
      const before = layers[layer]!;
      const light = 0.95 - layer * 0.12 + (index % 2) * 0.08 + Math.sin((index * 2 * Math.PI) / count) * 0.08;
      const [u, v] = [(index % 4) * 0.25, 0.9 - layer * 0.2];
      pen.surface(
        [
          at(index, before.part, before.up + jag(index, layer)),
          at(index + 1, before.part, before.up + jag(index + 1, layer)),
          at(index + 1, part, up + jag(index + 1, layer + 1)),
          at(index, part, up + jag(index, layer + 1)),
        ],
        'wallA',
        layer === 0 ? mix(look.ground, look.rock, 0.5) : look.rock,
        [
          [u, v],
          [u + 0.25, v],
          [u + 0.25, v - 0.18],
          [u, v - 0.18],
        ],
        light,
      );
    });
  }
  // The objects go on the free corners of the island.
  const around: Sprite[] = ['tree', 'group', 'lamp', 'animal', 'group', 'small', 'lamp'];
  around.forEach((sprite, index) => {
    const angle = ((index + 0.3 + noise(seed, index, 53) * 0.4) * 2 * Math.PI) / around.length;
    const square = 1 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
    const far = (n / 2) * square + 0.42;
    const foot: Point3 = [middle + Math.cos(angle) * far, 0, middle + Math.sin(angle) * far];
    const size = SIZES[sprite as keyof typeof SIZES] * (sprite === 'tree' ? 0.9 : 1);
    pen.object(sprite, foot, size);
    if (sprite === 'lamp') pen.halo([foot[0], size * 0.75, foot[2]], 1.2, look.lamp, 0.5);
  });
  if (look.isFree) {
    pen.object('flying', [middle - n * 0.75, height * 0.72, middle - n * 0.2], SIZES.flying);
    pen.object('flying', [middle + n * 0.5, height * 0.95, middle - n * 0.7], SIZES.flying * 0.75);
  }
  // Boo is always at the right of the building, so it hides no piece.
  pen.object('ghost', [middle, height * 0.5, middle], SIZES.ghost * 1.25, 1, n * 0.5 * 1.42 + 1.1);
  return pen.mesh;
}

export const countOf = ({ solid, clear, glow }: PieceMesh) => (solid.length + clear.length + glow.length) / STRIDE;
