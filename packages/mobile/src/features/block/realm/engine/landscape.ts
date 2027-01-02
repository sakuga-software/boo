import { backdropOf, type View } from './backdrop';
import type { Card, Mood } from './painter';
import { mix, mul, WHITE, type Atlas } from './pen';

// The sky that the worlds share: a far place, hills, clouds behind the building, and clouds under it.

export type SkyPicture = 'peak' | 'hills' | 'cumA' | 'cumB' | 'bankA' | 'bankB' | 'mistA' | 'mistB';

export interface Scenery {
  sky: Atlas<SkyPicture>;
  /** The far place: where it is around the person, its foot and its height, as parts of the picture. */
  peak: { at: number; foot: number; height: number };
  /** The height of the hills. */
  hills: number;
  /** How much the clouds hide what is behind them. */
  clouds: number;
}

const sizeOf = ({ width, height }: View) => Math.max(width, height * 0.62);

export function sceneryBehind(view: View, { cloud, hill }: Mood, scenery: Scenery): Card[] {
  const { height } = view;
  const back = backdropOf(scenery.sky, view);
  const size = sizeOf(view);
  const tall = { around: size * 2.4, speed: 0.9, tint: cloud, alpha: 0.96 * scenery.clouds };
  const bank = { around: size * 3.4, speed: 1.6, foot: height * 0.87, height: size * 0.22, tint: cloud };
  const mist = { around: size * 2.9, tint: cloud, height: size * 0.11 };
  const { peak } = scenery;
  return [
    back.one('cumA', { ...tall, at: 0.64, foot: height * 0.79, height: size * 0.5 }),
    back.one('cumB', { ...tall, at: 0.1, foot: height * 0.77, height: size * 0.44, isFlipped: true }),
    back.one('mistB', { ...mist, at: 0.34, speed: 2.2, foot: height * 0.28, alpha: 0.6 * scenery.clouds }),
    back.one('mistA', { ...mist, at: 0.82, speed: 1.7, foot: height * 0.42, alpha: 0.5 * scenery.clouds }),
    back.one('peak', {
      at: peak.at,
      around: size * 3.2,
      speed: 0,
      foot: height * peak.foot,
      height: size * peak.height,
      tint: mul(mix(WHITE, hill, 0.55), 1.5),
      paint: 'own',
    }),
    back.one('bankA', { ...bank, at: 0.1, alpha: scenery.clouds }),
    back.one('bankB', { ...bank, at: 0.44, alpha: scenery.clouds }),
    back.one('bankA', { ...bank, at: 0.77, isFlipped: true, alpha: scenery.clouds }),
    ...back.band('hills', { foot: height * 0.955, height: size * scenery.hills, tint: mul(hill, 1.9) }),
  ];
}

/** The clouds in front. They are always lower than the garden: they hide no piece. */
export function sceneryInFront(view: View, { cloud }: Mood, scenery: Scenery): Card[] {
  const { width, height } = view;
  const back = backdropOf(scenery.sky, view);
  const low = Math.min(width, height * 0.66);
  const count = Math.ceil((width / low) * 4);
  const clouds = Array.from({ length: count }, (_, index) =>
    back.one(index % 2 ? 'bankA' : 'bankB', {
      at: (index + 0.2 * Math.sin(index * 5)) / count,
      turns: 2,
      around: 0,
      speed: 5 + (index % 2),
      foot: height * 1.045,
      height: low * (index % 2 ? 0.23 : 0.19) * (1 + 0.15 * Math.sin(index * 2.3)),
      tint: cloud,
      alpha: 0.96,
      isFlipped: index % 4 > 1,
    }),
  );
  const mist = { around: sizeOf(view) * 2.4, tint: cloud, height: low * 0.14 };
  return [
    ...clouds,
    back.one('mistB', { ...mist, at: 0.15, speed: 9, foot: height * 0.99, alpha: 0.72 }),
    back.one('mistA', { ...mist, at: 0.7, speed: 8, foot: height * 1.01, alpha: 0.66 }),
  ];
}
