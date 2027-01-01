import type { Plan } from '../../world/city';
import { noise } from '../../world/shape';
import { drawIsland, heightAt, islandOf, radians, type Island } from '../engine/island';
import { MODE } from '../engine/mode';
import { LAYER, mul, Pen, type P3 } from '../engine/pen';
import { leafyTree } from '../engine/plants';
import { lampLine, rail } from '../engine/props';
import type { Mesh } from '../engine/vertex';
import { bridge, distance, water } from '../engine/water';
import { atlas, CANDLE, IRON, WOOD, type HauntedPen, type Leaves, type Sprite } from './look';

// The garden of the manor: a green pond, graves, dead trees, a broken fence, and a fog that never leaves.

const POND = 62;
const GATE = 20;
const TREES: readonly (readonly [degrees: number, gap: number, height: number, kind: 'dead' | 'leafy'])[] = [
  [132, 1.95, 2.6, 'dead'],
  [-38, 1.9, 2.5, 'leafy'],
  [222, 1.95, 2.7, 'dead'],
  [98, 1.7, 1.6, 'leafy'],
  [-88, 1.4, 2.3, 'dead'],
  [176, 1.4, 2.1, 'leafy'],
  [-6, 2, 1.4, 'dead'],
];
const OBJECTS: readonly (readonly [name: Sprite, degrees: number, gap: number, height: number, glow?: number])[] = [
  ['graves', 112, 0.9, 0.7],
  ['graves', 146, 1.1, 0.78],
  ['graves', -58, 1, 0.74],
  ['graves', 196, 1.1, 0.8],
  ['graves', 250, 1, 0.76],
  ['graves', -24, 1.7, 0.62],
  ['pumpkins', 34, 0.55, 0.52, 1],
  ['pumpkins', 6, 1, 0.46, 1],
  ['pumpkins', -72, 1.9, 0.5, 1],
  ['pumpkins', 160, 2, 0.5, 1],
  ['mushrooms', 86, 0.8, 0.62, 1],
  ['mushrooms', 236, 1.7, 0.66, 1],
  ['mushrooms', -104, 0.9, 0.6, 1],
  ['candles', 12, 0.5, 0.74, 1],
  ['candles', 30, 1.55, 0.7, 1],
  ['cat', -16, 0.7, 0.56],
  ['raven', 118, 1.7, 0.44],
  ['gargoyle', 268, 1.6, 0.9],
];
const LINES = [
  [112, 142],
  [-62, -30],
  [168, 196],
] as const;
/** The parts of the edge with a fence. */
const FENCES = [
  [-28, 8],
  [32, 48],
  [84, 110],
  [144, 166],
  [200, 244],
  [-98, -66],
] as const;

export function gardenMesh(plan: Plan, leaves: Leaves): Mesh {
  const pen = new Pen(atlas.pictures);
  const island = islandOf(plan);
  const { seed, n, spot } = island;
  drawIsland(pen, island, { stone: [1.9, 1.8, 2], ground: mul(leaves.grass, 1.7), rock: [1.7, 1.6, 1.85] });
  const pond = spot(POND, 0.95);
  const gate = spot(GATE, 1.25);
  const stream = water(pen, island, pond, { color: [0.62, 1.35, 0.6], glow: 0.55, stone: [1.7, 1.7, 1.8] });
  bridge(pen, stream, { floor: [1.3, 1.1, 1.1], rail: WOOD });
  ironGate(pen, gate);

  TREES.forEach(([degrees, gap, height, kind], index) => {
    const place = spot(degrees + (noise(seed, index, 96) - 0.5) * 8, gap);
    const high = Math.min(height * (0.85 + n * 0.03), heightAt(island, place));
    if (kind === 'dead' || leaves.isBare)
      return pen.card(index % 2 ? 'deadA' : 'deadB', place, high * 1.05, { sway: 0.012, phase: index });
    leafyTree(pen, place, high, seed + index * 7, {
      trunk: 'deadA',
      trunkHeight: 0.9,
      leaves: ['puffA', 'puffB'],
      colors: leaves.colors,
      count: 11,
      wide: 0.44,
      high: 0.72,
      size: 0.4,
    });
  });
  for (const [name, degrees, gap, height, glow = 0] of OBJECTS) {
    const [x, y, z] = spot(degrees, gap);
    pen.card(name, [x, y, z], height, { phase: degrees, glow: glow * 0.4 });
    if (glow)
      pen.halo(
        [x, y + height * 0.5, z],
        height * 1.3,
        name === 'mushrooms' ? [0.3, 0.95, 0.85] : CANDLE,
        0.45,
        degrees,
      );
  }
  for (let index = 0; index < 26; index++) {
    const place = spot(noise(seed, index, 97) * 360, 0.35 + noise(seed, index, 98) * 1.6);
    if (distance(place, pond) < 1.3 || distance(place, gate) < 0.8) continue;
    const size = noise(index, 99);
    if (index % 3 === 0)
      pen.card('bramble', place, 0.36 + size * 0.16, { tint: mul(leaves.colors[0], 0.9), sway: 0.01 });
    else pen.card('grass', place, 0.3 + size * 0.12, { sway: 0.05, phase: index, tint: mul(leaves.grass, 0.8) });
  }
  for (const line of LINES)
    lampLine(pen, island, line, { post: IRON, rope: IRON, tint: [1, 0.86, 0.62], light: CANDLE, size: 0.3 });
  for (const [from, to] of FENCES) fence(pen, island, from, to);
  // The fog goes around the graves.
  for (let index = 0; index < 16; index++) {
    const [x, y, z] = spot(index * 23 + noise(index, 90) * 12, 0.6 + noise(index, 91) * 1.5);
    pen.steam([x, y + 0.05, z], 0.85, 0.34, index / 16 + noise(index, 89), 0.045, [0.72, 0.86, 0.8]);
  }
  for (const [degrees, gap] of [
    [150, 1.6],
    [-50, 1.5],
  ] as const) {
    const [x, y, z] = spot(degrees, gap);
    pen.card('booMask', [x, y + 0.5, z], 0.66, { mode: MODE.float, upright: 0.2, phase: degrees });
  }
  return pen.mesh;
}

function fence(pen: HauntedPen, { at, radius }: Island, from: number, to: number): void {
  const count = Math.round((to - from) / 7);
  const place = (index: number): P3 => {
    const angle = radians(from + ((to - from) * index) / count);
    return at(angle, radius(angle) * 0.965);
  };
  for (let index = 0; index < count; index++) {
    // A part is gone here and there.
    if (noise(from, index, 88) < 0.14) continue;
    rail(pen, place(index), place(index + 1), { color: IRON, height: 0.42, posts: 4, tip: IRON });
  }
}

/** Two pillars with a pumpkin lamp, and an iron arch between them. */
function ironGate(pen: HauntedPen, [x, y, z]: P3): void {
  const at = (side: number, up: number): P3 => [x, y + up, z + side];
  for (const side of [-0.56, 0.56]) {
    pen.box(
      [x - 0.13, y, z + side - 0.13],
      [x + 0.13, y + 1.02, z + side + 0.13],
      [1.9, 1.8, 2],
      LAYER.stone,
      'b',
      1.1,
    );
    pen.box([x - 0.17, y + 1.02, z + side - 0.17], [x + 0.17, y + 1.1, z + side + 0.17], [2, 1.9, 2], LAYER.stone);
    pen.card('pumpkins', at(side, 1.1), 0.34, { glow: 0.4, phase: side });
    pen.halo(at(side, 1.26), 0.7, CANDLE, 0.5, side);
  }
  const steps = 8;
  const arch = (index: number, size: number): P3 => {
    const angle = (index / steps) * Math.PI;
    return at(Math.cos(angle) * 0.44 * size, 0.94 + Math.sin(angle) * 0.44 * size);
  };
  for (let index = 0; index < steps; index++) {
    pen.bar(arch(index, 1), arch(index + 1, 1), 0.035, IRON);
    pen.bar(arch(index, 0.78), arch(index + 1, 0.78), 0.022, IRON);
    pen.bar(arch(index, 1), arch(index + 1, 0.78), 0.018, IRON);
  }
  pen.card('bat', at(0, 1.5), 0.24, { from: 'middle', nearer: 0.1 });
}
