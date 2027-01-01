import type { Plan } from '../../world/city';
import { noise } from '../../world/shape';
import { drawIsland, GROUND, heightAt, islandOf, type Island } from '../engine/island';
import { LAYER, mul, Pen, WHITE, type P3 } from '../engine/pen';
import { leafyTree } from '../engine/plants';
import { flag, lampLine, wheel } from '../engine/props';
import { cone, drum, plate } from '../engine/roofs';
import type { Mesh } from '../engine/vertex';
import { bridge, distance, water } from '../engine/water';
import { hex } from '../../skins';
import { atlas, CLAY, FIRE, GOLD, IRON, LIMESTONE, OAK, type Leaves, type MedievalPen, type Sprite } from './look';

// The meadow around the town: a mill that turns, a pond, sheep, a market, and oaks.

const POND = 62;
const GATE = 20;
const MILL = 118;
const TREES: readonly (readonly [degrees: number, gap: number, height: number, kind: 'oak' | 'apple' | 'poplar'])[] = [
  [-38, 1.9, 2.4, 'oak'],
  [222, 1.95, 2.6, 'oak'],
  [-88, 1.4, 2, 'apple'],
  [176, 1.4, 2.1, 'apple'],
  [150, 1.95, 2.2, 'poplar'],
  [157, 1.8, 2, 'poplar'],
  [-62, 1.9, 2, 'poplar'],
  [-2, 2, 1.3, 'apple'],
];
const OBJECTS: readonly (readonly [name: Sprite, degrees: number, gap: number, height: number, sway?: number])[] = [
  ['well', 88, 0.8, 0.9],
  ['stall', -20, 1.05, 0.98],
  ['sheep', 100, 1.9, 0.5],
  ['sheep', 78, 1.9, 0.44],
  ['sheep', 196, 1.1, 0.5],
  ['sheep', -72, 0.9, 0.48],
  ['hay', 136, 1, 0.66],
  ['hay', -106, 1, 0.62],
  ['barrels', 6, 0.6, 0.5],
  ['barrels', -34, 0.7, 0.5],
  ['hollyhock', 34, 0.5, 0.66, 0.03],
  ['hollyhock', 44, 0.45, 0.6, 0.03],
  ['hollyhock', 236, 0.7, 0.7, 0.03],
  ['rocks', 168, 1.9, 0.5],
  ['rocks', 250, 1.2, 0.56],
  ['rocks', 40, 1.8, 0.42],
];
const LINES = [
  [24, 48],
  [-62, -30],
  [196, 222],
] as const;

export function gardenMesh(plan: Plan, leaves: Leaves): Mesh {
  const pen = new Pen(atlas.pictures);
  const island = islandOf(plan);
  const { seed, n, spot } = island;
  drawIsland(pen, island, { stone: [1.04, 1, 0.95], ground: mul(leaves.grass, 1.02), rock: [1.02, 1, 0.97] });
  const pond = spot(POND, 0.95);
  const gate = spot(GATE, 1.25);
  const stream = water(pen, island, pond, { color: WHITE, stone: LIMESTONE });
  bridge(pen, stream, { floor: WHITE, rail: OAK });
  gateHouse(pen, gate);
  const mill = spot(MILL, 1.5);
  windmill(pen, island, mill);

  TREES.forEach(([degrees, gap, height, kind], index) => {
    const place = spot(degrees + (noise(seed, index, 96) - 0.5) * 6, gap);
    const high = Math.min(height * (0.85 + n * 0.03), heightAt(island, place));
    if (kind === 'poplar')
      return pen.card('poplar', place, high, { sway: 0.03, phase: index, tint: mul(leaves.oak[0], [0.8, 0.95, 0.8]) });
    leafyTree(pen, place, high, seed + index * 7, {
      trunk: kind === 'oak' ? 'oak' : 'appleTrunk',
      trunkHeight: kind === 'oak' ? 0.82 : 0.78,
      leaves: kind === 'oak' ? ['puffA', 'puffB', 'puffC'] : ['apples', 'puffC'],
      colors: kind === 'oak' ? leaves.oak : leaves.apple,
      count: 14,
      wide: kind === 'oak' ? 0.46 : 0.38,
      high: 0.72,
      size: 0.38,
    });
  });
  for (const [name, degrees, gap, height, sway = 0] of OBJECTS)
    pen.card(name, spot(degrees, gap), height, { sway, phase: degrees, isFlipped: Math.round(degrees) % 4 === 0 });
  for (let index = 0; index < 30; index++) {
    const place = spot(noise(seed, index, 97) * 360, 0.35 + noise(seed, index, 98) * 1.6);
    if (distance(place, pond) < 1.3 || distance(place, gate) < 0.9 || distance(place, mill) < 0.8) continue;
    const size = noise(index, 99);
    if (index % 4 === 0) pen.card('bush', place, 0.34 + size * 0.14, { tint: mul(leaves.oak[0], 0.95), sway: 0.01 });
    else pen.card('grass', place, 0.3 + size * 0.12, { sway: 0.05, phase: index, tint: leaves.grass });
  }
  for (const line of LINES)
    lampLine(pen, island, line, { post: OAK, rope: OAK, tint: [1, 0.94, 0.8], light: FIRE, size: 0.3 });
  path(pen, island, gate);
  return pen.mesh;
}

function windmill(pen: MedievalPen, island: Island, place: P3): void {
  const [x, y, z] = place;
  const size = Math.min(1.15, heightAt(island, place) / 1.45);
  const height = 1.15 * size;
  drum(pen, place, {
    sides: 10,
    radius: 0.44 * size,
    top: 0.3 * size,
    height,
    color: [1.14, 1.12, 1.06],
    layer: LAYER.plaster,
  });
  drum(pen, place, {
    sides: 10,
    radius: 0.47 * size,
    top: 0.44 * size,
    height: 0.22 * size,
    color: LIMESTONE,
    layer: LAYER.stone,
  });
  cone(pen, [x, y + height, z], {
    tile: mul(CLAY, 1.25),
    sides: 10,
    height: 0.5 * size,
    radius: 0.42 * size,
    flare: 0.1,
    trim: GOLD,
  });
  const { middle } = island;
  // The sails turn their back to the town.
  const [dx, dz] = [x - middle, z - middle];
  const isAlongX = Math.abs(dx) > Math.abs(dz);
  const end = (isAlongX ? dx : dz) > 0 ? 1 : -1;
  const out = (far: number, up: number): P3 => (isAlongX ? [x + end * far, y + up, z] : [x, y + up, z + end * far]);
  pen.bar(out(0.2 * size, height * 1.02), out(0.56 * size, height * 1.02), 0.08, OAK);
  wheel(pen, out(0.54 * size, height * 1.02), {
    normal: isAlongX ? [end, 0, 0] : [0, 0, end],
    count: 4,
    length: 0.92 * size,
    wide: 0.24 * size,
    speed: 0.16,
    color: [1.5, 1.45, 1.35],
    layer: LAYER.plaster,
  });
  plate(pen, 'door', out(0.43 * size, 0.26 * size), 0.46 * size, { isAlongX, end, glow: 0.7 });
}

/** Two small towers and a wall with a door, on the way to the town. */
function gateHouse(pen: MedievalPen, [x, y, z]: P3): void {
  for (const side of [-0.6, 0.6]) {
    drum(pen, [x, y, z + side], { sides: 10, radius: 0.21, height: 0.98, color: LIMESTONE, layer: LAYER.stone });
    const tip = cone(pen, [x, y + 1, z + side], {
      tile: hex('#6E8FC0'),
      sides: 10,
      height: 0.5,
      radius: 0.3,
      flare: 0.1,
      trim: GOLD,
    });
    flag(pen, tip, { height: 0.34, color: GOLD, pole: IRON, phase: side * 4, size: 0.42 });
  }
  const arch = (index: number, size: number): P3 => {
    const angle = (index / 8) * Math.PI;
    return [x, y + 0.4 + Math.sin(angle) * 0.34 * size, z + Math.cos(angle) * 0.36 * size];
  };
  for (let index = 0; index < 8; index++) pen.bar(arch(index, 1.1), arch(index + 1, 1.1), 0.17, LIMESTONE, LAYER.stone);
  for (const side of [-0.39, 0.39]) pen.bar([x, y, z + side], [x, y + 0.42, z + side], 0.15, LIMESTONE, LAYER.stone);
  for (let tooth = -1; tooth <= 1; tooth++)
    pen.box(
      [x - 0.08, y + 0.84, z + tooth * 0.24 - 0.07],
      [x + 0.08, y + 1, z + tooth * 0.24 + 0.07],
      LIMESTONE,
      LAYER.stone,
      '',
      1.2,
    );
}

function path(pen: MedievalPen, { n, radius }: Island, [, , z]: P3): void {
  const count = 7;
  const length = radius(0.35) * 0.98 - n / 2 - 0.6;
  for (let index = 0; index < count; index++) {
    const [x, across] = [n + 0.5 + (index / (count - 1)) * length, z + Math.sin(index * 1.7) * 0.07];
    const half = 0.18 + noise(index, 95) * 0.06;
    pen.box(
      [x - half * 0.7, GROUND, across - half],
      [x + half * 0.7, GROUND + 0.035, across + half],
      LIMESTONE,
      LAYER.stone,
      'b',
      0.9,
    );
  }
}
