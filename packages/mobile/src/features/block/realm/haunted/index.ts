import { houseMesh } from '../engine/house';
import { Pen } from '../engine/pen';
import type { Realm } from '../engine/realm';
import { gardenMesh } from './garden';
import { atlas, CANDLE } from './look';
import { craft } from './piece';
import { behindOf, DAY, inFrontOf, SEASON_LOOKS } from './sky';

/** The haunted manor, as an engraving in an old book. */
export const haunted: Realm = {
  day: DAY,
  seasons: SEASON_LOOKS,
  warmth: 0.6,
  behindOf,
  inFrontOf,
  pieceMesh: (body, around, plan) => houseMesh(craft, body, around, plan),
  groundMesh: (plan, season) => gardenMesh(plan, SEASON_LOOKS[season]),
  newPen: () => new Pen(atlas.pictures),
  spirit({ season, night, isNeeded }) {
    if (isNeeded) return 'booMask';
    if (season === 'winter') return 'booRain';
    return night > 0.45 ? 'booLamp' : 'booCalm';
  },
  worker: 'booWork',
  lamp: { name: 'lantern', tint: [1, 0.86, 0.6], light: CANDLE },
};
