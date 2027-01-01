import type { Plan } from '../../world/city';
import type { Color } from '../../skins';
import type { Body } from '../../world/world';
import type { View } from './backdrop';
import type { Card, Mesh, Mood } from './painter';
import type { Pen } from './pen';
import type { Used } from './walls';
import type { Day, Season } from './weather';

/** A painted world: what `stage.ts` must know to draw it. */
export interface Realm {
  day: Day;
  seasons: Record<Season, { snow: number; air: { kind: number; count: number } }>;
  skyOf(view: View, mood: Mood): { behind: Card[]; inFront: Card[] };
  /** The shape of each piece, then the one of the island. `outOf`: how far a piece will stick out. */
  meshes(bodies: readonly Body[], plan: Plan, used: Used, season: Season, outOf: (body: Body) => number): Mesh[];
  newPen(): Pen;
  /** The picture of Boo beside the building. */
  spirit(now: { season: Season; night: number; isNeeded: boolean }): string;
  /** The picture of Boo on a draft. */
  worker: string;
  /** What goes up in the sky when a pull request merges. */
  lamp: { name: string; tint: Color; light: Color };
}
