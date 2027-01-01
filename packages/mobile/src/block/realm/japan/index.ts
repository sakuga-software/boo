import type { Plan } from '../../city';
import type { Body } from '../../world';
import type { Mesh } from '../painter';
import { Pen } from '../pen';
import type { Realm } from '../realm';
import { sightOf, type Used } from '../walls';
import { gardenMesh } from './garden';
import { atlas, LAMP, type Site } from './look';
import { pieceMesh } from './piece';
import { DAY, SEASON_LOOKS, skyOf } from './sky';

/** The Japanese world, as a print on paper. */
export const japan: Realm = {
  day: DAY,
  seasons: SEASON_LOOKS,
  skyOf,
  meshes(bodies: readonly Body[], plan: Plan, used: Used, season, outOf): Mesh[] {
    const leaves = SEASON_LOOKS[season];
    const sights = bodies.flatMap((body) => (body.leaves ? [] : (sightOf(body, plan, outOf(body)) ?? [])));
    const site: Site = { used, leaves, sights, baths: 1 };
    return [...bodies.map((body) => pieceMesh(body, site, plan)), gardenMesh(plan, leaves)];
  },
  newPen: () => new Pen(atlas.pictures),
  spirit({ season, night, isNeeded }) {
    if (season === 'winter') return 'booRain';
    if (night > 0.45) return 'booLamp';
    return isNeeded ? 'booMask' : 'booCalm';
  },
  worker: 'booWork',
  lamp: { name: 'lantern', tint: [1, 0.86, 0.6], light: LAMP },
};
