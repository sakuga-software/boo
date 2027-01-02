import { PITCH, YAW } from '@/features/block/world/city';
import { cubesOf, familyOf, keyOf, noise, SIDES, TASTES, type Cell } from '@/features/block/world/shape';

// The piece of a pull request, alone: the size, the type and the color that it has in the block. In the block, the
// shape also follows the neighbors, so the two shapes are of the same family, but not always equal.

export interface PieceOf {
  title: string;
  number: number;
  /** The lines that change. */
  lines?: number | undefined;
}

/** The block has no size for a merge that an older relay gives: 4 cubes, as in `merged.ts`. */
const UNKNOWN_LINES = 150;
/** The free space where the piece grows. */
const SPACE: Cell = [3, 4, 3];

/**
 * The cubes of a piece that grows with no neighbor, as its type likes to grow (`TASTES`). The same pull request always
 * gives the same ones.
 */
export function cellsOf({ title, number, lines }: PieceOf): readonly Cell[] {
  const count = cubesOf(lines ?? UNKNOWN_LINES);
  const taste = TASTES[familyOf(title)];
  const cells: Cell[] = [[1, 0, 1]];
  const used = new Set([keyOf(...cells[0]!)]);
  const isUsed = ([x, y, z]: Cell, [dx, dy, dz]: Cell) => used.has(keyOf(x + dx, y + dy, z + dz));
  while (cells.length < count) {
    const last = cells.at(-1)!;
    const before = cells.at(-2);
    let best: { score: number; cell: Cell } | undefined;
    for (const from of cells)
      for (const side of SIDES) {
        const cell: Cell = [from[0] + side[0], from[1] + side[1], from[2] + side[2]];
        if (cell.some((at, axis) => at < 0 || at >= SPACE[axis]!) || isUsed(cell, [0, 0, 0])) continue;
        const touches = SIDES.filter((other) => isUsed(cell, other)).length;
        const isStraight = from === last && before?.every((at, axis) => last[axis]! - at === side[axis]);
        const score =
          (touches - 1) * taste.touch +
          (from === last ? taste.tip : 0) +
          (isStraight ? taste.straight : 0) +
          (side[1] === 0 ? 0 : taste.up) -
          cell[1] * 0.8 +
          noise(number, cells.length, keyOf(...cell)) * 2.4;
        if (!best || score > best.score) best = { score, cell };
      }
    cells.push(best!.cell);
    used.add(keyOf(...best!.cell));
  }
  return cells;
}

/** A side of a cube that the camera can see. */
export const SHADES = ['top', 'left', 'right'] as const;
export type Shade = (typeof SHADES)[number];

export interface Drawing {
  /** From the back to the front. A path has many sides of cubes, so a row of a list draws few shapes. */
  paths: { shade: Shade; d: string }[];
  /** In sides of a cube. */
  width: number;
  height: number;
}

type Point = readonly [x: number, y: number];

const project = ([x, y, z]: Cell): Point => [
  x * Math.cos(YAW) - z * Math.sin(YAW),
  (x * Math.sin(YAW) + z * Math.cos(YAW)) * Math.sin(PITCH) - y * Math.cos(PITCH),
];

const FACES: Record<Shade, { next: Cell; corners: readonly Cell[] }> = {
  top: {
    next: [0, 1, 0],
    corners: [
      [0, 1, 0],
      [1, 1, 0],
      [1, 1, 1],
      [0, 1, 1],
    ],
  },
  left: {
    next: [0, 0, 1],
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
  },
  right: {
    next: [1, 0, 0],
    corners: [
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
      [1, 0, 1],
    ],
  },
};

/** How near the camera a cube is. */
const nearness = ([x, y, z]: Cell) => (x * Math.sin(YAW) + z * Math.cos(YAW)) * Math.cos(PITCH) + y * Math.sin(PITCH);

interface Side {
  shade: Shade;
  points: Point[];
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const TOUCH = 0.01;
const overlap = (a: Side, b: Side) =>
  a.left < b.right - TOUCH && b.left < a.right - TOUCH && a.top < b.bottom - TOUCH && b.top < a.bottom - TOUCH;

function sidesOf(cells: readonly Cell[]): Side[] {
  const used = new Set(cells.map((cell) => keyOf(...cell)));
  return [...cells]
    .sort((a, b) => nearness(a) - nearness(b))
    .flatMap(([x, y, z]) =>
      SHADES.flatMap((shade) => {
        const { next, corners } = FACES[shade];
        if (used.has(keyOf(x + next[0], y + next[1], z + next[2]))) return [];
        const points = corners.map(([a, b, c]) => project([x + a, y + b, z + c]));
        const [xs, ys] = [points.map((point) => point[0]), points.map((point) => point[1])];
        return [
          {
            shade,
            points,
            left: Math.min(...xs),
            right: Math.max(...xs),
            top: Math.min(...ys),
            bottom: Math.max(...ys),
          },
        ];
      }),
    );
}

/** The drawing of a piece, from the first point of view of the block. */
export function drawingOf(cells: readonly Cell[]): Drawing {
  const sides = sidesOf(cells);
  const left = Math.min(...sides.map((side) => side.left));
  const top = Math.min(...sides.map((side) => side.top));
  const layers: { shade: Shade; sides: Side[] }[] = [];
  for (const side of sides) {
    // A side can go in an older path only if nothing that it covers comes after this path.
    const from = layers.findLastIndex((layer) => layer.sides.some((other) => overlap(side, other)));
    const layer = layers.find(({ shade }, index) => index >= from && shade === side.shade);
    if (layer) layer.sides.push(side);
    else layers.push({ shade: side.shade, sides: [side] });
  }
  const at = ([x, y]: Point) => `${(x - left).toFixed(3)} ${(y - top).toFixed(3)}`;
  return {
    paths: layers.map(({ shade, sides: own }) => ({
      shade,
      d: own.map(({ points }) => `M${points.map(at).join('L')}Z`).join(''),
    })),
    width: Math.max(...sides.map((side) => side.right)) - left,
    height: Math.max(...sides.map((side) => side.bottom)) - top,
  };
}
