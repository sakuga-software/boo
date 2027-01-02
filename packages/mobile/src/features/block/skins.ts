/** The styles of the block. They change no piece: only what is on the cubes and around them. */
export const SKINS = ['plain', 'haunted', 'medieval', 'japan', 'cyberpunk'] as const;
export type Skin = (typeof SKINS)[number];
/** The styles that are a painted world. */
export type World = Exclude<Skin, 'plain'>;

export type Color = readonly [r: number, g: number, b: number];

export const hex = (text: string): Color => {
  const value = Number.parseInt(text.slice(1), 16);
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
};

/** The light that a merge sends through the block, as a color of the shaders. */
export const WAVE_LIGHT = 'vec3(.5, .3, .95)';

const MERGED_TONES: readonly Color[] = [
  [1, 1, 1],
  // Indigo, plum, then a light and a dark one of the same violet.
  [0.72, 0.9, 1.16],
  [1.3, 0.9, 0.98],
  [1.2, 1.24, 1.14],
  [0.78, 0.76, 0.84],
  [0.9, 1.16, 1.2],
];

/**
 * The color of a merged piece. The merged pieces are the base of the tower, where they touch each other: each one has a
 * tone of its own. All of them stay near the violet of a merge, far from the blue of a pull request in progress.
 */
export function mergedTone(color: Color, seed: number): Color {
  const tone = MERGED_TONES[Math.abs(Math.imul(seed, 2_654_435_761) >>> 8) % MERGED_TONES.length]!;
  return [color[0] * tone[0], color[1] * tone[1], color[2] * tone[2]];
}
