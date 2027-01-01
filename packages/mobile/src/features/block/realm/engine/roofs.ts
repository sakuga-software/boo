import type { Color } from '../../skins';
import { MODE } from './mode';
import { corners, LAYER, mul, type P3, type Pen } from './pen';
import type { Box } from './walls';

// The roofs that more than one world has: two slopes with a gable at each end, and a cone on a tower.

const EDGE = 0.07;

interface GableLook {
  tile: Color;
  /** The wall of the gable. */
  wall: Color;
  wallLayer: number;
  /** The boards along the edge of the gable. */
  trim: Color;
  height: number;
  /** How much less steep the slope is at its foot, from 0 to 1. */
  flare: number;
  /** What is on the wall of the gable. `at`: its middle, and its size. */
  dress?(at: P3, size: number, isAlongX: boolean, end: 1 | -1): void;
}

export function gable(pen: Pen, { x0, z0, x1, z1, y }: Box, look: GableLook): void {
  const { tile, wall, wallLayer, trim, height, flare } = look;
  const alongX = x1 - x0 >= z1 - z0;
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const length = (alongX ? x1 - x0 : z1 - z0) / 2;
  const depth = (alongX ? z1 - z0 : x1 - x0) / 2;
  /** A point of the roof: along the ridge, up, and across it. */
  const point = (along: number, up: number, across: number): P3 =>
    alongX ? [cx + along, y + up, cz + across] : [cx - across, y + up, cz + along];
  const rise = (slope: number) => -0.08 + (height + 0.08) * (slope * (1 - flare) + flare * slope * slope);
  const rows = [0, 0.3, 0.62, 1];
  const light = (slope: number) => 0.84 + 0.22 * slope;
  for (const side of [1, -1] as const)
    rows.slice(1).forEach((to, row) => {
      const from = rows[row]!;
      const at = (slope: number, along: number): P3 =>
        point(along * side * length, rise(slope), side * depth * (1 - slope));
      const uv = (slope: number, along: number) =>
        [along * length * 0.8, -slope * Math.hypot(depth, height) * 0.8] as const;
      pen.poly([at(from, -1), at(from, 1), at(to, 1), at(to, -1)], {
        color: tile,
        layer: LAYER.tiles,
        uv: [uv(from, -1), uv(from, 1), uv(to, 1), uv(to, -1)],
        shade: [light(from), light(from), light(to), light(to)],
      });
      if (row > 0) return;
      const low = ([a, b, c]: P3): P3 => [a, b - EDGE, c];
      pen.poly([low(at(0, -1)), low(at(0, 1)), at(0, 1), at(0, -1)], { color: mul(tile, 0.5) });
    });
  for (const end of [1, -1] as const) {
    const back = end * (length - 0.12);
    const normal = alongX ? ([end, 0, 0] as const) : ([0, 0, end] as const);
    rows.slice(1).forEach((to, row) => {
      const from = rows[row]!;
      const at = (slope: number, side: number) =>
        point(back, rise(slope) - 0.02, end * -side * depth * (1 - slope) * 0.97);
      const points = [at(from, 1), at(from, -1), at(to, -1), at(to, 1)];
      pen.poly(to === 1 ? points.slice(0, 3) : points, {
        color: wall,
        layer: wallLayer,
        normal,
        uv: points.map((_, index) => {
          const slope = index < 2 ? from : to;
          return [(index === 0 || index === 3 ? 1 : -1) * depth * (1 - slope) * 0.6, -rise(slope) * 0.6] as const;
        }),
      });
      for (const side of [1, -1]) {
        const verge = (slope: number) => point(end * length, rise(slope) + 0.01, side * depth * (1 - slope));
        pen.bar(verge(from), verge(to), 0.075, trim);
      }
    });
    look.dress?.(point(back + end * 0.012, rise(0.34), 0), Math.min(depth, height), alongX, end);
  }
  pen.bar(point(-length - 0.03, height + 0.02, 0), point(length + 0.03, height + 0.02, 0), 0.1, mul(tile, 0.62));
}

interface ConeLook {
  tile: Color;
  /** 4: a spire with flat sides. 10 or more: a round tower. */
  sides: number;
  height: number;
  radius: number;
  /** How much the foot of the roof opens, from 0 to 1. */
  flare: number;
  /** How far the point leans to a side, as an old hat. */
  lean?: number;
  trim: Color;
}

/** It returns its point. */
export function cone(pen: Pen, [x, y, z]: P3, look: ConeLook): P3 {
  const { tile, sides, height, radius, flare, lean = 0 } = look;
  const rows = [0, 0.18, 0.45, 0.75, 1];
  const turn = Math.PI / 4;
  const at = (slope: number, index: number): P3 => {
    const angle = turn + (index * 2 * Math.PI) / sides;
    const wide = radius * (1 - slope) * (1 - flare * Math.sin(slope * Math.PI) * 0.75) + 0.012;
    const bend = lean * slope ** 2.5;
    return [x + Math.cos(angle) * wide + bend, y + height * slope - 0.06, z + Math.sin(angle) * wide + bend * 0.5];
  };
  const around = 2 * Math.PI * radius;
  for (let index = 0; index < sides; index++) {
    const [u, v] = [(index / sides) * around * 0.8, ((index + 1) / sides) * around * 0.8];
    rows.slice(1).forEach((to, row) => {
      const from = rows[row]!;
      pen.poly([at(from, index + 1), at(from, index), at(to, index), at(to, index + 1)], {
        color: tile,
        layer: LAYER.tiles,
        uv: corners(v, -from * height * 0.8, u, -to * height * 0.8),
        shade: [0.86 + from * 0.2, 0.86 + from * 0.2, 0.86 + to * 0.2, 0.86 + to * 0.2],
      });
    });
    const low = (point: P3): P3 => [point[0], point[1] - 0.055, point[2]];
    pen.poly([low(at(0, index + 1)), low(at(0, index)), at(0, index), at(0, index + 1)], { color: mul(tile, 0.5) });
  }
  const tip = at(1, 0);
  pen.bar([tip[0], tip[1] - 0.06, tip[2]], [tip[0], tip[1] + 0.22, tip[2]], 0.035, look.trim);
  pen.box(
    [tip[0] - 0.045, tip[1] + 0.03, tip[2] - 0.045],
    [tip[0] + 0.045, tip[1] + 0.11, tip[2] + 0.045],
    look.trim,
    LAYER.plain,
  );
  return tip;
}

/** A round wall, such as a tower. */
export function drum(
  pen: Pen,
  [x, y, z]: P3,
  {
    sides,
    radius,
    top = radius,
    height,
    color,
    layer,
  }: { sides: number; radius: number; top?: number; height: number; color: Color; layer: number },
): void {
  const at = (index: number, up: number): P3 => {
    const angle = Math.PI / 4 + (index * 2 * Math.PI) / sides;
    const wide = radius + (top - radius) * up;
    return [x + Math.cos(angle) * wide, y + height * up, z + Math.sin(angle) * wide];
  };
  const around = 2 * Math.PI * radius * 0.6;
  for (let index = 0; index < sides; index++)
    pen.poly([at(index + 1, 0), at(index, 0), at(index, 1), at(index + 1, 1)], {
      color,
      layer,
      uv: corners(((index + 1) / sides) * around, 0, (index / sides) * around, -height * 0.6),
    });
}

/** A picture on a flat side, such as a window in a gable. */
export function plate<Name extends string>(
  pen: Pen<Name>,
  name: Name,
  [x, y, z]: P3,
  height: number,
  {
    isAlongX,
    end,
    glow,
    phase = 0,
    tint = [1, 1, 1],
  }: { isAlongX: boolean; end: 1 | -1; glow: number; phase?: number; tint?: Color },
): void {
  const half = (height * pen.ratioOf(name)) / 2;
  const at = (right: number, up: number): P3 =>
    isAlongX
      ? [x + end * 0.01, y + (up - 0.5) * height, z - end * right * half]
      : [x + end * right * half, y + (up - 0.5) * height, z + end * 0.01];
  pen.poly([at(-1, 0), at(1, 0), at(1, 1), at(-1, 1)], {
    color: tint,
    layer: LAYER.picture,
    uv: pen.uvOf(name),
    normal: isAlongX ? [end, 0, 0] : [0, 0, end],
    mode: MODE.decal,
    glow,
    phase,
    to: 'decal',
  });
}
