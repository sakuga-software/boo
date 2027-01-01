import { hex } from '../../skins';
import type { Plan } from '../../world/city';
import { noise } from '../../world/shape';
import { drawIsland, GROUND, heightAt, islandOf, type Island } from '../engine/island';
import { lampLine } from '../engine/props';
import { bridge, distance, water } from '../engine/water';
import type { Mesh } from '../engine/vertex';
import { LAYER, mul, Pen, WHITE, type P3 } from '../engine/pen';
import { atlas, DARK, GOLD, VERMILION, WOOD, type JapanPen, type Leaves, type Sprite } from './look';
import { tree } from './trees';

// The garden around the building: a pond with its fall and its bridge, a gate, trees, and lamps.

const POND = 62;
const GATE = 22;
const TREES: readonly (readonly [degrees: number, gap: number, height: number, kind: 'sakura' | 'pine'])[] = [
  [128, 1.95, 2.4, 'sakura'],
  [-38, 1.9, 2.4, 'sakura'],
  [222, 1.95, 2.5, 'sakura'],
  [88, 1.5, 1.5, 'pine'],
  [-84, 1.3, 2, 'pine'],
  [176, 1.2, 2.1, 'pine'],
  [14, 2, 1.2, 'sakura'],
];
const OBJECTS: readonly (readonly [name: Sprite, degrees: number, gap: number, height: number, sway: number])[] = [
  ['rocks', 76, 1.75, 0.55, 0],
  ['rocks', 148, 1.3, 0.7, 0],
  ['rocks', -60, 1.35, 0.62, 0],
  ['rocks', 250, 1.2, 0.66, 0],
  ['bamboo', 200, 0.75, 1.5, 0.05],
  ['bamboo', -112, 0.7, 1.55, 0.05],
  ['bamboo', -100, 1, 1.35, 0.05],
  ['iris', 50, 0.55, 0.5, 0.05],
  ['iris', 84, 0.75, 0.46, 0.05],
  ['iris', 56, 2, 0.42, 0.05],
  ['fox', 8, 0.75, 0.55, 0],
];
const STONE_LAMPS = [2, 33, 112, -20, 160, 238, -70];
/** The lines of small lamps, along the edge. */
const LINES = [
  [24, 48],
  [84, 112],
  [112, 142],
  [-30, -2],
  [-62, -30],
  [168, 196],
  [214, 246],
] as const;

export function gardenMesh(plan: Plan, leaves: Leaves): Mesh {
  const pen = new Pen(atlas.pictures);
  const island = islandOf(plan);
  const { seed, n, spot } = island;
  drawIsland(pen, island, { stone: [1.12, 1.08, 1.02], ground: mul(leaves.grass, 1.5), rock: [1.1, 1.06, 1.08] });
  const pond = spot(POND, 0.95);
  const gate = spot(GATE, 1.25);
  const stream = water(pen, island, pond, { color: WHITE, stone: [0.95, 0.94, 0.92] });
  bridge(pen, stream, { floor: hex('#B5523A'), rail: VERMILION });
  torii(pen, gate);
  path(pen, island, gate);

  TREES.forEach(([degrees, gap, height, kind], index) => {
    const place = spot(degrees + (noise(seed, index, 96) - 0.5) * 8, gap);
    const high = Math.min(height * (0.85 + n * 0.03), heightAt(island, place));
    tree(pen, place, high, kind, seed + index * 7, leaves);
  });
  for (const [name, degrees, gap, height, sway] of OBJECTS)
    pen.card(name, spot(degrees, gap), height, { sway, phase: degrees });
  for (const degrees of STONE_LAMPS) {
    const [x, y, z] = spot(degrees, 1.05);
    pen.card('toro', [x, y, z], 0.78);
    pen.halo([x, y + 0.52, z], 0.85, [1, 0.66, 0.28], 0.75, degrees);
  }
  for (let index = 0; index < 26; index++) {
    const place = spot(noise(seed, index, 97) * 360, 0.35 + noise(seed, index, 98) * 1.6);
    if (distance(place, pond) < 1.3 || distance(place, gate) < 0.9) continue;
    const size = noise(index, 99);
    if (index % 3 === 0) {
      const color = index % 2 ? leaves.puffs[0] : mul(leaves.grass, [0.62, 0.85, 0.5]);
      pen.card('bush', place, 0.34 + size * 0.14, { tint: mul(color, 0.95), sway: 0.01 });
    } else pen.card('fern', place, 0.28 + size * 0.1, { sway: 0.05, phase: index, tint: leaves.grass });
  }
  for (const line of LINES)
    lampLine(pen, island, line, { post: WOOD, rope: DARK, tint: [1, 0.86, 0.66], light: [1, 0.62, 0.28] });
  return pen.mesh;
}

/** The gate on the way to the door. */
function torii(pen: JapanPen, [x, y, z]: P3): void {
  const at = (side: number, up: number): P3 => [x, y + up, z + side];
  for (const side of [-0.48, 0.48]) {
    pen.bar(at(side * 1.04, 0), at(side, 1.35), 0.12, VERMILION);
    const [, , foot] = at(side * 1.04, 0);
    pen.box([x - 0.1, y, foot - 0.1], [x + 0.1, y + 0.13, foot + 0.1], DARK, LAYER.plain, 'b');
  }
  pen.bar(at(-0.66, 1), at(0.66, 1), 0.085, VERMILION);
  const lintel = [-0.86, -0.5, 0, 0.5, 0.86];
  const curve = (side: number) => 1.36 + 0.09 * (side / 0.86) ** 2;
  lintel.slice(1).forEach((to, index) => {
    const from = lintel[index]!;
    pen.bar(at(from, curve(from)), at(to, curve(to)), 0.13, VERMILION);
    pen.bar(at(from * 1.03, curve(from) + 0.1), at(to * 1.03, curve(to) + 0.1), 0.09, DARK);
  });
  pen.bar(at(0, 1.02), at(0, 1.32), 0.1, GOLD);
}

/** The stones from the walls to the edge, through the gate. */
function path(pen: JapanPen, { n, radius }: Island, [, , z]: P3): void {
  const count = 6;
  const length = radius(0.35) * 0.98 - n / 2 - 0.6;
  for (let index = 0; index < count; index++) {
    const part = index / (count - 1);
    const [x, across] = [n + 0.55 + part * length, z + Math.sin(part * 5) * 0.08];
    const half = 0.19 + noise(index, 95) * 0.05;
    const low: P3 = [x - half * 0.7, GROUND, across - half];
    pen.box(low, [x + half * 0.7, GROUND + 0.045, across + half], [1.2, 1.17, 1.1], LAYER.stone, 'b', 0.7);
  }
}
