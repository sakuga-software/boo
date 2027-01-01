import { pick } from '../../world/city';
import { noise, type Cell } from '../../world/shape';
import { hex, type Color } from '../../skins';
import type { Kind } from '../../world/world';
import { MODE } from '../engine/mode';
import type { Vector } from '../engine/painter';
import { corners, LAYER, mix, mul, WHITE, type P3, type Uv } from '../engine/pen';
import type { Face } from '../../world/mark';
import { normalOf, onFace, rightOf, slab, WALL, type Box, type Used } from '../engine/walls';
import { BAMBOO, GOLD, LAMP, TINT, WOOD, type JapanPen, type Leaves, type Site, type Sprite } from './look';
import type { Beside } from './roofs';
import { tree } from './trees';

// What is on the walls and on the roofs of the Japanese world.

const LANTERN: Color = [1, 0.93, 0.78];

/** How free each corner of a cloth is, for the corners of `corners`, and where its wave is. */
const freedom = (top: number, bottom: number, wave: number, next = wave): Uv[] => [
  [bottom, next],
  [bottom, next],
  [top, wave],
  [top, wave],
];

/** The short curtain over a door. */
export function noren(pen: JapanPen, face: Face, tint: Color, phase: number, wide: number): void {
  const color = mul(mix(tint, [0.1, 0.12, 0.3], 0.25), 0.9);
  const left = 0.5 - wide / 2;
  slab(pen, face, { across: [left, left + wide], up: [0.83, 0.86], out: [0.02, 0.1], color: WOOD, sides: 'tb' });
  const [count, part] = [4, (wide - 0.08) / 4];
  for (let index = 0; index < count; index++) {
    const from = left + 0.052 + index * part;
    for (const [high, low, top, bottom] of [
      [0.84, 0.68, 0, 0.4],
      [0.68, 0.5, 0.4, 1],
    ] as const)
      pen.poly(
        corners(from, low, from + part - 0.024, high).map(([r, u]) => onFace(face, r, u, 0.08)),
        {
          color,
          layer: LAYER.plaster,
          uv: corners(0, 0, 0.2, 0.3),
          normal: normalOf(face),
          mode: MODE.cloth,
          sway: 0.09,
          phase: phase + index * 0.5,
          face: freedom(top, bottom, index * 0.2),
        },
      );
  }
}

/** A long flag beside a wall (nobori). */
export function banner(pen: JapanPen, face: Face, tint: Color, phase: number): void {
  const [out, count, part] = [0.3, 5, 0.26];
  const color = mix(tint, WHITE, 0.2);
  pen.bar(onFace(face, 0.1, 0.72, WALL), onFace(face, 0.1, 0.72, out + 0.05), 0.035, WOOD);
  for (let index = 0; index < count; index++) {
    const high = 0.7 - index * part;
    pen.poly(
      corners(0.04, high - part, out, high).map(([o, u]) => onFace(face, 0.1, u, o)),
      {
        color: index === 0 || index === count - 1 ? mul(color, 0.7) : color,
        layer: LAYER.plaster,
        uv: corners(0, 0, 0.2, 0.3),
        normal: rightOf(face),
        mode: MODE.cloth,
        sway: 0.16,
        phase,
        face: freedom(index / count, (index + 1) / count, index * 0.25, index * 0.25 + 0.25),
      },
    );
  }
}

/** A lamp under a roof. It is red only for a piece that needs the person. */
export function lantern(pen: JapanPen, face: Face, right: number, kind: Kind, phase: number, isLit: boolean): void {
  let tint = LANTERN;
  if (kind === 'needs') tint = [1, 0.36, 0.24];
  else if (kind === 'ready') tint = [0.86, 1, 0.7];
  const [x, y, z] = onFace(face, right, 0.86, 0.2);
  pen.card('lantern', [x, y, z], 0.46, {
    from: 'top',
    tint: isLit ? tint : mul(tint, 0.7),
    sway: 0.16,
    phase,
    nearer: 0.06,
    glow: isLit ? 1 : 0,
  });
  if (isLit) pen.halo([x, y - 0.25, z], 0.75, kind === 'needs' ? [1, 0.25, 0.12] : LAMP, 0.6, phase);
}

export function balcony(pen: JapanPen, face: Face, wood: Color, tint: Color): void {
  const deep = 0.25;
  const color = mix(tint, wood, 0.55);
  const at = (right: number, up: number, out = deep - 0.02) => onFace(face, right, up, out);
  slab(pen, face, { across: [0.03, 0.97], up: [0.02, 0.07], out: [WALL, deep], color: mul(wood, 1.1) });
  for (const [up, thick] of [
    [0.32, 0.045],
    [0.19, 0.025],
  ] as const) {
    pen.bar(at(0, up), at(1, up), thick, color);
    for (const right of [0.05, 0.95]) pen.bar(at(right, up, 0), at(right, up, deep), thick, color);
  }
  for (const right of [0.05, 0.28, 0.5, 0.72, 0.95]) pen.bar(at(right, 0.06), at(right, 0.34), 0.03, wood);
  for (const right of [0.05, 0.95]) pen.bar(at(right, 0.34), at(right, 0.4), 0.05, GOLD);
}

/** Bamboo in front of the wall of a draft. */
export function scaffold(
  pen: JapanPen,
  face: Face,
  { phase, hasCloth, left, right }: { phase: number; hasCloth: boolean; left: Beside; right: Beside },
): void {
  const out = 0.16;
  const at = (r: number, u: number, more = 0) => onFace(face, r, u, out + more);
  const [from, to] = [left === 'in' ? 0 : -0.06, right === 'in' ? 1 : 1.06];
  for (const r of [0.08, 0.92]) pen.bar(at(r, -0.02), at(r, 1.06), 0.05, BAMBOO);
  for (const u of [0.3, 0.86]) pen.bar(at(from, u, 0.03), at(to, u, 0.03), 0.04, mul(BAMBOO, 0.9));
  pen.bar(at(0.08, 0.3, 0.05), at(0.92, 0.86, 0.05), 0.035, mul(BAMBOO, 0.8));
  slab(pen, face, { across: [0.04, 0.96], up: [0.24, 0.27], out: [0, out + 0.02], color: hex('#A98A5C'), sides: 'tb' });
  if (!hasCloth) return;
  const [count, part] = [3, 0.24];
  for (let index = 0; index < count; index++) {
    const high = 0.84 - index * part;
    const [top, bottom] = [index / count, (index + 1) / count];
    pen.poly(
      corners(0.14, high - part, 0.86, high).map(([r, u]) => at(r, u, 0.07)),
      {
        color: [0.8, 0.78, 0.74],
        layer: LAYER.plaster,
        uv: corners(0, 0, 0.5, 0.2),
        normal: normalOf(face),
        mode: MODE.cloth,
        sway: 0.12,
        phase,
        face: corners(0, bottom, 1, top).map(([wave, free]) => [free, wave]),
      },
    );
  }
}

/** The posts and the planks on the top of a draft. */
export function worksite(pen: JapanPen, tops: readonly Cell[], seed: number): void {
  for (const [x, y, z] of tops) {
    for (const [a, b] of corners(0.06, 0.06, 0.94, 0.94))
      pen.bar([x + a, y + 1, z + b], [x + a, y + 1.34, z + b], 0.045, BAMBOO);
    if (noise(seed, x, y, z, 74) >= 0.5) continue;
    for (let index = 0; index < 3; index++) {
      const up = y + 1.04 + index * 0.05;
      const across = z + 0.3 + index * 0.1;
      pen.bar([x + 0.2, up, across], [x + 0.85, up, across + 0.04], 0.07, hex('#B08D5E'));
    }
  }
}

/** The cells that hang stand on a frame of posts, as the temples on the hills. */
export function stilts(pen: JapanPen, cells: readonly Cell[], used: Used, wood: Color): void {
  const color = mix(wood, [0.5, 0.36, 0.26], 0.35);
  for (const [x, y, z] of cells) {
    if (y === 0 || used(x, y - 1, z)) continue;
    let low = y;
    while (low > 0 && !used(x, low - 1, z)) low--;
    const posts = corners(x + 0.1, z + 0.1, x + 0.9, z + 0.9);
    const sides = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const;
    posts.forEach(([a, b], index) => {
      pen.bar([a, low, b], [a, y, b], 0.085, color);
      const [c, d] = posts[(index + 1) % 4]!;
      const [dx, dz] = sides[index]!;
      if (used(x + dx, y - 1, z + dz)) return;
      for (let up = low; up < y; up++) {
        pen.bar([a, up + 0.5, b], [c, up + 0.5, d], 0.05, color);
        pen.bar([a, up + 0.05, b], [c, up + 0.95, d], 0.035, mul(color, 0.85));
      }
    });
    pen.box([x - 0.02, y - 0.1, z - 0.02], [x + 1.02, y, z + 1.02], mul(color, 0.8), LAYER.timber, 'tb');
  }
}

interface Deck {
  seed: number;
  kind: Kind;
  tint: Color;
  wood: Color;
  isLit: boolean;
  room: number;
  cells: readonly Cell[];
  site: Site;
  /** Nothing high goes on it: it is in front of a mark. */
  isBare: boolean;
}

/** A flat roof with a rail, and a garden, a bath or a mast on it. */
export function terrace(pen: JapanPen, box: Box, deck: Deck): void {
  const { x0, z0, x1, z1, y } = box;
  const { seed, tint, wood, cells, site } = deck;
  const floor = mix(hex('#B98A5C'), tint, 0.2);
  pen.box([x0 + 0.02, y, z0 + 0.02], [x1 - 0.02, y + 0.05, z1 - 0.02], floor, LAYER.timber, 'b');
  const isIn = (x: number, z: number) => x >= x0 && x < x1 && z >= z0 && z < z1;
  for (const [x, , z] of cells)
    for (const [dx, dz] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      if (isIn(x + dx, z + dz) || site.used(x + dx, y, z + dz)) continue;
      const [a, b] = [x + 0.5 + dx * 0.45, z + 0.5 + dz * 0.45];
      const [alongX, alongZ] = [dx ? 0 : 0.5, dz ? 0 : 0.5];
      rail(pen, [a - alongX, y, b - alongZ], [a + alongX, y, b + alongZ], mix(tint, wood, 0.55), wood);
    }
  if (deck.isBare) return;
  const phase = noise(seed, 75) * 2 * Math.PI;
  if (cells.length >= 2 && site.baths > 0) {
    site.baths--;
    return bath(pen, [(x0 + x1) / 2, y + 0.05, (z0 + z1) / 2], phase);
  }
  cells.forEach(([x, , z], index) => {
    if (index > 0 && noise(seed, index, 77) < 0.45) return;
    const what = pick(deck.room >= 3 ? HIGH : LOW, seed, index, x, 78);
    object(pen, what, [x + 0.5, y + 0.05, z + 0.5], { ...deck, seed: seed + index }, phase);
  });
}

const LOW = ['sake', 'iris', 'fox', 'lamps'] as const;
const HIGH = ['pine', 'koi', 'sake', 'lamps', 'sakura', 'iris', 'fox'] as const;
type RoofObject = (typeof HIGH)[number];
const HEIGHTS = { sake: 0.5, iris: 0.55, fox: 0.62 } satisfies Partial<Record<Sprite, number>>;

function object(pen: JapanPen, what: RoofObject, at: Vector, { seed, kind, wood, isLit, site }: Deck, phase: number) {
  if (what === 'pine' || what === 'sakura') return potted(pen, at, what, seed, wood, site.leaves);
  if (what === 'koi') return streamers(pen, at, 1.7, phase, kind);
  if (what !== 'lamps') return pen.card(what, at, HEIGHTS[what], { sway: what === 'iris' ? 0.05 : 0, phase });
  const [x, y, z] = at;
  pen.bar(at, [x, y + 0.85, z], 0.05, wood);
  pen.bar([x - 0.22, y + 0.82, z], [x + 0.22, y + 0.82, z], 0.04, wood);
  for (const side of [-0.2, 0.2]) {
    pen.card('lantern', [x + side, y + 0.82, z], 0.4, {
      from: 'top',
      sway: 0.16,
      phase: phase + side * 9,
      tint: LANTERN,
      glow: isLit ? 1 : 0,
    });
    if (isLit) pen.halo([x + side, y + 0.6, z], 0.7, LAMP, 0.6, phase);
  }
}

function potted(pen: JapanPen, [x, y, z]: Vector, kind: 'pine' | 'sakura', seed: number, wood: Color, leaves: Leaves) {
  pen.box([x - 0.24, y, z - 0.24], [x + 0.24, y + 0.16, z + 0.24], mul(wood, 1.2), LAYER.timber, 'b');
  tree(pen, [x, y + 0.14, z], kind === 'pine' ? 1.05 : 1.15, kind, seed, leaves);
}

function rail(pen: JapanPen, from: Vector, to: Vector, color: Color, wood: Color): void {
  const at = (part: number, up: number): P3 => [
    from[0] + (to[0] - from[0]) * part,
    from[1] + up,
    from[2] + (to[2] - from[2]) * part,
  ];
  pen.bar(at(0, 0.34), at(1, 0.34), 0.05, color);
  pen.bar(at(0, 0.2), at(1, 0.2), 0.028, color);
  for (const part of [0, 0.33, 0.67, 1]) pen.bar(at(part, 0), at(part, 0.36), 0.035, wood);
  for (const part of [0, 1]) pen.bar(at(part, 0.36), at(part, 0.42), 0.055, GOLD);
}

/** A hot bath, with Boo in it. */
function bath(pen: JapanPen, [x, y, z]: Vector, phase: number): void {
  const count = 12;
  const color = hex('#C79A64');
  const at = (index: number, radius: number, up: number): P3 => {
    const angle = (index * 2 * Math.PI) / count;
    return [x + Math.cos(angle) * radius, y + up, z + Math.sin(angle) * radius];
  };
  for (let index = 0; index < count; index++) {
    const next = index + 1;
    pen.poly([at(next, 0.44, 0), at(index, 0.44, 0), at(index, 0.46, 0.34), at(next, 0.46, 0.34)], {
      color: mul(color, index % 2 ? 0.86 : 1),
      layer: LAYER.plaster,
    });
    pen.poly([at(next, 0.46, 0.34), at(index, 0.46, 0.34), at(index, 0.38, 0.34), at(next, 0.38, 0.34)], {
      color: mul(color, 1.1),
    });
    pen.poly([[x, y + 0.28, z], at(next, 0.39, 0.28), at(index, 0.39, 0.28)], { color: WHITE, mode: MODE.water });
  }
  pen.card('booSleep', [x, y + 0.1, z], 0.62, { sway: 0.02, phase, upright: 0.9, nearer: 0.02 });
  for (let index = 0; index < 5; index++) {
    const [a, b] = [noise(index, 1) - 0.5, noise(index, 2) - 0.5];
    pen.steam([x + a * 0.5, y + 0.45, z + b * 0.5], 0.3, 0.5, index / 5 + phase);
  }
}

/** Three carps that swim in the wind, on a mast. */
function streamers(pen: JapanPen, [x, y, z]: Vector, height: number, phase: number, kind: Kind): void {
  pen.bar([x, y, z], [x, y + height, z], 0.045, BAMBOO);
  pen.box([x - 0.05, y + height, z - 0.05], [x + 0.05, y + height + 0.1, z + 0.05], GOLD, LAYER.plain, 'b');
  const [left, top, right] = [pen.uvOf('koi')[0]![0], pen.uvOf('koi')[3]![1], pen.uvOf('koi')[1]![0]];
  const bottom = pen.uvOf('koi')[0]![1];
  const fish: readonly (readonly [down: number, size: number, color: Color])[] = [
    [0.2, 0.4, [0.3, 0.33, 0.42]],
    [0.56, 0.34, TINT[kind]],
    [0.88, 0.27, [0.95, 0.85, 0.7]],
  ];
  const steps = 6;
  fish.forEach(([down, size, color], index) => {
    const length = size * pen.ratioOf('koi');
    for (let step = 0; step < steps; step++) {
      const [a, b] = [step / steps, (step + 1) / steps];
      const at = ([along, up]: Uv): P3 => [
        x + 0.04 + along * length * 0.72,
        y + height - down - 0.06 * along + up * size,
        z - along * length * 0.69,
      ];
      pen.poly(corners(a, 0, b, 1).map(at), {
        color: mul(color, 1.25),
        layer: LAYER.picture,
        uv: corners(left + a * (right - left), bottom, left + b * (right - left), top),
        normal: [0.69, 0, 0.72],
        mode: MODE.cloth,
        sway: 0.15,
        phase: phase + index,
        face: corners(a, a * 0.9, b, b * 0.9).map(([free]) => [free, free * 0.9]),
      });
    }
  });
}
