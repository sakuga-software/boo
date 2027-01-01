import { noise } from '../../world/shape';
import { MODE } from '../engine/mode';
import type { Vector } from '../engine/painter';
import { mix, mul } from '../engine/pen';
import type { JapanPen, Leaves, Sprite } from './look';

const PINE_PADS: readonly (readonly [beside: number, up: number, size: number])[] = [
  [0.02, 0.95, 0.62],
  [-0.3, 0.68, 0.5],
  [0.34, 0.62, 0.52],
  [0.06, 0.8, 0.5],
  [-0.12, 0.5, 0.36],
];
const PUFFS = ['puffA', 'puffB', 'puffC'] as const;
/** The angle between two leaves of a plant: no two puffs are in one line. */
const GOLDEN = 2.399963;

/** A trunk, and many pictures of leaves around it: each one moves alone, and the tree has a depth when it turns. */
export function tree(
  pen: JapanPen,
  at: Vector,
  height: number,
  kind: 'sakura' | 'pine',
  seed: number,
  leaves: Leaves,
): void {
  const [x, y, z] = at;
  const phase = noise(seed, 81) * 2 * Math.PI;
  if (kind === 'pine') {
    pen.card('pineTrunk', at, height * 0.92, { sway: 0.01, phase, tint: [1, 0.92, 0.88] });
    PINE_PADS.forEach(([beside, up, size], index) =>
      pen.card('pine', [x, y + height * up, z], height * size * 0.62, {
        beside: beside * height,
        from: 'middle',
        mode: MODE.leaf,
        sway: 0.018 * height,
        phase: phase + index,
        nearer: 0.05 + index * 0.05,
        upright: 0.4,
        tint: mul([0.42, 0.62, 0.4], 0.95 + 0.14 * index - up * 0.1),
      }),
    );
    return;
  }
  pen.card('trunk', at, height * 0.78, { sway: 0.01, phase });
  const count = 15;
  for (let index = 0; index < count; index++) {
    const part = (index + 0.5) / count;
    const angle = index * GOLDEN;
    const radius = Math.sqrt(Math.max(0.09, 1 - (1 - 1.5 * part) ** 2)) * height * 0.46;
    const up = 1 - 1.55 * part;
    const name: Sprite = leaves.isMaple ? 'maple' : PUFFS[index % PUFFS.length]!;
    const light = 0.87 + 0.15 * up + noise(seed, index, 82) * 0.08;
    pen.card(
      name,
      [x + Math.cos(angle) * radius, y + height * (0.72 + up * 0.22), z + Math.sin(angle) * radius],
      height * (name === 'puffA' ? 0.42 : 0.34),
      {
        from: 'middle',
        mode: MODE.leaf,
        sway: 0.03 * height,
        phase: phase + index * 0.7,
        upright: 0.3,
        isFlipped: noise(seed, index, 83) < 0.5,
        tint: mul(mix(...leaves.puffs, noise(seed, index, 84)), light),
      },
    );
  }
}
