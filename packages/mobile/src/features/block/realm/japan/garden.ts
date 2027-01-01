import { hex } from '../../skins';
import type { Plan } from '../../world/city';
import { noise } from '../../world/shape';
import { drawIsland, GROUND, heightAt, islandOf, radians, type Island } from '../engine/island';
import { MODE } from '../engine/mode';
import type { Vector } from '../engine/painter';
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

const distance = (a: Vector, b: Vector) => Math.hypot(a[0] - b[0], a[2] - b[2]);

export function gardenMesh(plan: Plan, leaves: Leaves): Mesh {
  const pen = new Pen(atlas.pictures);
  const island = islandOf(plan);
  const { seed, n, spot } = island;
  drawIsland(pen, island, { stone: [1.12, 1.08, 1.02], ground: mul(leaves.grass, 1.5), rock: [1.1, 1.06, 1.08] });
  const pond = spot(POND, 0.95);
  const gate = spot(GATE, 1.25);
  water(pen, island, pond);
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
  for (const [from, to] of LINES) lamps(pen, island, from, to);
  return pen.mesh;
}

/** The pond, the stream that leaves it, and its fall over the edge. */
function water(pen: JapanPen, island: Island, pond: P3): void {
  const { at, middle, radius } = island;
  const count = 22;
  const shore = (index: number, part: number, up: number): P3 => {
    const angle = (index * 2 * Math.PI) / count;
    const size = (0.92 + 0.16 * Math.sin(angle * 2 + 1) + 0.08 * Math.sin(angle * 3)) * part;
    return [pond[0] + Math.cos(angle) * size * 1.15, GROUND + up, pond[2] + Math.sin(angle) * size];
  };
  for (let index = 0; index < count; index++) {
    pen.poly([[pond[0], GROUND + 0.03, pond[2]], shore(index + 1, 1, 0.03), shore(index, 1, 0.03)], {
      color: WHITE,
      mode: MODE.water,
      normal: [0, 1, 0],
    });
    if (index % 2) continue;
    const [x, y, z] = shore(index, 1.08, 0);
    const half = 0.1 + noise(index, 92) * 0.09;
    const low: P3 = [x - half, y, z - half * 0.8];
    pen.box(low, [x + half, y + half * 1.1, z + half * 0.8], [0.95, 0.94, 0.92], LAYER.stone, 'b', 0.8);
  }

  const angle = Math.atan2(pond[2] - middle, pond[0] - middle);
  const from = distance(pond, [middle, 0, middle]);
  const edge = radius(angle);
  const across: P3 = [-Math.sin(angle), 0, Math.cos(angle)];
  const beside = ([x, y, z]: P3, side: number): P3 => [x + across[0] * side, y, z + across[2] * side];
  const line = [
    [from + 0.6, 0.035],
    [edge - 0.12, 0.04],
    [edge + 0.08, 0],
    [edge + 0.24, -0.3],
    [edge + 0.32, -1],
    [edge + 0.36, -2],
    [edge + 0.38, -3.2],
    [edge + 0.38, -4.6],
  ] as const;
  const half = (index: number) => 0.36 * (1 + Math.max(0, index - 2) * 0.1);
  let fallen = 0;
  line.slice(1).forEach(([far, low], index) => {
    const [near, high] = line[index]!;
    const [a, b] = [at(angle, near, GROUND + high), at(angle, far, GROUND + low)];
    const next = fallen + Math.hypot(far - near, low - high) * (index < 2 ? 0.25 : 1);
    const [wide, wider] = [half(index), half(index + 1)];
    const isStream = index === 0;
    pen.poly([beside(a, -wide), beside(b, -wider), beside(b, wider), beside(a, wide)], {
      color: WHITE,
      mode: isStream ? MODE.water : MODE.fall,
      ...(isStream ? { normal: [0, 1, 0] as const } : { to: 'decal' as const }),
      uv: [
        [0, fallen],
        [0, next],
        [1, next],
        [1, fallen],
      ],
    });
    fallen = next;
  });
  for (let index = 0; index < 7; index++) {
    const foot = at(angle + (noise(index, 93) - 0.5) * 0.16, edge + 0.5, GROUND - 3.4 + noise(index, 94) * 0.7);
    pen.steam(foot, 0.75, 0.42, index / 7, 0.11);
  }
  bridge(pen, at(angle, (from + 0.98 + edge) / 2 - 0.1), angle);
}

function bridge(pen: JapanPen, [x, y, z]: P3, angle: number): void {
  const [steps, half, wide] = [7, 0.85, 0.2];
  /** `side`: from -1 to 1 across the bridge. */
  const at = (step: number, side: number, up: number): P3 => {
    const along = (step / steps - 0.5) * 2;
    return [
      x + Math.cos(angle) * side * wide - Math.sin(angle) * along * half,
      y + 0.06 + 0.3 * (1 - along * along) + up,
      z + Math.sin(angle) * side * wide + Math.cos(angle) * along * half,
    ];
  };
  for (let step = 0; step < steps; step++) {
    const [near, far] = [step * 0.3, (step + 1) * 0.3];
    pen.poly([at(step, -1, 0), at(step + 1, -1, 0), at(step + 1, 1, 0), at(step, 1, 0)], {
      color: hex('#B5523A'),
      layer: LAYER.timber,
      normal: [0, 1, 0],
      uv: [
        [0, near],
        [0, far],
        [0.5, far],
        [0.5, near],
      ],
    });
    for (const side of [-1, 1]) {
      pen.bar(at(step, side, 0.22), at(step + 1, side, 0.22), 0.045, VERMILION);
      pen.bar(at(step, side, 0), at(step + 1, side, 0), 0.06, mul(VERMILION, 0.8));
      pen.bar(at(step, side, 0), at(step, side, 0.25), 0.035, VERMILION);
    }
  }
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

/** A line of small lamps between two posts. */
function lamps(pen: JapanPen, { at, radius }: Island, from: number, to: number): void {
  const [a, b] = [from, to].map((degrees) => at(radians(degrees), radius(radians(degrees)) * 0.95)) as [P3, P3];
  for (const [x, y, z] of [a, b]) pen.bar([x, y, z], [x, y + 0.95, z], 0.045, WOOD);
  const line = (part: number): P3 => [
    a[0] + (b[0] - a[0]) * part,
    GROUND + 0.93 - 0.8 * part * (1 - part),
    a[2] + (b[2] - a[2]) * part,
  ];
  for (let index = 0; index < 8; index++) pen.bar(line(index / 8), line((index + 1) / 8), 0.016, DARK);
  for (let index = 1; index < 5; index++) {
    const [x, y, z] = line(index / 5);
    pen.card('lantern', [x, y, z], 0.27, {
      from: 'top',
      sway: 0.18,
      phase: from + index,
      tint: [1, 0.86, 0.66],
      glow: 1,
    });
    pen.halo([x, y - 0.15, z], 0.5, [1, 0.62, 0.28], 0.5, index);
  }
}
