import { hex } from '../../skins';
import type { View } from '../engine/backdrop';
import { flock, sceneryBehind, sceneryInFront, type Scenery } from '../engine/landscape';
import { AIR, type Card, type Mood } from '../engine/painter';
import type { Day, Season } from '../engine/weather';
import { atlas, type Leaves } from './look';

// It is never a full day there: the lights of the house always show.
const NIGHT: Mood = {
  top: hex('#04090B'),
  mid: hex('#10302A'),
  low: hex('#5C8A4C'),
  cloud: hex('#56705F'),
  shade: hex('#0C1C1A'),
  hill: hex('#21443A'),
  sun: [0.46, 0.56, 0.5],
  sky: [0.5, 0.6, 0.62],
  ground: [0.4, 0.5, 0.4],
  disc: hex('#EEF5B4'),
  fog: hex('#3E6A4C'),
  at: [0.77, 0.37],
  size: 0.095,
  night: 1,
  stars: 0.4,
  lean: [-0.75, 0.85],
};
const DAWN: Mood = {
  top: hex('#1E2530'),
  mid: hex('#5E6A5C'),
  low: hex('#C8B070'),
  cloud: hex('#9AA08C'),
  shade: hex('#343E3A'),
  hill: hex('#445048'),
  sun: [0.72, 0.64, 0.46],
  sky: [0.54, 0.58, 0.58],
  ground: [0.44, 0.46, 0.4],
  disc: hex('#FFC66A'),
  fog: hex('#A89C70'),
  at: [0.27, 0.55],
  size: 0.07,
  night: 0.7,
  stars: 0.1,
  lean: [-0.95, 0.5],
};
const NOON: Mood = {
  top: hex('#22322F'),
  mid: hex('#5A7461'),
  low: hex('#B4BC84'),
  cloud: hex('#A4B296'),
  shade: hex('#3E4E44'),
  hill: hex('#4C6050'),
  sun: [0.74, 0.76, 0.54],
  sky: [0.54, 0.6, 0.56],
  ground: [0.44, 0.48, 0.38],
  disc: hex('#F4F3C4'),
  fog: hex('#98A67C'),
  at: [0.77, 0.37],
  size: 0.05,
  night: 0.6,
  stars: 0,
  lean: [-0.7, 0.95],
};
const DUSK: Mood = {
  top: hex('#0E0C12'),
  mid: hex('#5A2A18'),
  low: hex('#F2801E'),
  cloud: hex('#A8603A'),
  shade: hex('#22141A'),
  hill: hex('#3A2420'),
  sun: [0.94, 0.54, 0.28],
  sky: [0.56, 0.48, 0.5],
  ground: [0.48, 0.36, 0.3],
  disc: hex('#FFB02E'),
  fog: hex('#B25A22'),
  at: [0.3, 0.5],
  size: 0.13,
  night: 0.85,
  stars: 0.2,
  lean: [-0.95, 0.52],
};

export const DAY: Day = [
  [0, NIGHT],
  [6.5, DAWN],
  [12, NOON],
  [18.5, DUSK],
  [21, NIGHT],
  [24, NIGHT],
];

export const SEASON_LOOKS: Record<Season, Leaves & { snow: number; air: { kind: number; count: number } }> = {
  spring: { ground: [1.1, 1.25, 1], snow: 0, air: { kind: AIR.fireflies, count: 70 } },
  summer: { ground: [1, 1.2, 0.9], snow: 0, air: { kind: AIR.fireflies, count: 110 } },
  autumn: { ground: [1.45, 1.05, 0.8], snow: 0, air: { kind: AIR.leaves, count: 80 } },
  winter: { ground: [1.1, 1.15, 1.2], snow: 1, air: { kind: AIR.snow, count: 220 } },
};

const SCENERY: Scenery = {
  sky: atlas.sky,
  peak: { at: 0.405, foot: 0.86, height: 0.46 },
  hills: 0.21,
  clouds: 0.86,
};

export const behindOf = (view: View, mood: Mood): Card[] => [
  ...sceneryBehind(view, mood, SCENERY),
  ...flock(view, {
    picture: atlas.pictures.bat,
    count: 11,
    speed: 20,
    high: 0.24,
    size: 0.052,
    flap: [0.55, 2.4],
    order: 'swarm',
    tint: [0.5, 0.55, 0.52],
  }),
];

export const inFrontOf = (view: View, mood: Mood): Card[] => sceneryInFront(view, mood, SCENERY);
