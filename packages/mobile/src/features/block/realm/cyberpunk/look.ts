import { hex, type Color } from '../../skins';
import type { Kind } from '../../world/world';
import type { Pen } from '../engine/pen';
import atlas from './atlas.json';

// The colors of the cyberpunk block. Red is only for what waits for the person: the neons are cyan, pink and amber.

export { atlas };
export type Sprite = keyof typeof atlas.pictures;
export type CyberPen = Pen<Sprite>;

export const TINT: Record<Kind, Color> = {
  needs: hex('#EE4038'),
  ready: hex('#6FD08A'),
  progress: hex('#4A8FEA'),
  draft: hex('#9AA0AE'),
  merged: hex('#8A62D8'),
};
export const STEEL = hex('#2B3242');
export const PALE_STEEL = hex('#8A93A4');
export const HAZARD = hex('#E8B43A');
export const CYAN: Color = [0.25, 0.95, 1];
export const PINK: Color = [1, 0.35, 0.85];
export const AMBER: Color = [1, 0.66, 0.28];

export interface Leaves {
  /** The color of the trees of light. */
  holo: readonly [Color, Color];
  bush: Color;
}
