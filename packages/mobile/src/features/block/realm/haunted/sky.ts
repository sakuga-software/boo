import { hex } from '../../skins';
import type { View } from '../engine/backdrop';
import { flock, sceneryBehind, sceneryInFront, type Scenery } from '../engine/landscape';
import { AIR, type Card, type Mood } from '../engine/painter';
import type { Day, Season } from '../engine/weather';
import { atlas, type Leaves } from './look';

const NIGHT: Mood = {
  top: hex('#0C0A22'),
  mid: hex('#2E2456'),
  low: hex('#56706C'),
  cloud: hex('#77709E'),
  shade: hex('#1F1A3D'),
  hill: hex('#3C3763'),
  sun: [0.46, 0.5, 0.64],
  sky: [0.6, 0.58, 0.78],
  ground: [0.42, 0.46, 0.5],
  disc: hex('#F6F1C6'),
  fog: hex('#4E6470'),
  at: [0.74, 0.17],
  size: 0.098,
  night: 1,
  stars: 0.7,
  lean: [-0.75, 0.85],
};
const DAWN: Mood = {
  top: hex('#4C4A70'),
  mid: hex('#A78C9F'),
  low: hex('#DDD2A6'),
  cloud: hex('#DACED4'),
  shade: hex('#857693'),
  hill: hex('#6D6684'),
  sun: [0.74, 0.62, 0.5],
  sky: [0.62, 0.62, 0.72],
  ground: [0.48, 0.48, 0.5],
  disc: hex('#FFC27A'),
  fog: hex('#CFC4BC'),
  at: [0.27, 0.55],
  size: 0.06,
  night: 0.3,
  stars: 0,
  lean: [-0.95, 0.5],
};
const NOON: Mood = {
  top: hex('#4D6078'),
  mid: hex('#94A5A2'),
  low: hex('#D9DAB6'),
  cloud: hex('#E0E2D8'),
  shade: hex('#8A9696'),
  hill: hex('#68746F'),
  sun: [0.78, 0.75, 0.6],
  sky: [0.56, 0.6, 0.64],
  ground: [0.42, 0.44, 0.4],
  disc: hex('#FBF6DA'),
  fog: hex('#C6CFC2'),
  at: [0.74, 0.17],
  size: 0.036,
  night: 0.14,
  stars: 0,
  lean: [-0.7, 0.95],
};
const DUSK: Mood = {
  top: hex('#281A48'),
  mid: hex('#9A4070'),
  low: hex('#F28E3E'),
  cloud: hex('#E79C80'),
  shade: hex('#5A2F5E'),
  hill: hex('#4C3059'),
  sun: [0.9, 0.58, 0.36],
  sky: [0.64, 0.56, 0.74],
  ground: [0.5, 0.42, 0.48],
  disc: hex('#FFA23A'),
  fog: hex('#C87A62'),
  at: [0.3, 0.5],
  size: 0.1,
  night: 0.68,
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
  spring: {
    colors: [hex('#7C8F5A'), hex('#A9B27A')],
    grass: [1.1, 1.35, 0.95],
    isBare: false,
    snow: 0,
    air: { kind: AIR.fireflies, count: 60 },
  },
  summer: {
    colors: [hex('#4F6B4A'), hex('#86975A')],
    grass: [1, 1.3, 0.85],
    isBare: false,
    snow: 0,
    air: { kind: AIR.fireflies, count: 90 },
  },
  autumn: {
    colors: [hex('#C2562A'), hex('#E8A03A')],
    grass: [1.5, 1.15, 0.8],
    isBare: false,
    snow: 0,
    air: { kind: AIR.leaves, count: 90 },
  },
  winter: {
    colors: [hex('#D8DEEA'), hex('#FFFFFF')],
    grass: [1, 1.05, 1.1],
    isBare: true,
    snow: 1,
    air: { kind: AIR.snow, count: 240 },
  },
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
    count: 7,
    speed: 22,
    high: 0.24,
    size: 0.045,
    flap: [0.55, 2.4],
    order: 'swarm',
    tint: [0.7, 0.62, 0.8],
  }),
];

export const inFrontOf = (view: View, mood: Mood): Card[] => sceneryInFront(view, mood, SCENERY);
