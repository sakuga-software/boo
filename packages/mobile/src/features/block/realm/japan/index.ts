import { houseMesh } from '../engine/house';
import { Pen } from '../engine/pen';
import type { Realm } from '../engine/realm';
import { gardenMesh } from './garden';
import { atlas, LAMP } from './look';
import { craftOf } from './piece';
import { behindOf, DAY, inFrontOf, SEASON_LOOKS } from './sky';

/** The Japanese world, as a print on paper. */
export const japan: Realm = {
  day: DAY,
  seasons: SEASON_LOOKS,
  warmth: 1,
  behindOf,
  inFrontOf,
  pieceMesh: (body, around, plan, season) => houseMesh(craftOf(SEASON_LOOKS[season]), body, around, plan),
  groundMesh: (plan, season) => gardenMesh(plan, SEASON_LOOKS[season]),
  newPen: () => new Pen(atlas.pictures),
  spirit({ season, night, isNeeded }) {
    if (season === 'winter') return 'booRain';
    if (night > 0.45) return 'booLamp';
    return isNeeded ? 'booMask' : 'booCalm';
  },
  worker: 'booWork',
  lamp: { name: 'lantern', tint: [1, 0.86, 0.6], light: LAMP },
};
