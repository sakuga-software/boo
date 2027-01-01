import { hex, type Color } from '../../skins';
import type { Kind } from '../../world/world';
import type { Pen } from '../engine/pen';
import atlas from './atlas.json';

// The colors of the medieval town. Red is only for what waits for the person, except for the flowers and the awning of
// the market, which are in the meadow.

export { atlas };
export type Sprite = keyof typeof atlas.pictures;
export type MedievalPen = Pen<Sprite>;

export const TINT: Record<Kind, Color> = {
  needs: hex('#E4533C'),
  ready: hex('#93C866'),
  progress: hex('#5B9BE0'),
  draft: hex('#BDB5A6'),
  merged: hex('#9878D0'),
};
export const OAK = hex('#6B4528');
export const RAW_OAK = hex('#B08A5A');
export const IRON = hex('#3B3A40');
export const CLAY = hex('#B5623E');
export const GOLD = hex('#E5B84C');
export const LIMESTONE: Color = [1.1, 1.06, 1];
export const FIRE: Color = [1, 0.7, 0.32];

export interface Leaves {
  oak: readonly [Color, Color];
  /** The apple trees have flowers in the spring. */
  apple: readonly [Color, Color];
  grass: Color;
}
