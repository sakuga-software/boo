import { hex, type Color } from '../../skins';
import type { Kind } from '../../world/world';
import type { Pen } from '../engine/pen';
import atlas from './atlas.json';

// The colors of the haunted house. Red is only for what waits for the person: the other lights are amber and green.

export { atlas };
export type Sprite = keyof typeof atlas.pictures;
export type HauntedPen = Pen<Sprite>;

export const TINT: Record<Kind, Color> = {
  needs: hex('#DB3F33'),
  ready: hex('#86BF63'),
  progress: hex('#4E86D0'),
  draft: hex('#A29CAC'),
  merged: hex('#8660C4'),
};
export const SLATE = hex('#3A3350');
export const IRON = hex('#241F2E');
export const WOOD = hex('#3D2B33');
export const PALE_WOOD = hex('#8D7A78');
export const BONE = hex('#D9D0BE');
export const CANDLE: Color = [1, 0.66, 0.26];
export const WISP: Color = [0.45, 1, 0.62];

export interface Leaves {
  colors: readonly [Color, Color];
  grass: Color;
  /** The trees have no leaf. */
  isBare: boolean;
}
