import { hex, type Color } from '../../skins';
import type { Kind } from '../../world/world';
import type { Pen } from '../engine/pen';
import atlas from './atlas.json';

// The colors of the haunted house. The house is almost black: the state is in its lights, and the walls have only some of
// its color. Red is only for what waits for the person.

export { atlas };
export type Sprite = keyof typeof atlas.pictures;
export type HauntedPen = Pen<Sprite>;

/** The color of the walls. */
export const TINT: Record<Kind, Color> = {
  needs: hex('#A02A34'),
  ready: hex('#4C8A4A'),
  progress: hex('#3A6C9E'),
  draft: hex('#7E7A80'),
  merged: hex('#4B3A70'),
};
/** The color of the lights and of what flows on the walls. */
export const GLOW: Record<Kind, Color> = {
  needs: [1.6, 0.22, 0.16],
  ready: [0.5, 1.6, 0.3],
  progress: [0.3, 0.95, 1.7],
  draft: [0.9, 0.9, 0.85],
  merged: [0.5, 0.36, 0.85],
};
export const INK = hex('#15121C');
export const SLATE = hex('#26222F');
export const IRON = hex('#1A1720');
export const BONE = hex('#D3C9AE');
export const CANDLE: Color = [1, 0.56, 0.16];
export const WISP: Color = [0.5, 1, 0.45];

/** What the season gives to the garden. Its trees are dead in each of them. */
export interface Leaves {
  ground: Color;
}
