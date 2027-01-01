import type { Family } from './shape';

// A skin dresses the building. It has one picture with its walls, its windows and its objects (`assets/skins`), and the
// rules below say where each one goes. It moves no piece, and the walls keep the color of the state.

export const SKINS = ['plain', 'haunted', 'medieval', 'japan', 'cyberpunk'] as const;
export type Skin = (typeof SKINS)[number];
export type Theme = Exclude<Skin, 'plain'>;

/** The parts of the picture of a skin. Each skin has all of them. */
export const SPRITES = [
  'wallA',
  'wallB',
  'roof',
  'wallC',
  'window',
  'opening',
  'round',
  'door',
  'shutters',
  'double',
  'balcony',
  'banner',
  'special',
  'tree',
  'group',
  'small',
  'flying',
  'mast',
  'ghost',
  'lamp',
  'animal',
  'hanging',
] as const;
export type Sprite = (typeof SPRITES)[number];
export type Wall = 'wallA' | 'wallB' | 'wallC';

export type Roof = 'flat' | 'gable' | 'hip' | 'spire' | 'battlement';

export type Color = readonly [r: number, g: number, b: number];

export interface Look {
  walls: Partial<Record<Family, Wall>> & { other: Wall };
  roofs: Partial<Record<Family, readonly Roof[]>> & { other: readonly Roof[] };
  /** What a wall can have. `undefined` is an empty wall. */
  openings: readonly (Sprite | undefined)[];
  /** What a flat roof can have. */
  objects: readonly (Sprite | undefined)[];
  /** The height of a spire and of a gable, in cells. */
  spire: number;
  gable: number;
  /** How far a roof goes over the walls. */
  eaves: number;
  /** The corners of a roof go up. */
  curved: boolean;
  /** The color of the roofs, mixed with the color of the piece. */
  roof: Color;
  /** The island under the building: its top and its rock. */
  ground: Color;
  rock: Color;
  /** The color of the thin parts: posts, floors of balconies. */
  trim: Color;
  /** The light that the walls get from the sky. */
  light: Color;
  /** The light of the windows and of the lamps. */
  glow: Color;
  lamp: Color;
  /** The flying objects are in the air. Without it, they are on a roof. */
  isFree: boolean;
}

const color = (hex: string): Color => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
};

export const LOOKS: Record<Theme, Look> = {
  haunted: {
    walls: { branch: 'wallA', hook: 'wallB', brick: 'wallC', comb: 'wallC', free: 'wallB', other: 'wallA' },
    roofs: {
      branch: ['spire'],
      hook: ['gable'],
      twist: ['spire', 'gable'],
      brick: ['battlement'],
      slab: ['flat'],
      comb: ['gable', 'spire'],
      other: ['gable', 'flat'],
    },
    openings: [
      'window',
      'opening',
      'window',
      'round',
      'shutters',
      'double',
      undefined,
      'balcony',
      'special',
      undefined,
    ],
    objects: ['tree', 'group', 'small', 'animal', 'mast', undefined],
    spire: 2.1,
    gable: 0.85,
    eaves: 0.12,
    curved: true,
    roof: color('#3D3350'),
    ground: color('#4A4358'),
    rock: color('#3A3347'),
    trim: color('#2C2438'),
    light: [0.94, 0.92, 1.06],
    glow: [1, 0.66, 0.22],
    lamp: [0.35, 0.9, 0.75],
    isFree: true,
  },
  medieval: {
    walls: {
      branch: 'wallA',
      hook: 'wallB',
      twist: 'wallB',
      slab: 'wallC',
      comb: 'wallA',
      free: 'wallB',
      other: 'wallA',
    },
    roofs: {
      branch: ['battlement', 'spire'],
      hook: ['gable'],
      twist: ['gable', 'hip'],
      brick: ['battlement'],
      slab: ['flat'],
      comb: ['spire', 'battlement'],
      other: ['gable', 'flat'],
    },
    openings: [
      'window',
      'shutters',
      'window',
      'opening',
      'double',
      'balcony',
      undefined,
      'round',
      'special',
      undefined,
    ],
    objects: ['tree', 'group', 'small', 'animal', 'mast', undefined],
    spire: 1.5,
    gable: 0.62,
    eaves: 0.14,
    curved: false,
    roof: color('#B5673F'),
    ground: color('#8C8455'),
    rock: color('#83705B'),
    trim: color('#6B4A30'),
    light: [1.06, 1.01, 0.93],
    glow: [1, 0.72, 0.3],
    lamp: [1, 0.6, 0.2],
    isFree: true,
  },
  japan: {
    walls: {
      branch: 'wallA',
      hook: 'wallB',
      twist: 'wallA',
      brick: 'wallC',
      comb: 'wallC',
      free: 'wallB',
      other: 'wallA',
    },
    roofs: {
      branch: ['hip'],
      hook: ['gable'],
      twist: ['hip', 'gable'],
      brick: ['flat'],
      slab: ['flat'],
      comb: ['hip'],
      other: ['hip', 'flat'],
    },
    openings: [
      'window',
      'opening',
      'shutters',
      'balcony',
      'double',
      'window',
      'round',
      undefined,
      'special',
      undefined,
    ],
    objects: ['tree', 'tree', 'group', 'small', 'animal', 'mast', 'flying'],
    spire: 1.2,
    gable: 0.5,
    eaves: 0.24,
    curved: true,
    roof: color('#3F4C5E'),
    ground: color('#7C7768'),
    rock: color('#6C645C'),
    trim: color('#5A3B28'),
    light: [1.05, 0.99, 0.98],
    glow: [1, 0.76, 0.4],
    lamp: [1, 0.78, 0.45],
    isFree: false,
  },
  cyberpunk: {
    walls: { branch: 'wallA', hook: 'wallB', twist: 'wallA', brick: 'wallC', slab: 'wallB', other: 'wallA' },
    roofs: { other: ['flat'], comb: ['battlement', 'flat'], branch: ['flat', 'spire'] },
    openings: ['window', 'double', 'shutters', 'opening', 'balcony', 'round', 'double', undefined, 'special', 'window'],
    objects: ['mast', 'group', 'tree', 'small', 'lamp', 'animal', 'mast'],
    spire: 2.4,
    gable: 0.4,
    eaves: 0.05,
    curved: false,
    roof: color('#3A3F55'),
    ground: color('#3B3E52'),
    rock: color('#2C2E40'),
    trim: color('#262838'),
    light: [0.93, 0.94, 1.08],
    glow: [1, 0.35, 0.85],
    lamp: [0.95, 0.3, 0.9],
    isFree: true,
  },
};

/** The size of each object, in cells: its height, or its width when it is wide. */
export const SIZES: Record<Exclude<Sprite, Wall | 'roof'>, number> = {
  window: 0.74,
  opening: 0.7,
  round: 0.66,
  door: 0.9,
  shutters: 0.7,
  double: 0.6,
  balcony: 0.98,
  banner: 1.3,
  special: 0.66,
  tree: 2.5,
  group: 0.75,
  small: 0.5,
  flying: 1.5,
  mast: 1.7,
  ghost: 1,
  lamp: 1.15,
  animal: 0.5,
  hanging: 1,
};
