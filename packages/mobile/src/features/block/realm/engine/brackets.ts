import type { Color } from '../../skins';
import type { Face } from '../../world/mark';
import type { Cell } from '../../world/shape';
import { corners, LAYER, mul, type Pen } from './pen';
import type { Surroundings } from './realm';
import { onFace, slab, WALL } from './walls';

// What holds a floor that hangs. The wall beside it carries it, so nothing stands on the roofs under it.

/** How far under the floor a bracket goes, in cells. */
const DEEP = 0.56;

const SIDES = [
  { dx: 1, dz: 0, axis: 0, end: -1 },
  { dx: -1, dz: 0, axis: 0, end: 1 },
  { dx: 0, dz: 1, axis: 2, end: -1 },
  { dx: 0, dz: -1, axis: 2, end: 1 },
] as const;

/** Holds the cells that have nothing under them. `bracket`: draws one on a wall, under the floor at its top. */
export function holdFloors(
  pen: Pen,
  cells: readonly Cell[],
  { used, hides }: Surroundings,
  color: Color,
  bracket: (face: Face) => void,
): void {
  for (const [x, y, z] of cells) {
    if (y === 0 || used(x, y - 1, z)) continue;
    pen.box([x - 0.02, y - 0.1, z - 0.02], [x + 1.02, y, z + 1.02], mul(color, 0.8), LAYER.timber, 'tb');
    const walls = SIDES.filter(({ dx, dz }) => used(x + dx, y - 1, z + dz));
    const isLow = y === 1 || used(x, y - 2, z);
    const box = { x0: x, z0: z, x1: x + 1, z1: z + 1 };
    if (walls.length > 0) {
      if (hides({ ...box, y: y - DEEP }, DEEP)) continue;
      for (const { dx, dz, axis, end } of walls) bracket({ cell: [x + dx, y - 1, z + dz], axis, end });
      // With no wall beside it, a floor just over a roof stands on four pillars, as a porch.
    } else if (isLow && !hides({ ...box, y: y - 1 }, 1))
      for (const [a, b] of corners(x + 0.1, z + 0.1, x + 0.9, z + 0.9))
        pen.box([a - 0.05, y - 1, b - 0.05], [a + 0.05, y - 0.1, b + 0.05], color, LAYER.timber, 'tb');
  }
}

/** The places of the two brackets on a wall: a window between them stays free. */
const PAIR = [0.12, 0.88] as const;

/** Blocks that get longer from the bottom to the top, as the ends of beams or as stones. */
export function steppedBracket(
  pen: Pen,
  face: Face,
  { color, wide, steps, layer = LAYER.timber }: { color: Color; wide: number; steps: number; layer?: number },
): void {
  const high = (DEEP - 0.16) / steps;
  for (const right of PAIR)
    for (let step = 0; step < steps; step++) {
      const top = 0.9 - step * high;
      slab(pen, face, {
        across: [right - wide / 2, right + wide / 2],
        up: [top - high + 0.02, top],
        out: [WALL, 0.74 * (1 - step / steps) ** 1.3],
        color: mul(color, 1 - step * 0.08),
        layer,
        sides: 'blr',
      });
    }
}

/** A curved arm from the wall to the floor. `scroll`: it ends with a ring, as worked iron. */
export function curvedBracket(
  pen: Pen,
  face: Face,
  { color, thick, scroll = false }: { color: Color; thick: number; scroll?: boolean },
): void {
  const [far, low] = [0.7, 0.9 - DEEP + 0.06];
  const count = 5;
  for (const right of PAIR) {
    const arm = (step: number) => {
      const angle = (step / count) * (Math.PI / 2);
      return onFace(face, right, 0.88 - (0.88 - low) * Math.cos(angle), WALL + far * Math.sin(angle) ** 2 + 0.02);
    };
    for (let step = 0; step < count; step++) pen.bar(arm(step), arm(step + 1), thick, color, LAYER.timber);
    pen.bar(onFace(face, right, low - 0.04, WALL + 0.02), onFace(face, right, 0.9, WALL + 0.02), thick, color);
    if (!scroll) continue;
    const ring = (step: number) => {
      const angle = (step / 6) * 2 * Math.PI;
      return onFace(face, right, 0.74 + Math.sin(angle) * 0.08, 0.13 + Math.cos(angle) * 0.08);
    };
    for (let step = 0; step < 6; step++) pen.bar(ring(step), ring(step + 1), thick * 0.55, color);
  }
}

/** A flat plate with a slope under it. It returns the two ends of the slope, for each plate. */
export function gusset(pen: Pen, face: Face, { color, thick }: { color: Color; thick: number }) {
  const [far, low] = [0.66, 0.9 - DEEP + 0.1];
  return PAIR.map((right) => {
    const at = (side: number, up: number, out: number) => onFace(face, right + (side * thick) / 2, up, out);
    for (const side of [-1, 1])
      pen.poly([at(side, low, WALL), at(side, 0.9, far), at(side, 0.9, WALL)], { color, isDouble: true });
    pen.poly([at(-1, low, WALL), at(1, low, WALL), at(1, 0.9, far), at(-1, 0.9, far)], {
      color: mul(color, 1.25),
      isDouble: true,
    });
    return [onFace(face, right, low, WALL + 0.03), onFace(face, right, 0.9, far + 0.03)] as const;
  });
}
