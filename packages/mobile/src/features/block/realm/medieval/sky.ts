import { hex } from '../../skins';
import type { View } from '../engine/backdrop';
import { flock, sceneryBehind, sceneryInFront, type Scenery } from '../engine/landscape';
import { AIR, type Card, type Mood } from '../engine/painter';
import { mix, WHITE } from '../engine/pen';
import type { Day, Season } from '../engine/weather';
import { atlas, type Leaves } from './look';

const NIGHT: Mood = {
  top: hex('#101B4A'),
  mid: hex('#27417E'),
  low: hex('#6B89B4'),
  cloud: hex('#8FA4D0'),
  shade: hex('#2B3F78'),
  hill: hex('#35517E'),
  sun: [0.46, 0.52, 0.66],
  sky: [0.6, 0.64, 0.82],
  ground: [0.44, 0.46, 0.56],
  disc: hex('#FFF6DC'),
  fog: hex('#5C7AA8'),
  at: [0.74, 0.17],
  size: 0.05,
  night: 1,
  stars: 1,
  lean: [-0.75, 0.85],
};
const DAWN: Mood = {
  top: hex('#6A93C4'),
  mid: hex('#F0C3A8'),
  low: hex('#FFEBC0'),
  cloud: hex('#FFF2E0'),
  shade: hex('#D0A0A8'),
  hill: hex('#8C9CA6'),
  sun: [0.9, 0.7, 0.5],
  sky: [0.64, 0.65, 0.72],
  ground: [0.5, 0.48, 0.46],
  disc: hex('#FFC069'),
  fog: hex('#F6DCC0'),
  at: [0.27, 0.55],
  size: 0.06,
  night: 0.2,
  stars: 0,
  lean: [-0.95, 0.5],
};
const NOON: Mood = {
  top: hex('#3A8ACB'),
  mid: hex('#9AD0E6'),
  low: hex('#F4EED0'),
  cloud: hex('#FFFEF8'),
  shade: hex('#A4C4DA'),
  hill: hex('#7FA596'),
  sun: [0.9, 0.83, 0.66],
  sky: [0.57, 0.62, 0.68],
  ground: [0.44, 0.45, 0.38],
  disc: hex('#FFFBE4'),
  fog: hex('#DCEBE0'),
  at: [0.74, 0.17],
  size: 0.04,
  night: 0,
  stars: 0,
  lean: [-0.7, 0.95],
};
const DUSK: Mood = {
  top: hex('#35478A'),
  mid: hex('#D98572'),
  low: hex('#FFD585'),
  cloud: hex('#FFD3A6'),
  shade: hex('#A0607A'),
  hill: hex('#7A6A80'),
  sun: [0.96, 0.7, 0.42],
  sky: [0.66, 0.6, 0.7],
  ground: [0.54, 0.46, 0.46],
  disc: hex('#FFB545'),
  fog: hex('#F4BE8E'),
  at: [0.3, 0.5],
  size: 0.075,
  night: 0.5,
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

export const SEASON_LOOKS: Record<Season, Leaves & { snow: number; air: { kind: number; count: number } }> = {
  spring: {
    oak: [hex('#8CC152'), hex('#C6DE7E')],
    apple: [hex('#FFD0DC'), hex('#FFF4F4')],
    grass: [1, 1.05, 0.9],
    snow: 0,
    air: { kind: AIR.petals, count: 60 },
  },
  summer: {
    oak: [hex('#5F9A3E'), hex('#9CC25C')],
    apple: [hex('#7FB050'), hex('#B4D070')],
    grass: [0.95, 1.08, 0.82],
    snow: 0,
    air: { kind: AIR.fireflies, count: 40 },
  },
  autumn: {
    oak: [hex('#D0752C'), hex('#F0BC48')],
    apple: [hex('#C8A03C'), hex('#E8C860')],
    grass: [1.28, 1.02, 0.68],
    snow: 0,
    air: { kind: AIR.leaves, count: 80 },
  },
  winter: {
    oak: [hex('#DCE6F2'), hex('#FFFFFF')],
    apple: [hex('#E4ECF6'), hex('#FFFFFF')],
    grass: [0.92, 0.98, 1.04],
    snow: 1,
    air: { kind: AIR.snow, count: 240 },
  },
};

const SCENERY: Scenery = {
  sky: atlas.sky,
  peak: { at: 0.47, foot: 0.86, height: 0.27 },
  hills: 0.17,
  clouds: 1,
};

export const behindOf = (view: View, mood: Mood): Card[] => [
  ...sceneryBehind(view, mood, SCENERY),
  ...flock(view, {
    picture: atlas.pictures.dove,
    count: 5,
    speed: 14,
    high: 0.23,
    size: 0.05,
    flap: [0.3, 1.7],
    order: 'wedge',
    tint: mix(WHITE, mood.cloud, 0.5),
  }),
];

export const inFrontOf = (view: View, mood: Mood): Card[] => sceneryInFront(view, mood, SCENERY);
