import type { Plan } from '../../world/city';
import { noise } from '../../world/shape';
import type { Color } from '../../skins';
import type { Vector } from './painter';
import { corners, LAYER, mul, type P3, type Pen } from './pen';

// The island under the building: a stone base, a ground, and a rock that goes into the clouds.

/** The level of the ground. The building stands on a base, so what grows on the ground hides less of it. */
export const GROUND = -1;

/** The count of sides of the ground. */
export const SIDES = 56;
/** No object is nearer to the edge than this part of the radius. */
const INSIDE = 0.84;

export interface Island {
  n: number;
  seed: number;
  /** The middle of the building, on `x` and on `z`. */
  middle: number;
  /** The distance from the middle to the edge. */
  radius(angle: number): number;
  /** A point at an angle and a distance from the middle. */
  at(angle: number, distance: number, y?: number): P3;
  /** A place on the ground, at a distance from the walls. It is always on the island. */
  spot(degrees: number, gap: number): P3;
  /** How far a place is from the walls. */
  gapOf(place: Vector): number;
}

/** How much farther than a side a square goes in this direction. */
const squareOf = (angle: number) => 1 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
export const radians = (degrees: number) => (degrees * Math.PI) / 180;

export function islandOf({ n, seed }: Plan): Island {
  const middle = n / 2;
  const turn = seed * 0.37;
  const radius = (angle: number) =>
    (n * 0.59 + 2.35) * (0.8 + 0.2 * squareOf(angle)) +
    0.34 * Math.sin(angle * 2 + turn) +
    0.22 * Math.sin(angle * 3 + turn * 1.7) +
    0.13 * Math.sin(angle * 5 + turn * 0.6);
  const at = (angle: number, distance: number, y = GROUND): P3 => [
    middle + Math.cos(angle) * distance,
    y,
    middle + Math.sin(angle) * distance,
  ];
  return {
    n,
    seed,
    middle,
    radius,
    at,
    spot(degrees, gap) {
      const angle = radians(degrees);
      return at(angle, Math.min(middle * squareOf(angle) + 0.6 + gap, radius(angle) * INSIDE));
    },
    gapOf: ([x, , z]) => Math.max(Math.abs(x - middle), Math.abs(z - middle)) - middle,
  };
}

/** From the usual point of view, an object of this height hides only the base of the building. */
export const heightAt = (island: Island, place: Vector): number => (1 + island.gapOf(place) * 0.52) / 1.12;

export interface IslandLook {
  stone: Color;
  ground: Color;
  rock: Color;
}

export function drawIsland(pen: Pen, island: Island, look: IslandLook): void {
  base(pen, island.n, look.stone);
  const angleOf = (index: number) => (index * 2 * Math.PI) / SIDES;
  for (let index = 0; index < SIDES; index++) {
    const [a, b] = [angleOf(index), angleOf(index + 1)];
    ground(pen, island, a, b, look.ground);
    rock(pen, island, index, angleOf, look);
  }
}

/** The stone walls under the building, wider at their foot. */
function base(pen: Pen, n: number, color: Color): void {
  const layers = [
    [0.14, 0],
    [0.24, -0.34],
    [0.38, -0.68],
    [0.58, GROUND - 0.02],
  ] as const;
  const size = 0.6;
  layers.slice(1).forEach(([low, bottom], index) => {
    const [high, top] = layers[index]!;
    const around = (out: number, y: number): P3[] => [
      [-out, y, n + out],
      [n + out, y, n + out],
      [n + out, y, -out],
      [-out, y, -out],
    ];
    const [foot, head] = [around(low, bottom), around(high, top)];
    foot.forEach((from, side) => {
      const next = (side + 1) % 4;
      pen.poly([from, foot[next]!, head[next]!, head[side]!], {
        color: mul(color, 1 - index * 0.13),
        layer: LAYER.stone,
        uv: corners(0, -bottom * size, n * size, -top * size),
      });
    });
  });
  pen.box([-0.19, -0.09, -0.19], [n + 0.19, 0, n + 0.19], mul(color, 1.03), LAYER.stone, 'b', size);
}

function ground(pen: Pen, { at, radius }: Island, a: number, b: number, color: Color): void {
  // The building hides the light from the ground beside it.
  const rings = [
    [0, 0.6],
    [0.55, 0.78],
    [0.8, 1],
    [1, 1.06],
  ] as const;
  rings.slice(1).forEach(([far, farLight], index) => {
    const [near, nearLight] = rings[index]!;
    const points = [at(b, radius(b) * near), at(b, radius(b) * far), at(a, radius(a) * far), at(a, radius(a) * near)];
    pen.poly(points, {
      color,
      layer: LAYER.ground,
      normal: [0, 1, 0],
      uv: points.map(([x, , z]) => [x * 0.22, z * 0.22] as const),
      shade: [nearLight, farLight, farLight, nearLight],
    });
  });
}

const ROCK = [
  [1, 0],
  [1.02, -0.22],
  [0.9, -1.1],
  [0.72, -2.3],
  [0.46, -3.9],
  [0.2, -5.6],
] as const;

function rock(pen: Pen, island: Island, index: number, angleOf: (index: number) => number, look: IslandLook): void {
  /** The rock is not regular, except for its top. */
  const jag = (side: number, layer: number) =>
    layer < 2
      ? 0
      : (noise(island.seed, side % SIDES, layer, 91) - 0.5) * 0.9 + 0.35 * Math.sin(angleOf(side) * 7 + layer * 2);
  const point = (side: number, layer: number): P3 => {
    const [part, y] = ROCK[layer]!;
    const angle = angleOf(side % SIDES);
    const up = layer > 1 ? jag(side + 3, layer) * 0.5 : 0;
    return island.at(angle, island.radius(angle) * part + jag(side, layer) * 0.55, GROUND + y + up);
  };
  for (let layer = 0; layer + 1 < ROCK.length; layer++)
    pen.poly([point(index + 1, layer + 1), point(index, layer + 1), point(index, layer), point(index + 1, layer)], {
      color: layer === 0 ? mul(look.ground, 0.72) : look.rock,
      layer: layer === 0 ? LAYER.ground : LAYER.rock,
      uv: corners((index + 1) * 0.16, -ROCK[layer + 1]![1] * 0.3, index * 0.16, -ROCK[layer]![1] * 0.3),
      shade: [1, 1, 1.05, 1.05],
      isDouble: true,
    });
}
