import type { Color } from '../../skins';
import { noise } from '../../world/shape';
import { MODE } from './mode';
import type { Vector } from './painter';
import { mix, mul, type Pen } from './pen';

/** The angle between two leaves of a plant: no two puffs are in one line. */
const GOLDEN = 2.399963;

interface TreeLook<Name extends string> {
  trunk: Name;
  /** The height of the trunk, as a part of the tree. */
  trunkHeight: number;
  leaves: readonly Name[];
  /** Two colors: each puff has one between them. */
  colors: readonly [Color, Color];
  count: number;
  /** The width and the height of the crown, as parts of the tree. */
  wide: number;
  high: number;
  size: number;
  glow?: number;
}

/** A trunk, and many pictures of leaves around it: each one moves alone, and the tree has a depth when it turns. */
export function leafyTree<Name extends string>(
  pen: Pen<Name>,
  [x, y, z]: Vector,
  height: number,
  seed: number,
  look: TreeLook<Name>,
): void {
  const phase = noise(seed, 81) * 2 * Math.PI;
  pen.card(look.trunk, [x, y, z], height * look.trunkHeight, { sway: 0.01, phase, isFlipped: noise(seed, 85) < 0.5 });
  for (let index = 0; index < look.count; index++) {
    const part = (index + 0.5) / look.count;
    const angle = index * GOLDEN;
    const radius = Math.sqrt(Math.max(0.09, 1 - (1 - 1.5 * part) ** 2)) * height * look.wide;
    const up = 1 - 1.55 * part;
    pen.card(
      look.leaves[index % look.leaves.length]!,
      [x + Math.cos(angle) * radius, y + height * (look.high + up * 0.22), z + Math.sin(angle) * radius],
      height * look.size * (index % 3 ? 0.84 : 1),
      {
        from: 'middle',
        mode: MODE.leaf,
        sway: 0.03 * height,
        phase: phase + index * 0.7,
        upright: 0.3,
        isFlipped: noise(seed, index, 83) < 0.5,
        tint: mul(mix(...look.colors, noise(seed, index, 84)), 0.87 + 0.15 * up + noise(seed, index, 82) * 0.08),
        glow: look.glow ?? 0,
      },
    );
  }
}
