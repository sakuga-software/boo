import type { Color } from '../../skins';
import { noise } from '../../world/shape';
import { GROUND, type Island } from './island';
import { MODE } from './mode';
import type { Vector } from './painter';
import { LAYER, mul, type P3, type Pen } from './pen';

interface WaterLook {
  /** It multiplies the color that the water takes from the sky. */
  color: Color;
  /** The light that the water gives in the night. */
  glow?: number;
  /** The stones around the pond. */
  stone: Color;
}

/** How far two places are on the ground. */
export const distance = (a: Vector, b: Vector) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** The pond, the stream that leaves it, and its fall over the edge. It returns the place for a bridge. */
export function water(
  pen: Pen,
  island: Island,
  pond: P3,
  { color, glow = 0, stone }: WaterLook,
): { at: P3; angle: number } {
  const { at, middle, radius } = island;
  const count = 22;
  const shore = (index: number, part: number, up: number): P3 => {
    const angle = (index * 2 * Math.PI) / count;
    const size = (0.92 + 0.16 * Math.sin(angle * 2 + 1) + 0.08 * Math.sin(angle * 3)) * part;
    return [pond[0] + Math.cos(angle) * size * 1.15, GROUND + up, pond[2] + Math.sin(angle) * size];
  };
  for (let index = 0; index < count; index++) {
    pen.poly([[pond[0], GROUND + 0.03, pond[2]], shore(index + 1, 1, 0.03), shore(index, 1, 0.03)], {
      color,
      glow,
      mode: MODE.water,
      normal: [0, 1, 0],
    });
    if (index % 2) continue;
    const [x, y, z] = shore(index, 1.08, 0);
    const half = 0.1 + noise(index, 92) * 0.09;
    const low: P3 = [x - half, y, z - half * 0.8];
    pen.box(low, [x + half, y + half * 1.1, z + half * 0.8], stone, LAYER.stone, 'b', 0.8);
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
      color,
      glow: isStream ? glow : 0,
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
  return { at: at(angle, (from + 0.98 + edge) / 2 - 0.1), angle };
}

/** A bridge over the stream. */
export function bridge(
  pen: Pen,
  { at: [x, y, z], angle }: { at: P3; angle: number },
  { floor, rail }: { floor: Color; rail: Color },
): void {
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
      color: floor,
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
      pen.bar(at(step, side, 0.22), at(step + 1, side, 0.22), 0.045, rail);
      pen.bar(at(step, side, 0), at(step + 1, side, 0), 0.06, mul(rail, 0.8));
      pen.bar(at(step, side, 0), at(step, side, 0.25), 0.035, rail);
    }
  }
}
