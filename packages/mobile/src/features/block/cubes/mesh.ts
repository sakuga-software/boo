import type { Plan } from '../world/city';
import { STRIDE } from './gl';
import { keyOf, noise, type Cell } from '../world/shape';
import type { Color } from '../skins';
import { markFace, type Face } from '../world/mark';
import type { Body, Glyph, Kind } from '../world/world';

// The shapes of the plain cubes: the walls of each piece, and its mark. A piece has its own shape, so it can fall without
// the others. The depth of the chip hides what is behind, so nothing needs an order.

type Point3 = [x: number, y: number, z: number];
type Uv = readonly [u: number, v: number];

const LIGHT = [0.74, 1.1, 0.9] as const;
const WHITE: Color = [1, 1, 1];

interface Corner {
  at: readonly [x: number, y: number, z: number];
  /** The place on the face, for the line around the piece. */
  face?: Uv;
  push?: number;
  light?: number;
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

/** Writes the triangles of a flat shape in a list of numbers. */
function polygon(out: number[], corners: readonly Corner[], color: Color, edges = 0): void {
  for (let index = 1; index + 1 < corners.length; index++)
    for (const { at, face = [0.5, 0.5], push = 0, light = 1 } of [corners[0]!, corners[index]!, corners[index + 1]!])
      out.push(...at, ...face, edges, push, color[0] * light, color[1] * light, color[2] * light);
}

/** The cells in use at the end of all the falls, to know what each face sees. */
export type Used = (x: number, y: number, z: number) => boolean;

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

/** The shape of a piece. */
export function meshOf(body: Body, tint: Color, { used, plan }: { used: Used; plan: Plan }): number[] {
  const out: number[] = [];
  const own = new Set(body.cells.map((cell) => keyOf(...cell)));
  const isOwn = (x: number, y: number, z: number) => own.has(keyOf(x, y, z));
  const exits = new Set(body.exits.map((cell) => keyOf(...cell)));
  const shade = 1 + (noise(body.seed, 3) - 0.5) * 0.14 + { fast: 0.08, slow: -0.18, none: 0 }[body.pace ?? 'none'];
  const color = tint.map((part) => Math.min(1, part * shade)) as unknown as Color;
  // The shadows are light: the cubes stay simple.
  const soften = (light: number) => 1 - (1 - light) * 0.45;
  const isPushed = ([x, y, z]: Cell) => {
    const { axis, end } = body.side;
    return exits.has(keyOf(x + (axis === 0 ? end : 0), y, z + (axis === 2 ? end : 0)));
  };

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
        const corner = (r: number, u: number): Corner => {
          const at = onFace(face, r, u);
          const light = soften(openness(used, cell, [dx, 0, dz], r ? right : left, [0, u ? 1 : -1, 0])) * LIGHT[axis];
          // The walls beside an end that sticks out go with it.
          const isOuter =
            pushed &&
            axis !== body.side.axis &&
            at[body.side.axis] === cell[body.side.axis] + (body.side.end > 0 ? 1 : 0);
          return {
            at,
            face: [r, u],
            light,
            push: isFront || isOuter ? 1 : 0,
          };
        };
        polygon(out, [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], color, edges);
      }
    if (isOwn(x, y + 1, z)) continue;
    const isOpen = (a: number, c: number) => isOwn(x + a, y, z + c) && !isOwn(x + a, y + 1, z + c);
    const edges = (isOpen(-1, 0) ? 0 : 1) + (isOpen(1, 0) ? 0 : 2) + (isOpen(0, 1) ? 0 : 4) + (isOpen(0, -1) ? 0 : 8);
    const corner = (r: number, u: number): Corner => {
      const at: Point3 = [x + r, y + 1, z + 1 - u];
      const isOuter = pushed && at[body.side.axis] === cell[body.side.axis] + (body.side.end > 0 ? 1 : 0);
      return {
        at,
        face: [r, u],
        light: soften(openness(used, cell, [0, 1, 0], [r ? 1 : -1, 0, 0], [0, 0, u ? -1 : 1])) * LIGHT[1],
        push: isOuter ? 1 : 0,
      };
    };
    polygon(out, [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], color, edges);
  }

  const marked = body.glyph ? markFace(body, plan) : undefined;
  if (marked && body.glyph) drawGlyph(out, marked, body.glyph, body.kind);
  return out;
}

function drawGlyph(out: number[], face: Face, glyph: Glyph, kind: Kind): void {
  const [wide, far] = [0.055, 0.03];
  const color: Color = kind === 'needs' ? WHITE : [0.08, 0.06, 0.1];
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
          return onFace(face, 0.5 + a + ux * c - uy * s, 0.5 + b + uy * c + ux * s, far);
        });
      polygon(
        out,
        [...arc(to, 1), ...arc(from, -1)].map((at) => ({ at, push: 1 })),
        color,
      );
    });
}

export const countOf = (mesh: readonly number[]) => mesh.length / STRIDE;
