import type { Plan } from '../../world/city';
import type { Body } from '../../world/world';
import type { Color } from '../../skins';
import type { View } from './backdrop';
import type { Card, Mood } from './painter';
import type { Pen } from './pen';
import type { Mesh } from './vertex';
import type { Box, Used } from './walls';
import type { Day, Season } from './weather';

/**
 * What a piece can ask about the block around it. The stage keeps each question and its answer: a piece grows again only
 * if an answer changes.
 */
export interface Surroundings {
  used: Used;
  /** Does something of this height, on this rectangle, hide the mark of a piece? */
  hides(box: Box, height: number): boolean;
  /** Only one piece has this thing: the first one that asks for it. */
  isFirst(name: string): boolean;
}

/** A painted world: what `stage.ts` must know to draw it. */
export interface Realm {
  day: Day;
  seasons: Record<Season, { snow: number; air: { kind: number; count: number } }>;
  /** See `Frame` in `painter.ts`. */
  warmth: number;
  behindOf(view: View, mood: Mood): Card[];
  inFrontOf(view: View, mood: Mood): Card[];
  pieceMesh(body: Body, around: Surroundings, plan: Plan, season: Season): Mesh;
  /** The island and what is on it. */
  groundMesh(plan: Plan, season: Season): Mesh;
  newPen(): Pen;
  /** The picture of Boo beside the building. */
  spirit(now: { season: Season; night: number; isNeeded: boolean }): string;
  /** The picture of Boo on a draft. */
  worker: string;
  /** What goes up in the sky when a pull request merges. */
  lamp: { name: string; tint: Color; light: Color };
}
