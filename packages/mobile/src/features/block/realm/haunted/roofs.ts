import type { Color } from '../../skins';
import { LAYER, mix, mul, type P3 } from '../engine/pen';
import { cone, drum, plate } from '../engine/roofs';
import type { Box } from '../engine/walls';
import { INK, IRON, type HauntedPen } from './look';

// The roofs of the manor: steep and hollow slopes with a flat top and a crown of iron, and hats that bend.

interface RoofLook {
  tile: Color;
  /** The light of the state. It is off when nobody is there. */
  glow: Color;
  isLit: boolean;
  phase: number;
}

/** How far the slope is from the edge: fast at its foot, then almost straight up. */
const hollow = (slope: number) => 0.34 * slope ** 0.45 + 0.1 * slope;

/** Four steep slopes, a flat top, and a small window in each large side. */
export function mansard(pen: HauntedPen, { x0, z0, x1, z1, y }: Box, height: number, look: RoofLook): void {
  const { tile, glow, isLit, phase } = look;
  const rows = [0, 0.08, 0.3, 0.65, 1];
  const at = (slope: number, corner: number): P3 => {
    const inset = hollow(slope);
    const [x, z] = [
      [x0 + inset, z1 - inset],
      [x1 - inset, z1 - inset],
      [x1 - inset, z0 + inset],
      [x0 + inset, z0 + inset],
    ][corner % 4] as [number, number];
    return [x, y - 0.06 + height * slope, z];
  };
  for (let side = 0; side < 4; side++) {
    const length = side % 2 ? z1 - z0 : x1 - x0;
    rows.slice(1).forEach((to, row) => {
      const from = rows[row]!;
      const [a, b] = [hollow(from), hollow(to)];
      pen.poly([at(from, side), at(from, side + 1), at(to, side + 1), at(to, side)], {
        color: tile,
        layer: LAYER.tiles,
        uv: [
          [a, -from * height],
          [length - a, -from * height],
          [length - b, -to * height],
          [b, -to * height],
        ],
        shade: [0.8 + from * 0.3, 0.8 + from * 0.3, 0.8 + to * 0.3, 0.8 + to * 0.3],
      });
      pen.bar(at(from, side), at(to, side), 0.06, IRON);
    });
    const low = ([a, b, c]: P3): P3 => [a, b - 0.07, c];
    pen.poly([low(at(0, side)), low(at(0, side + 1)), at(0, side + 1), at(0, side)], { color: INK });
    crown(pen, at(1, side), at(1, side + 1));
    if (length > 0.9 && height > 0.6) dormer(pen, at, side, height, look);
  }
  const top = [0, 1, 2, 3].map((corner) => at(1, corner));
  pen.poly(top, { color: mul(tile, 0.7), normal: [0, 1, 0] });
  if (isLit) {
    const [a, , c] = [top[0]!, top[1]!, top[2]!];
    pen.halo([(a[0] + c[0]) / 2, a[1] + 0.05, (a[2] + c[2]) / 2], 0.7, glow, 0.14, phase);
  }
}

/** The iron points on the edge of a flat top. */
function crown(pen: HauntedPen, from: P3, to: P3): void {
  const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
  const count = Math.max(2, Math.round(length * 6));
  const at = (index: number, up: number): P3 => [
    from[0] + ((to[0] - from[0]) * index) / count,
    from[1] + up,
    from[2] + ((to[2] - from[2]) * index) / count,
  ];
  pen.bar(at(0, 0.06), at(count, 0.06), 0.03, IRON);
  for (let index = 0; index <= count; index++) {
    const isEnd = index === 0 || index === count;
    const height = index % 2 ? 0.12 : 0.18;
    pen.bar(at(index, 0), at(index, isEnd ? 0.3 : height), isEnd ? 0.045 : 0.022, IRON);
  }
}

/** A round window in the slope, as an eye. */
function dormer(
  pen: HauntedPen,
  at: (slope: number, corner: number) => P3,
  side: number,
  height: number,
  { tile, glow, isLit, phase }: RoofLook,
): void {
  const [a, b] = [at(0.42, side), at(0.42, side + 1)];
  const isAlongX = side % 2 === 1;
  const end = side < 2 ? 1 : -1;
  const size = Math.min(0.46, height * 0.5);
  const middle: P3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const out = (far: number, across: number, up: number): P3 =>
    isAlongX
      ? [middle[0] + end * far, middle[1] + up, middle[2] + across]
      : [middle[0] + across, middle[1] + up, middle[2] + end * far];
  const steps = 8;
  const arc = (index: number, far: number, radius: number) => {
    const angle = (index / steps) * 2 * Math.PI;
    return out(far, Math.cos(angle) * radius, Math.sin(angle) * radius);
  };
  for (let index = 0; index < steps; index++)
    pen.poly(
      [
        arc(index, -0.2, size * 0.6),
        arc(index + 1, -0.2, size * 0.6),
        arc(index + 1, 0.12, size * 0.6),
        arc(index, 0.12, size * 0.6),
      ],
      {
        color: mul(tile, 0.8),
        isDouble: true,
      },
    );
  const point = out(0.13, 0, 0);
  plate(pen, 'rose', point, size * 1.16, {
    isAlongX,
    end,
    glow: isLit ? 1 : 0.02,
    phase,
    ...(isLit && { tint: glow }),
  });
}

/** A narrow tower, then a hat that bends at its end. */
export function hat(pen: HauntedPen, [x, y, z]: P3, room: number, wall: Color, lean: number, look: RoofLook): P3 {
  const { tile, glow, isLit, phase } = look;
  const neck = room >= 3 ? 0.62 : 0.1;
  drum(pen, [x, y, z], { sides: 6, radius: 0.4, top: 0.36, height: neck, color: wall, layer: LAYER.boards });
  if (neck > 0.5)
    for (const [isAlongX, end] of [
      [true, 1],
      [true, -1],
      [false, 1],
      [false, -1],
    ] as const)
      plate(pen, 'lancet', isAlongX ? [x + end * 0.37, y + 0.32, z] : [x, y + 0.32, z + end * 0.4], 0.44, {
        isAlongX,
        end,
        glow: isLit ? 1 : 0.02,
        phase,
        ...(isLit && { tint: glow }),
      });
  // The brim, then the long point.
  const brim = y + neck;
  cone(pen, [x, brim, z], {
    tile: mix(tile, INK, 0.3),
    sides: 10,
    height: 0.34,
    radius: 0.72,
    flare: 0.75,
    trim: IRON,
  });
  return cone(pen, [x, brim + 0.08, z], {
    tile,
    sides: 10,
    height: Math.min(room - neck - 0.5, 1.85),
    radius: 0.42,
    flare: 0.3,
    lean,
    trim: IRON,
  });
}

/** A chimney of stones that do not stand on one line. */
export function crookedChimney(pen: HauntedPen, [x, y, z]: P3, height: number, { glow, isLit, phase }: RoofLook): void {
  const count = 5;
  let top: P3 = [x, y, z];
  for (let index = 0; index < count; index++) {
    const shift = Math.sin(index * 1.7 + phase) * 0.06;
    const [low, high] = [y + (height * index) / count, y + (height * (index + 1)) / count];
    const half = index === count - 1 ? 0.17 : 0.12;
    pen.box(
      [x + shift - half, low, z - shift - half],
      [x + shift + half, high, z - shift + half],
      [1.1, 1.05, 1.2],
      LAYER.stone,
      '',
      1.3,
    );
    top = [x + shift, high, z - shift];
  }
  if (!isLit) return;
  for (let index = 0; index < 5; index++)
    pen.steam(top, 0.3, 0.6, index / 5 + phase, 0.12, mix(glow, [0.7, 0.8, 0.7], 0.45));
}
