import type { Plan } from '../../world/city';
import { noise } from '../../world/shape';
import { drawIsland, GROUND, heightAt, islandOf, radians, type Island } from '../engine/island';
import { LAYER, mul, Pen, WHITE, type P3 } from '../engine/pen';
import { leafyTree } from '../engine/plants';
import { lampLine, wheel } from '../engine/props';
import type { Mesh } from '../engine/vertex';
import { bridge, distance, water } from '../engine/water';
import { AMBER, atlas, CYAN, PINK, STEEL, type CyberPen, type Leaves, type Sprite } from './look';

// The street around the block: a canal of light, trees of light, food carts, machines, and neons on the edge.

const POND = 62;
const GATE = 20;
const TREES: readonly (readonly [degrees: number, gap: number, height: number, kind: 'holo' | 'palm'])[] = [
  [128, 1.95, 2.4, 'holo'],
  [-38, 1.9, 2.3, 'holo'],
  [222, 1.95, 2.5, 'holo'],
  [96, 1.7, 1.7, 'palm'],
  [-88, 1.5, 2.1, 'palm'],
  [176, 1.4, 2.1, 'palm'],
  [-4, 2, 1.5, 'holo'],
];
const OBJECTS: readonly (readonly [
  name: Sprite,
  degrees: number,
  gap: number,
  height: number,
  light?: 'cyan' | 'amber',
])[] = [
  ['cart', 84, 0.8, 0.98, 'amber'],
  ['cart', -24, 1, 0.98, 'amber'],
  ['vending', 36, 0.45, 0.78, 'cyan'],
  ['vending', 144, 0.7, 0.82, 'cyan'],
  ['vending', -62, 0.7, 0.8, 'cyan'],
  ['crates', 108, 1, 0.52],
  ['crates', 160, 1.9, 0.56],
  ['crates', -74, 1.9, 0.54],
  ['crates', 250, 1, 0.56],
  ['cat', 8, 0.7, 0.5],
  ['cat', 118, 1.5, 0.48],
  ['planter', 30, 1.9, 0.4],
  ['planter', -14, 1.8, 0.4],
  ['planter', 196, 0.9, 0.42],
  ['dish', 236, 0.9, 0.96],
  ['car', 268, 1.5, 0.6],
];
const LINES = [
  [24, 48],
  [112, 142],
  [-62, -30],
  [168, 196],
] as const;

export function gardenMesh(plan: Plan, leaves: Leaves): Mesh {
  const pen = new Pen(atlas.pictures);
  const island = islandOf(plan);
  const { seed, n, spot } = island;
  drawIsland(pen, island, { stone: [1.35, 1.35, 1.5], ground: [0.95, 0.96, 1.12], rock: [1.3, 1.3, 1.5] });
  edgeLight(pen, island);
  const pond = spot(POND, 0.95);
  const gate = spot(GATE, 1.25);
  const stream = water(pen, island, pond, { color: [0.5, 1.1, 1.5], glow: 0.75, stone: [1.7, 1.8, 2] });
  bridge(pen, stream, { floor: [1.5, 1.6, 1.8], rail: STEEL });
  arch(pen, gate);

  TREES.forEach(([degrees, gap, height, kind], index) => {
    const place = spot(degrees + (noise(seed, index, 96) - 0.5) * 8, gap);
    const high = Math.min(height * (0.85 + n * 0.03), heightAt(island, place));
    if (kind === 'palm') return palm(pen, place, high, index, leaves);
    leafyTree(pen, place, high, seed + index * 7, {
      trunk: 'trunk',
      trunkHeight: 0.8,
      leaves: ['puffA', 'puffB', 'puffC'],
      colors: leaves.holo,
      count: 13,
      wide: 0.45,
      high: 0.72,
      size: 0.4,
      glow: 0.55,
    });
    pen.halo([place[0], place[1] + high * 0.75, place[2]], high * 0.8, leaves.holo[0], 0.42, index);
  });
  for (const [name, degrees, gap, height, light] of OBJECTS) {
    const [x, y, z] = spot(degrees, gap);
    pen.card(name, [x, y, z], height, { phase: degrees, glow: light ? 0.5 : 0 });
    if (light) pen.halo([x, y + height * 0.6, z], height * 1.1, light === 'cyan' ? CYAN : AMBER, 0.5, degrees);
    if (name === 'cart')
      for (let index = 0; index < 3; index++) pen.steam([x, y + height * 0.55, z], 0.3, 0.5, index / 3 + degrees, 0.17);
  }
  for (let index = 0; index < 12; index++) {
    const place = spot(noise(seed, index, 97) * 360, 0.35 + noise(seed, index, 98) * 1.6);
    if (distance(place, pond) < 1.3 || distance(place, gate) < 0.9) continue;
    pen.card('bush', place, 0.34 + noise(index, 99) * 0.14, { tint: leaves.bush, sway: 0.01 });
  }
  for (const line of LINES)
    lampLine(pen, island, line, { post: STEEL, rope: STEEL, tint: [1, 0.95, 0.86], light: AMBER, size: 0.3 });
  // The steam that comes out of the street.
  for (const [degrees, gap] of [
    [14, 1.7],
    [134, 0.9],
    [206, 1.7],
    [-48, 1.1],
  ] as const)
    for (let index = 0; index < 4; index++)
      pen.steam(spot(degrees, gap), 0.5, 0.42, index / 4 + degrees, 0.12, [0.9, 0.9, 1]);
  return pen.mesh;
}

/** A line of light around the whole street. */
function edgeLight(pen: CyberPen, { at, radius }: Island): void {
  const count = 56;
  const point = (index: number, far: number, up: number): P3 => {
    const angle = (index * 2 * Math.PI) / count;
    return at(angle, radius(angle) + far, GROUND + up);
  };
  const pond = radians(POND);
  for (let index = 0; index < count; index++) {
    const angle = ((index + 0.5) * 2 * Math.PI) / count;
    if (Math.abs(angle - pond) < 0.12) continue;
    const color = index % 14 < 7 ? CYAN : PINK;
    pen.poly(
      [
        point(index + 1, 0.05, -0.2),
        point(index, 0.05, -0.2),
        point(index, 0.05, -0.08),
        point(index + 1, 0.05, -0.08),
      ],
      {
        color,
        glow: 1.3,
        isDouble: true,
      },
    );
  }
}

function palm(pen: CyberPen, [x, y, z]: P3, height: number, index: number, { bush }: Leaves): void {
  pen.card('palmTrunk', [x, y, z], height * 0.8, { sway: 0.01, phase: index });
  for (let leaf = 0; leaf < 3; leaf++)
    pen.card('palm', [x, y + height * (0.8 + leaf * 0.05), z], height * 0.5, {
      from: 'middle',
      sway: 0.03,
      phase: index + leaf,
      nearer: 0.05 * leaf,
      upright: 0.3,
      isFlipped: leaf === 1,
      tint: mul(bush, 0.9 + leaf * 0.16),
    });
}

/** A gate of steel and neon, with a fan over the way. */
function arch(pen: CyberPen, [x, y, z]: P3): void {
  const at = (side: number, up: number): P3 => [x, y + up, z + side];
  for (const side of [-0.54, 0.54]) {
    pen.box([x - 0.1, y, z + side - 0.1], [x + 0.1, y + 1.2, z + side + 0.1], [1.5, 1.6, 1.8], LAYER.timber, 'b', 1.4);
    for (const face of [-0.106, 0.106])
      pen.poly(
        [
          [x + face, y + 0.1, z + side - 0.025],
          [x + face, y + 0.1, z + side + 0.025],
          [x + face, y + 1.12, z + side + 0.025],
          [x + face, y + 1.12, z + side - 0.025],
        ],
        { color: CYAN, glow: 1.3, isDouble: true },
      );
  }
  pen.box([x - 0.12, y + 1.14, z - 0.72], [x + 0.12, y + 1.42, z + 0.72], [1.4, 1.5, 1.7], LAYER.timber, '', 1.4);
  for (const face of [-0.126, 0.126])
    for (const [low, high] of [
      [1.17, 1.195],
      [1.365, 1.39],
    ] as const)
      pen.poly(
        [
          [x + face, y + low, z - 0.68],
          [x + face, y + low, z + 0.68],
          [x + face, y + high, z + 0.68],
          [x + face, y + high, z - 0.68],
        ],
        { color: PINK, glow: 1.3, isDouble: true },
      );
  for (const side of [-0.34, 0, 0.34])
    wheel(pen, [x + 0.135, y + 1.28, z + side], {
      normal: [1, 0, 0],
      count: 4,
      length: 0.08,
      wide: 0.045,
      speed: 0.8,
      color: WHITE,
      phase: side,
      layer: LAYER.plain,
    });
  pen.halo(at(0, 1.25), 1.1, PINK, 0.5, 1);
}
