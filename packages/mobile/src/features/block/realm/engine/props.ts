import type { Color } from '../../skins';
import type { Face } from '../../world/mark';
import { noise, type Cell } from '../../world/shape';
import type { Beside } from './house';
import type { Surroundings } from './realm';
import { GROUND, radians, type Island } from './island';
import { MODE } from './mode';
import type { Vector } from './painter';
import { corners, LAYER, mix, mul, WHITE, type P3, type Pen, type Uv } from './pen';
import { normalOf, onFace, picture, rightOf, slab, WALL, type Used } from './walls';

// The objects that more than one world has.

/** How free each corner of a cloth is, for the corners of `corners`, and where its wave is. */
export const freedom = (top: number, bottom: number, wave: number, next = wave): Uv[] => [
  [bottom, next],
  [bottom, next],
  [top, wave],
  [top, wave],
];

/** A long flag beside a wall (nobori). */
export function banner(pen: Pen, face: Face, tint: Color, phase: number, pole: Color): void {
  const [out, count, part] = [0.3, 5, 0.26];
  const color = mix(tint, WHITE, 0.2);
  pen.bar(onFace(face, 0.1, 0.72, WALL), onFace(face, 0.1, 0.72, out + 0.05), 0.035, pole);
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

/** A lamp on a wall. `glow`: its light. Undefined: it is off. */
export function lamp(
  pen: Pen<'lantern'>,
  face: Face,
  { right, phase, tint, glow, size = 0.46 }: { right: number; phase: number; tint: Color; glow?: Color; size?: number },
): void {
  const [x, y, z] = onFace(face, right, 0.86, 0.2);
  pen.card('lantern', [x, y, z], size, {
    from: 'top',
    tint: glow ? tint : mul(tint, 0.7),
    sway: 0.16,
    phase,
    nearer: 0.06,
    glow: glow ? 1 : 0,
  });
  if (glow) pen.halo([x, y - size * 0.55, z], 0.75, glow, 0.6, phase);
}

/** The colors of a work in progress: the posts, the floor, and the cloth. */
export interface SiteColors {
  post: Color;
  floor: Color;
  cloth: Color;
}

/** Posts and a floor in front of the wall of a draft. */
export function scaffold(
  pen: Pen,
  face: Face,
  { phase, hasCloth, left, right }: { phase: number; hasCloth: boolean; left: Beside; right: Beside },
  colors: SiteColors,
): void {
  const out = 0.16;
  const at = (r: number, u: number, more = 0) => onFace(face, r, u, out + more);
  const [from, to] = [left === 'in' ? 0 : -0.06, right === 'in' ? 1 : 1.06];
  for (const r of [0.08, 0.92]) pen.bar(at(r, -0.02), at(r, 1.06), 0.05, colors.post);
  for (const u of [0.3, 0.86]) pen.bar(at(from, u, 0.03), at(to, u, 0.03), 0.04, mul(colors.post, 0.9));
  pen.bar(at(0.08, 0.3, 0.05), at(0.92, 0.86, 0.05), 0.035, mul(colors.post, 0.8));
  slab(pen, face, { across: [0.04, 0.96], up: [0.24, 0.27], out: [0, out + 0.02], color: colors.floor, sides: 'tb' });
  if (!hasCloth) return;
  const [count, part] = [3, 0.24];
  for (let index = 0; index < count; index++) {
    const high = 0.84 - index * part;
    const [top, bottom] = [index / count, (index + 1) / count];
    pen.poly(
      corners(0.14, high - part, 0.86, high).map(([r, u]) => at(r, u, 0.07)),
      {
        color: colors.cloth,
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
export function worksite(pen: Pen, tops: readonly Cell[], seed: number, { post, floor }: SiteColors): void {
  for (const [x, y, z] of tops) {
    for (const [a, b] of corners(0.06, 0.06, 0.94, 0.94))
      pen.bar([x + a, y + 1, z + b], [x + a, y + 1.34, z + b], 0.045, post);
    if (noise(seed, x, y, z, 74) >= 0.5) continue;
    for (let index = 0; index < 3; index++) {
      const up = y + 1.04 + index * 0.05;
      const across = z + 0.3 + index * 0.1;
      pen.bar([x + 0.2, up, across], [x + 0.85, up, across + 0.04], 0.07, mul(floor, 1.05));
    }
  }
}

/** The cells that hang stand on a frame of posts. */
export function stilts(pen: Pen, cells: readonly Cell[], { used, hides }: Surroundings, color: Color): void {
  for (const [x, y, z] of cells) {
    if (y === 0 || used(x, y - 1, z)) continue;
    let low = y;
    while (low > 0 && !used(x, low - 1, z)) low--;
    pen.box([x - 0.02, y - 0.1, z - 0.02], [x + 1.02, y, z + 1.02], mul(color, 0.8), LAYER.timber, 'tb');
    // A frame that is in front of a mark is not there: the floor then hangs alone, as a balcony.
    if (hides({ x0: x, z0: z, x1: x + 1, z1: z + 1, y: low }, y - low)) continue;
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
  }
}

interface Window<Name extends string> {
  name: Name;
  /** In cells. */
  width: number;
  maxHeight: number;
  /** The height of its foot. Undefined: its middle is a little over the middle of the cell. */
  low?: number;
  isOn: boolean;
  /** The light around it. */
  light: Color;
  /** It multiplies the picture when the light is on. */
  tint?: Color;
  /** The color of what is behind it. Undefined: nothing is. */
  frame?: Color;
  hasWorker?: boolean;
  right?: number;
  phase: number;
}

/** The glow of a window with its light off: the chip still shows its glass. */
const DIM = 0.02;

/** A window on a wall, with its light. It returns its size. */
export function window<Name extends string>(
  pen: Pen<Name>,
  face: Face,
  look: Window<Name>,
): { width: number; low: number; height: number } {
  const { name, isOn, frame, right = 0.5, phase } = look;
  const ratio = pen.ratioOf(name);
  const height = Math.min(look.maxHeight, look.width / ratio);
  const width = height * ratio;
  const low = look.low ?? 0.52 - height / 2;
  if (frame)
    slab(pen, face, {
      across: [right - width * 0.44, right + width * 0.44],
      up: [low + 0.03, low + height - 0.05],
      out: [WALL, 0.01],
      color: frame,
    });
  picture(pen, face, name, {
    width,
    height,
    low,
    phase,
    right,
    glow: isOn ? 1 : DIM,
    tint: isOn ? (look.tint ?? WHITE) : [0.62, 0.64, 0.74],
    hasWorker: look.hasWorker ?? false,
  });
  if (isOn) pen.halo(onFace(face, right, low + height / 2, 0.14), 0.85, look.light, 0.2, phase);
  return { width, low, height };
}

/** A rail between two points. `tip`: the end of each post. */
export function rail(
  pen: Pen,
  from: Vector,
  to: Vector,
  { color, height, posts, tip }: { color: Color; height: number; posts: number; tip?: Color },
): void {
  const at = (part: number, up: number): P3 => [
    from[0] + (to[0] - from[0]) * part,
    from[1] + (to[1] - from[1]) * part + up,
    from[2] + (to[2] - from[2]) * part,
  ];
  for (const up of [0.9, 0.28]) pen.bar(at(0, height * up), at(1, height * up), 0.03, color);
  for (let index = 0; index <= posts; index++) {
    const part = index / posts;
    pen.bar(at(part, 0), at(part, height), 0.026, color);
    if (tip) pen.bar(at(part, height), at(part, height * 1.16), 0.045, tip);
  }
}

const SIDES = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

/** Calls `draw` for each side of a flat top that is over nothing, from one end to the other. */
export function edges(
  cells: readonly Cell[],
  used: Used,
  y: number,
  draw: (from: P3, to: P3, way: readonly [dx: number, dz: number]) => void,
): void {
  const isIn = (x: number, z: number) => cells.some((cell) => cell[0] === x && cell[2] === z);
  for (const [x, , z] of cells)
    for (const way of SIDES) {
      const [dx, dz] = way;
      if (isIn(x + dx, z + dz) || used(x + dx, y, z + dz)) continue;
      const [a, b] = [x + 0.5 + dx * 0.45, z + 0.5 + dz * 0.45];
      const [alongX, alongZ] = [dx ? 0 : 0.5, dz ? 0 : 0.5];
      draw([a - alongX, y, b - alongZ], [a + alongX, y, b + alongZ], way);
    }
}

/** A flag on a mast. It waves with the wind. */
export function flag(
  pen: Pen,
  [x, y, z]: Vector,
  {
    height,
    color,
    pole,
    phase,
    size = 0.5,
  }: { height: number; color: Color; pole: Color; phase: number; size?: number },
): void {
  pen.bar([x, y, z], [x, y + height, z], 0.035, pole);
  const steps = 5;
  for (let step = 0; step < steps; step++) {
    const [a, b] = [step / steps, (step + 1) / steps];
    /** The flag has a point at its end. */
    const at = (along: number, side: number): P3 => [
      x + along * size * 0.72,
      y + height - size * 0.28 + side * size * 0.26 * (1 - along * 0.85),
      z - along * size * 0.69,
    ];
    pen.poly([at(a, -1), at(b, -1), at(b, 1), at(a, 1)], {
      color: mul(color, step % 2 ? 0.92 : 1.05),
      layer: LAYER.plaster,
      uv: corners(0, 0, 0.1, 0.2),
      normal: [0.69, 0, 0.72],
      mode: MODE.cloth,
      sway: 0.14,
      phase,
      face: corners(a, a * 0.9, b, b * 0.9).map(([free]) => [free, free * 0.9]),
    });
  }
}

/** Flat blades that turn around a point, in front of `normal`. */
export function wheel(
  pen: Pen,
  at: Vector,
  {
    normal,
    count,
    length,
    wide,
    speed,
    color,
    phase = 0,
    layer = LAYER.timber,
  }: {
    normal: Vector;
    count: number;
    length: number;
    wide: number;
    speed: number;
    color: Color;
    phase?: number;
    layer?: number;
  },
): void {
  for (let index = 0; index < count; index++)
    for (const isBlade of [true, false]) {
      const [half, from] = isBlade ? [wide / 2, length * 0.22] : [0.022, 0];
      pen.poly([at, at, at, at], {
        color: isBlade ? color : mul(color, 0.55),
        layer: isBlade ? layer : LAYER.plain,
        uv: corners(0, 0, wide, length),
        normal,
        mode: MODE.spin,
        sway: speed,
        phase: phase + (index * 2 * Math.PI) / count,
        face: isBlade ? corners(0, from, wide, length) : corners(-half, from, half, length),
      });
    }
}

/** A line of small lamps between two posts at the edge of the ground. */
export function lampLine(
  pen: Pen<'lantern'>,
  { at, radius }: Island,
  [from, to]: readonly [from: number, to: number],
  { post, rope, tint, light, size = 0.27 }: { post: Color; rope: Color; tint: Color; light: Color; size?: number },
): void {
  const [a, b] = [from, to].map((degrees) => at(radians(degrees), radius(radians(degrees)) * 0.95)) as [P3, P3];
  for (const [x, y, z] of [a, b]) pen.bar([x, y, z], [x, y + 0.95, z], 0.045, post);
  const line = (part: number): P3 => [
    a[0] + (b[0] - a[0]) * part,
    GROUND + 0.93 - 0.8 * part * (1 - part),
    a[2] + (b[2] - a[2]) * part,
  ];
  for (let index = 0; index < 8; index++) pen.bar(line(index / 8), line((index + 1) / 8), 0.016, rope);
  for (let index = 1; index < 5; index++) {
    const [x, y, z] = line(index / 5);
    pen.card('lantern', [x, y, z], size, {
      from: 'top',
      sway: 0.18,
      phase: from + index,
      tint,
      glow: 1,
    });
    pen.halo([x, y - 0.15, z], 0.5, light, 0.5, index);
  }
}
