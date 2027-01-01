import type { Color } from '../../skins';
import { MODE } from '../engine/mode';
import type { Vector } from '../engine/painter';
import { corners, LAYER, mix, mul, WHITE, type P3, type Uv } from '../engine/pen';
import type { Face } from '../../world/mark';
import { onFace, WALL, type Box } from '../engine/walls';
import { GOLD, PAPER, SLATE, type JapanPen } from './look';

/** What is beside the end of a wall: nothing, a wall in front, the same piece, or another piece. */
export type Beside = 'out' | 'in' | 'own' | 'other';

interface RoofLook {
  tile: Color;
  wall: Color;
  /** `ridge`: four slopes, and a gable at each end of the ridge (irimoya). `point`: four slopes to a point (hogyo). */
  kind: 'ridge' | 'point';
  /** The free floors over the walls. */
  room: number;
  scale?: number;
}

const STEPS = 6;
/** The part of the slope where a gable starts. */
const GABLE = 0.52;
/** The thickness of the edge of a roof. */
const EDGE = 0.075;

const lower = ([x, y, z]: P3, down: number): P3 => [x, y - down, z];

export function roof(pen: JapanPen, { x0, z0, x1, z1, y }: Box, look: RoofLook): void {
  const { tile, wall, kind, room, scale = 1 } = look;
  const isPoint = kind === 'point';
  const alongX = x1 - x0 >= z1 - z0;
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const length = (alongX ? x1 - x0 : z1 - z0) / 2;
  const depth = (alongX ? z1 - z0 : x1 - x0) / 2;
  const height = Math.min(room - 0.9, (isPoint ? 1.12 : 0.86) * depth + 0.14) * scale;
  /** A point of the roof: along the ridge, up, and across it. */
  const point = (along: number, up: number, across: number): P3 =>
    alongX ? [cx + along, y + up, cz + across] : [cx - across, y + up, cz + along];
  // `slope` goes from 0 at the edge to 1 at the ridge. The roof is less steep at its edge.
  const rise = (slope: number) => -0.1 + (height + 0.1) * (0.5 * slope + 0.5 * slope * slope);
  /** The corners go up. `side`: from -1 to 1 along the edge. */
  const lift = (slope: number, side: number) => 0.17 * Math.max(0, 1 - slope / 0.5) ** 2 * Math.abs(side) ** 3.2;
  const hip = (slope: number) => (isPoint ? length * (1 - slope) : length - slope * depth);
  const ridge = length - GABLE * depth;
  const long = (slope: number) => (isPoint || slope <= GABLE ? hip(slope) : ridge + 0.1);
  const light = (slope: number) => 0.84 + 0.22 * slope;

  const slopeOf = (
    rows: readonly number[],
    at: (slope: number, side: number) => P3,
    width: (slope: number) => number,
  ) => {
    const uv = (slope: number, side: number): Uv => [side * width(slope) * 0.9 + 0.5, -slope * depth * 1.25];
    rows.slice(1).forEach((to, row) => {
      const from = rows[row]!;
      for (let step = 0; step < STEPS; step++) {
        const [a, b] = [-1 + (2 * step) / STEPS, -1 + (2 * (step + 1)) / STEPS];
        pen.poly([at(from, a), at(from, b), at(to, b), at(to, a)], {
          color: tile,
          layer: LAYER.tiles,
          uv: [uv(from, a), uv(from, b), uv(to, b), uv(to, a)],
          shade: [light(from), light(from), light(to), light(to)],
        });
        if (row === 0)
          pen.poly([lower(at(0, a), EDGE), lower(at(0, b), EDGE), at(0, b), at(0, a)], { color: mul(tile, 0.5) });
      }
    });
  };
  const rows = isPoint ? [0, 0.22, 0.46, 0.72, 0.97] : [0, 0.26, GABLE];
  for (const end of [1, -1]) {
    const front = (slope: number, side: number) =>
      point(side * end * long(slope), rise(slope) + lift(slope, side), end * depth * (1 - slope));
    slopeOf(rows, front, long);
    if (!isPoint) slopeOf([GABLE + 1e-4, 0.76, 1], front, long);
    slopeOf(
      rows,
      (slope, side) => point(end * hip(slope), rise(slope) + lift(slope, side), -side * end * depth * (1 - slope)),
      (slope) => depth * (1 - slope),
    );
  }

  const cap = mul(mix(tile, SLATE, 0.35), 0.72);
  const folds = isPoint ? rows : [0, 0.14, 0.26, GABLE];
  for (const a of [1, -1])
    for (const b of [1, -1]) {
      const at = (slope: number) =>
        point(a * hip(slope), rise(slope) + lift(slope, 1) + 0.025, b * depth * (1 - slope));
      folds.slice(1).forEach((to, index) => pen.bar(at(folds[index]!), at(to), 0.075, cap));
      pen.bar(at(0), lower(at(0), -0.09), 0.06, GOLD);
    }
  if (isPoint) return finial(pen, [cx, y + height - 0.02, cz], 0.5 * scale + depth * 0.2);

  for (const end of [1, -1]) {
    const wallAt = end * (ridge - 0.02);
    pen.poly(
      [
        point(wallAt, rise(GABLE), end * -0.48 * depth),
        point(wallAt, rise(GABLE), end * 0.48 * depth),
        point(wallAt, height - 0.05, 0),
      ],
      {
        color: mix(wall, WHITE, 0.12),
        layer: LAYER.lattice,
        uv: [
          [0, 0],
          [depth, 0],
          [depth / 2, 0.5],
        ],
        normal: alongX ? [end, 0, 0] : [0, 0, end],
      },
    );
    const top = point(end * (ridge + 0.1), height, 0);
    for (const side of [1, -1]) pen.bar(point(end * (ridge + 0.1), rise(GABLE), side * 0.5 * depth), top, 0.07, PAPER);
    const pendant = point(end * (ridge + 0.13), height - 0.16, 0);
    pen.bar(pendant, lower(pendant, 0.12), 0.09, GOLD);
  }
  const end = ridge + 0.14;
  pen.bar(point(-end, height + 0.04, 0), point(end, height + 0.04, 0), 0.14, cap);
  pen.bar(point(-end, height + 0.12, 0), point(end, height + 0.12, 0), 0.07, mul(cap, 1.25));
  for (const side of [1, -1]) {
    const tail = point(side * (end + 0.03), height + 0.27, 0);
    pen.bar(point(side * (end - 0.02), height + 0.1, 0), tail, 0.09, GOLD);
    pen.bar(tail, point(side * (end - 0.08), height + 0.36, 0), 0.06, GOLD);
  }
}

/** The golden mast at the point of a pagoda. */
function finial(pen: JapanPen, [x, y, z]: Vector, height: number): void {
  const ring = (half: number, low: number, high: number) =>
    pen.box([x - half, y + low, z - half], [x + half, y + high, z + half], GOLD, LAYER.plain, 'b');
  pen.bar([x, y - 0.05, z], [x, y + height, z], 0.035, GOLD);
  ring(0.07, -0.02, 0.06);
  for (let index = 0; index < 4; index++) {
    const low = height * (0.28 + index * 0.15);
    ring(0.065 - index * 0.009, low, low + 0.025);
  }
}

interface PagodaLook {
  tile: Color;
  wall: Color;
  wood: Color;
  isLit: boolean;
}

/** Two roofs, with a small room between them. */
export function pagoda(pen: JapanPen, box: Box, { tile, wall, wood, isLit }: PagodaLook): void {
  roof(pen, box, { tile, wall, kind: 'point', room: 1.55, scale: 0.9 });
  const [cx, cz] = [(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2];
  const [half, high] = [0.31, 0.72];
  const y = box.y + 0.3;
  for (const axis of [0, 2] as const)
    for (const end of [1, -1] as const) {
      const at = (right: number, up: number, out = 0): P3 => {
        const side = (right - 0.5) * 2 * half;
        return axis === 2
          ? [cx + end * side, y + up, cz + end * (half + out)]
          : [cx + end * (half + out), y + up, cz - end * side];
      };
      pen.poly(
        corners(0, 0, 1, high).map(([right, up]) => at(right, up)),
        { color: mix(wall, WHITE, 0.1), layer: LAYER.plaster, uv: corners(0, 0, 0.5, 0.5) },
      );
      pen.bar(at(0, 0), at(0, high), 0.06, wood);
      pen.bar(at(0, 0.22, 0.02), at(1, 0.22, 0.02), 0.05, wood);
      pen.poly(
        corners(0.22, 0.26, 0.78, 0.62).map(([right, up]) => at(right, up, 0.015)),
        {
          color: WHITE,
          layer: LAYER.picture,
          uv: pen.uvOf('koshi'),
          normal: axis === 0 ? [end, 0, 0] : [0, 0, end],
          mode: MODE.decal,
          glow: isLit ? 1 : 0.02,
          to: 'decal',
        },
      );
    }
  const wide = half + 0.28;
  roof(
    pen,
    { x0: cx - wide, x1: cx + wide, z0: cz - wide, z1: cz + wide, y: y + high },
    { tile, wall, kind: 'point', room: 1.9, scale: 0.95 },
  );
}

/** A small roof along the top of a wall, as on each floor of a pagoda. */
export function eave(pen: JapanPen, face: Face, left: Beside, right: Beside, tile: Color, wood: Color): void {
  const [out, steps] = [0.27, 4];
  const from = { out: -out, in: 0.05, own: 0, other: 0 }[left];
  const to = { out: 1 + out, in: 0.95, own: 1, other: 1 }[right];
  const [wallFrom, wallTo] = [left === 'in' ? WALL : 0, right === 'in' ? 1 - WALL : 1];
  const corner = (distance: number) => Math.max(0, 1 - distance * 2.4) ** 2;
  /** The free corners go up. */
  const lift = (at: number) => 0.11 * ((left === 'out' ? corner(at) : 0) + (right === 'out' ? corner(1 - at) : 0));
  const edge = (at: number, down = 0) => onFace(face, from + (to - from) * at, 0.8 + lift(at) - down, out);
  const top = (at: number) => onFace(face, wallFrom + (wallTo - wallFrom) * at, 1.01, WALL);
  const middle = (at: number): P3 => {
    const [a, b] = [edge(at), top(at)];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.02, (a[2] + b[2]) / 2];
  };
  const uv = (at: number, slope: number): Uv => [(from + (to - from) * at) * 0.9, -slope * 0.34];
  for (let step = 0; step < steps; step++) {
    const [a, b] = [step / steps, (step + 1) / steps];
    const look = { color: tile, layer: LAYER.tiles };
    pen.poly([edge(a), edge(b), middle(b), middle(a)], {
      ...look,
      uv: [uv(a, 0), uv(b, 0), uv(b, 0.5), uv(a, 0.5)],
      shade: [0.9, 0.9, 1, 1],
    });
    pen.poly([middle(a), middle(b), top(b), top(a)], {
      ...look,
      uv: [uv(a, 0.5), uv(b, 0.5), uv(b, 1), uv(a, 1)],
      shade: [1, 1, 0.92, 0.92],
    });
    pen.poly([edge(a, 0.055), edge(b, 0.055), edge(b), edge(a)], { color: mul(tile, 0.5) });
  }
  for (const [beside, at] of [
    [left, 0],
    [right, 1],
  ] as const) {
    if (beside === 'out') {
      pen.bar(lower(edge(at), -0.02), lower(top(at), -0.02), 0.06, mul(mix(tile, SLATE, 0.3), 0.72));
    } else if (beside === 'other') {
      const [low, high, wall] = [edge(at, 0.055), top(at), onFace(face, at, 0.8, WALL)];
      pen.poly(at ? [low, wall, high] : [wall, low, high], { color: wood });
    }
  }
}
