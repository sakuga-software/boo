import { hex, type Color } from '../../skins';
import type { Kind } from '../../world/world';
import { type Pen } from '../engine/pen';
import type { Used } from '../engine/walls';
import type { Sight } from '../engine/walls';
import atlas from './atlas.json';

// The colors of the Japanese world. Red is only for what waits for the person, except for the gate and the bridge, which
// are in the garden.

export { atlas };
export type Sprite = keyof typeof atlas.pictures;
export type JapanPen = Pen<Sprite>;

/** The color of a state, for the walls and the roofs of its pieces. */
export const TINT: Record<Kind, Color> = {
  needs: hex('#E8503A'),
  ready: hex('#8CCB6E'),
  progress: hex('#4F95E0'),
  draft: hex('#B3AB9E'),
  merged: hex('#9474D2'),
};
export const WOOD = hex('#66452F');
export const RAW_WOOD = hex('#9C7B55');
export const DARK = hex('#2E211C');
export const GOLD = hex('#E2B04A');
export const BAMBOO = hex('#D8BE7C');
export const VERMILION = hex('#D8492C');
export const SLATE = hex('#4B5566');
export const PAPER = hex('#FBEFD2');
export const LAMP: Color = [1, 0.68, 0.3];

/** The level of the garden: the building stands on a stone base, so the trees hide less of it. */
export const GARDEN = -1;

/** What the season gives to the plants. */
export interface Leaves {
  /** The two colors of the trees with flowers. */
  puffs: readonly [Color, Color];
  grass: Color;
  isMaple: boolean;
}

/** What a piece must know of the block around it. */
export interface Site {
  used: Used;
  leaves: Leaves;
  /** The lines from each mark to the camera: nothing high goes on them. */
  sights: readonly Sight[];
  /** How many more baths the roofs can have. */
  baths: number;
}
