import type { Color } from '../../skins';
import type { Cell } from '../../world/shape';
import type { BaseLook, Beside, WallJob } from './house';
import { corners, LAYER, mul, type P3, type Uv } from './pen';
import { normalOf, onFace, openness, rightOf, slab, WALL } from './walls';

// The parts of a wall that more than one world has: a sheet of a material, a frame, and a small roof over it.

type Job = Pick<WallJob<string, BaseLook>, 'pen' | 'face' | 'left' | 'right' | 'around' | 'isOwn'>;

/** The part of a wall that shows: another wall can cover its end. */
const acrossOf = ({ left, right }: Pick<Job, 'left' | 'right'>) =>
  [left === 'in' ? WALL : 0, right === 'in' ? 1 - WALL : 1] as const;

/** A flat part of a wall, from one height to another. It is darker near the walls that hide the sky from it. */
export function sheet(
  job: Job,
  [low, high]: readonly [number, number],
  color: Color,
  layer: number,
  size: number,
): void {
  const { pen, face, around } = job;
  const [x, y, z] = face.cell;
  const [from, to] = acrossOf(job);
  const way = rightOf(face);
  const rise = Math.min(1.06, 0.9 + y * 0.02);
  const light = (isRight: boolean, isUp: boolean) => {
    const beside: Cell = isRight ? way : [-way[0], 0, -way[2]];
    return openness(around.used, face.cell, normalOf(face), beside, [0, isUp ? 1 : -1, 0]) * rise;
  };
  const points = corners(from, low, to, high);
  pen.poly(
    points.map(([r, u]) => onFace(face, r, u, WALL)),
    {
      color,
      layer,
      uv: points.map(([r, u]) => [(r + x + z) * size, -(u + y) * size] as const),
      shade: [light(false, low > 0), light(true, low > 0), light(true, true), light(false, true)],
    },
  );
}

export function beam(
  job: Job,
  [low, high]: readonly [number, number],
  { out, color, sides = 'tb', layer = LAYER.timber }: { out: number; color: Color; sides?: string; layer?: number },
): void {
  slab(job.pen, job.face, { across: acrossOf(job), up: [low, high], out: [WALL, out], color, sides, layer });
}

/** The posts at the two ends of a wall. Between two cells of one piece, they are thin, or there is none. */
export function posts(
  { pen, face, left, right }: Job,
  {
    wide,
    own,
    out,
    color,
    layer = LAYER.timber,
  }: { wide: number; own: number; out: number; color: Color; layer?: number },
): void {
  for (const [beside, isRight] of [
    [left, false],
    [right, true],
  ] as const) {
    const size = beside === 'own' ? own : wide;
    if (beside === 'in' || size === 0) continue;
    slab(pen, face, {
      across: isRight ? [1 - size, 1] : [0, size],
      up: [0, 1],
      out: [WALL, beside === 'own' ? out - 0.02 : out],
      color,
      layer,
      sides: 'lr',
    });
  }
}

/** A small roof along the top of a wall. Two of them meet at a corner. */
export function skirt(
  { pen, face, left, right }: Job,
  { out, drop, color, trim }: { out: number; drop: number; color: Color; trim: Color },
): void {
  const from = { out: -out, in: 0.05, own: 0, other: 0 }[left];
  const to = { out: 1 + out, in: 0.95, own: 1, other: 1 }[right];
  const [wallFrom, wallTo] = acrossOf({ left, right });
  const edge = (at: number, down = 0): P3 => onFace(face, at, 1 - drop - down, out);
  const head = (at: number): P3 => onFace(face, at, 1.01, WALL);
  const uv = (at: number, slope: number): Uv => [at * 0.9, -slope * 0.34];
  pen.poly([edge(from), edge(to), head(wallTo), head(wallFrom)], {
    color,
    layer: LAYER.tiles,
    uv: [uv(from, 0), uv(to, 0), uv(wallTo, 1), uv(wallFrom, 1)],
    shade: [0.9, 0.9, 1, 1],
  });
  pen.poly([edge(from, 0.05), edge(to, 0.05), edge(to), edge(from)], { color: trim });
  for (const [beside, at] of [
    [left, 0],
    [right, 1],
  ] as const satisfies readonly (readonly [Beside, number])[]) {
    if (beside !== 'other') continue;
    const [low, high, wall] = [edge(at, 0.05), head(at), onFace(face, at, 1 - drop, WALL)];
    pen.poly(at ? [low, wall, high] : [wall, low, high], { color: mul(trim, 1.1) });
  }
}
