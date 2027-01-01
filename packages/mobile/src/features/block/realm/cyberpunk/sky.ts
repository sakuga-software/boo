import { hex } from '../../skins';
import type { View } from '../engine/backdrop';
import { flock, sceneryBehind, sceneryInFront, type Scenery } from '../engine/landscape';
import { AIR, type Card, type Mood } from '../engine/painter';
import { mix } from '../engine/pen';
import type { Day, Season } from '../engine/weather';
import { atlas, CYAN, type Leaves } from './look';

const NIGHT: Mood = {
  top: hex('#090B26'),
  mid: hex('#33195E'),
  low: hex('#B8347E'),
  cloud: hex('#7E55B4'),
  shade: hex('#22154A'),
  hill: hex('#43337C'),
  sun: [0.5, 0.44, 0.7],
  sky: [0.58, 0.58, 0.86],
  ground: [0.5, 0.36, 0.58],
  disc: hex('#FF9AC8'),
  fog: hex('#7A2F7C'),
  at: [0.74, 0.17],
  size: 0.07,
  night: 1,
  stars: 0.35,
  lean: [-0.75, 0.85],
};
const DAWN: Mood = {
  top: hex('#47558E'),
  mid: hex('#D58FA8'),
  low: hex('#FBD7AC'),
  cloud: hex('#F2C9D2'),
  shade: hex('#94709E'),
  hill: hex('#7A6C98'),
  sun: [0.84, 0.62, 0.56],
  sky: [0.62, 0.62, 0.76],
  ground: [0.5, 0.46, 0.54],
  disc: hex('#FF8C7A'),
  fog: hex('#E2B6B8'),
  at: [0.27, 0.55],
  size: 0.07,
  night: 0.45,
  stars: 0,
  lean: [-0.95, 0.5],
};
const NOON: Mood = {
  top: hex('#2F6C8C'),
  mid: hex('#86B8B6'),
  low: hex('#EBCFA0'),
  cloud: hex('#EFE8D8'),
  shade: hex('#8AA0A8'),
  hill: hex('#66859A'),
  sun: [0.84, 0.76, 0.6],
  sky: [0.56, 0.62, 0.68],
  ground: [0.44, 0.44, 0.44],
  disc: hex('#FFF4D6'),
  fog: hex('#CFD0BE'),
  at: [0.74, 0.17],
  size: 0.045,
  night: 0.22,
  stars: 0,
  lean: [-0.7, 0.95],
};
const DUSK: Mood = {
  top: hex('#231A56'),
  mid: hex('#B23A84'),
  low: hex('#FF9650'),
  cloud: hex('#F08AA0'),
  shade: hex('#5E2C74'),
  hill: hex('#5A3A7E'),
  sun: [0.94, 0.56, 0.5],
  sky: [0.64, 0.56, 0.82],
  ground: [0.54, 0.4, 0.54],
  disc: hex('#FF6A4A'),
  fog: hex('#D0628A'),
  at: [0.3, 0.5],
  size: 0.12,
  night: 0.75,
  stars: 0.1,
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

const RAIN = { kind: AIR.rain, count: 170 };

export const SEASON_LOOKS: Record<Season, Leaves & { snow: number; air: { kind: number; count: number } }> = {
  spring: { holo: [hex('#FF7AC8'), hex('#FFC4EC')], bush: hex('#5FA07A'), snow: 0, air: RAIN },
  summer: { holo: [hex('#4AE0D0'), hex('#B4FFF0')], bush: hex('#4F9A6A'), snow: 0, air: { ...RAIN, count: 110 } },
  autumn: { holo: [hex('#FF9A4A'), hex('#FFD88A')], bush: hex('#A08A4A'), snow: 0, air: { ...RAIN, count: 220 } },
  winter: {
    holo: [hex('#8AB8FF'), hex('#E4F0FF')],
    bush: hex('#A8BCC8'),
    snow: 1,
    air: { kind: AIR.snow, count: 240 },
  },
};

const SCENERY: Scenery = {
  sky: atlas.sky,
  peak: { at: 0.415, foot: 0.87, height: 0.46 },
  hills: 0.24,
  clouds: 0.84,
};
const { car, whale } = atlas.pictures;
const CARS = { picture: car, flap: [0, 0], order: 'line', tint: [1, 1, 1] } as const;

export const behindOf = (view: View, mood: Mood): Card[] => [
  ...sceneryBehind(view, mood, SCENERY),
  // A whale of light swims over the city.
  ...flock(view, {
    picture: whale,
    count: 1,
    speed: 7,
    high: 0.2 + 0.012 * Math.sin(view.time * 0.4),
    size: 0.2,
    flap: [0.05, 0.12],
    order: 'line',
    tint: mix([0.8, 0.9, 1], CYAN, 0.35),
    alpha: 0.45 + 0.35 * mood.night,
  }),
  ...flock(view, { ...CARS, count: 4, speed: 46, high: 0.335, size: 0.034 }),
  ...flock(view, { ...CARS, count: 3, speed: 34, high: 0.395, size: 0.026, isFlipped: true }),
];

export const inFrontOf = (view: View, mood: Mood): Card[] => sceneryInFront(view, mood, SCENERY);
