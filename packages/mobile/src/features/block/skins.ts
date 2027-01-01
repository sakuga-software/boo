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
