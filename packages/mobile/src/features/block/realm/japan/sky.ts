import { hex, type Color } from '../../skins';
import { backdropOf, type View } from '../engine/backdrop';
import { AIR, type Card, type Mood } from '../engine/painter';
import { mix, mul } from '../engine/pen';
import type { Day, Season } from '../engine/weather';
import { atlas, type Leaves } from './look';

const NIGHT: Mood = {
  top: hex('#0B1436'),
  mid: hex('#1D3266'),
  low: hex('#45689A'),
  cloud: hex('#7F97C4'),
  shade: hex('#23386B'),
  hill: hex('#2B4273'),
  sun: [0.44, 0.5, 0.64],
  sky: [0.6, 0.63, 0.8],
  ground: [0.44, 0.44, 0.56],
  disc: hex('#FFF3CF'),
  fog: hex('#4C6C9E'),
  at: [0.77, 0.33],
  size: 0.055,
  night: 1,
  stars: 1,
  lean: [-0.75, 0.85],
};
const DAWN: Mood = {
  top: hex('#5C7FA8'),
  mid: hex('#E3B9B8'),
  low: hex('#FBE3BD'),
  cloud: hex('#FFF0E2'),
  shade: hex('#C79BA9'),
  hill: hex('#8C90AE'),
  sun: [0.82, 0.64, 0.48],
  sky: [0.64, 0.64, 0.72],
  ground: [0.52, 0.48, 0.5],
  disc: hex('#FF9A6B'),
  fog: hex('#F3D3C2'),
  at: [0.27, 0.55],
  size: 0.06,
  night: 0.18,
  stars: 0,
  lean: [-0.95, 0.5],
};
const NOON: Mood = {
  top: hex('#1F639F'),
  mid: hex('#7CB9D6'),
  low: hex('#EAE8D2'),
  cloud: hex('#FFFDF4'),
  shade: hex('#9DBED2'),
  hill: hex('#6D95AC'),
  sun: [0.86, 0.79, 0.64],
  sky: [0.56, 0.61, 0.68],
  ground: [0.42, 0.42, 0.38],
  disc: hex('#FFFBEC'),
  fog: hex('#D9E6DF'),
  at: [0.77, 0.33],
  size: 0.036,
  night: 0,
  stars: 0,
  lean: [-0.7, 0.95],
};
const DUSK: Mood = {
  top: hex('#2A3C74'),
  mid: hex('#C4606A'),
  low: hex('#FBB96F'),
  cloud: hex('#FFC59C'),
  shade: hex('#8C4B73'),
  hill: hex('#6B4A78'),
  sun: [0.92, 0.62, 0.4],
  sky: [0.66, 0.6, 0.74],
  ground: [0.54, 0.44, 0.5],
  disc: hex('#FF5A36'),
  fog: hex('#F0A37C'),
  at: [0.3, 0.5],
  size: 0.085,
  night: 0.55,
  stars: 0.12,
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

interface SeasonLook extends Leaves {
  /** How much the snow covers what it falls on. */
  snow: number;
  air: { kind: number; count: number };
}

export const SEASON_LOOKS: Record<Season, SeasonLook> = {
  spring: {
    puffs: [hex('#FFB3C6'), hex('#FFE3EA')],
    grass: [1, 1.02, 0.92],
    isMaple: false,
    snow: 0,
    air: { kind: AIR.petals, count: 130 },
  },
  summer: {
    puffs: [hex('#7DB85C'), hex('#B7DB7C')],
    grass: [0.95, 1.12, 0.85],
    isMaple: false,
    snow: 0,
    air: { kind: AIR.fireflies, count: 46 },
  },
  autumn: {
    puffs: [hex('#E0502B'), hex('#F7B03C')],
    grass: [1.3, 1.02, 0.66],
    isMaple: true,
    snow: 0,
    air: { kind: AIR.leaves, count: 95 },
  },
  winter: {
    puffs: [hex('#DCE6F2'), hex('#FFFFFF')],
    grass: [0.9, 0.96, 1.02],
    isMaple: false,
    snow: 1,
    air: { kind: AIR.snow, count: 260 },
  },
};

const WHITE: Color = [1, 1, 1];

/** The far mountain, the hills, the clouds, and the cranes that go by. */
export function behindOf(view: View, { cloud, hill }: Mood): Card[] {
  const { width, height } = view;
  const back = backdropOf(atlas.sky, view);
  const size = Math.max(width, height * 0.62);
  const tall = { around: size * 2.4, speed: 0.9, tint: cloud, alpha: 0.96 };
  const bank = { around: size * 3.4, speed: 1.6, foot: height * 0.87, height: size * 0.25, tint: cloud };
  return [
    back.one('cumA', { ...tall, at: 0.62, foot: height * 0.79, height: size * 0.52 }),
    back.one('cumB', { ...tall, at: 0.1, foot: height * 0.77, height: size * 0.44, isFlipped: true }),
    back.one('cumB', { ...tall, at: 0.86, foot: height * 0.8, height: size * 0.36 }),
    ...back.mist('mistB', {
      at: 0.28,
      around: size * 2.9,
      speed: 2.2,
      top: height * 0.2,
      half: size * 0.34,
      tint: cloud,
      alpha: 0.5,
    }),
    ...back.mist('mistA', {
      at: 0.78,
      around: size * 2.9,
      speed: 1.7,
      top: height * 0.36,
      half: size * 0.26,
      tint: cloud,
      alpha: 0.42,
    }),
    back.one('fuji', {
      at: 0.5,
      around: size * 3.2,
      speed: 0,
      foot: height * 0.845,
      height: size * 0.3,
      tint: mix(WHITE, cloud, 0.65),
      paint: 'wash',
    }),
    back.one('bankA', { ...bank, at: 0.1 }),
    back.one('bankA', { ...bank, at: 0.44, isFlipped: true }),
    back.one('bankA', { ...bank, at: 0.77 }),
    ...back.band('hills', { foot: height * 0.95, height: size * 0.24, tint: mul(hill, 1.9) }),
    ...cranes(view, size, mix(WHITE, cloud, 0.65)),
  ];
}

/** The clouds in front. They are always lower than the garden: they hide no piece. */
export function inFrontOf(view: View, { cloud }: Mood): Card[] {
  const { width, height } = view;
  const back = backdropOf(atlas.sky, view);
  const size = Math.max(width, height * 0.62);
  const low = Math.min(width, height * 0.66);
  const count = Math.ceil((width / low) * 4);
  const clouds = Array.from({ length: count }, (_, index) =>
    back.one(index % 2 ? 'bankA' : 'bankB', {
      at: (index + 0.2 * Math.sin(index * 5)) / count,
      turns: 2,
      around: 0,
      speed: 5 + (index % 2),
      foot: height * 1.045,
      height: low * (index % 2 ? 0.25 : 0.2) * (1 + 0.15 * Math.sin(index * 2.3)),
      tint: cloud,
      alpha: 0.98,
      isFlipped: index % 4 > 1,
    }),
  );
  const mist = { around: size * 2.4, tint: cloud };
  return [
    ...clouds,
    ...back.mist('mistB', { ...mist, at: 0.15, speed: 9, top: height * 0.915, half: low * 0.3, alpha: 0.72 }),
    ...back.mist('mistA', { ...mist, at: 0.7, speed: 8, top: height * 0.94, half: low * 0.26, alpha: 0.66 }),
  ];
}

/** Five cranes in a V. */
function cranes({ width, height, time }: View, size: number, tint: Color): Card[] {
  const flown = (time * 9) % (width + 500);
  return Array.from({ length: 5 }, (_, index) => {
    const wing = size * (0.05 - index * 0.003);
    const row = (index + 1) >> 1;
    const side = index % 2 ? 1 : -1;
    return {
      from: 'atlas' as const,
      x: width + 60 - flown + row * wing * 1.1 + (index % 2) * wing * 0.3,
      y: height * 0.2 + side * row * wing * 0.5 + Math.sin(time * 1.3 + index) * 3,
      width: wing * 1.22,
      height: wing * (0.9 + 0.12 * Math.sin(time * 4.5 + index * 1.1)),
      box: atlas.pictures.crane.slice(0, 4),
      tint,
      alpha: 0.95,
      paint: 'own' as const,
    };
  });
}
