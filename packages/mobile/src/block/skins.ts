import { noise, type Family } from './shape';

// The skins dress the pieces: a roof where nothing is above, windows on the walls, posts under a floor that hangs.
// They change no place and no color: the color always tells the state of the pull request.

export const SKINS = ['plain', 'town', 'castle', 'concrete'] as const;
export type Skin = (typeof SKINS)[number];

export type Roof = 'flat' | 'gable' | 'shed' | 'spire' | 'parapet' | 'merlon' | 'tank' | 'tree';
export type Opening =
  | 'none'
  | 'window'
  | 'shutter'
  | 'awning'
  | 'arch'
  | 'slit'
  | 'ribbon'
  | 'grid'
  | 'round'
  | 'scaffold';

/** The point of a detail on a wall: from -0.5 to 0.5, to the right and up. */
type Spot = readonly [u: number, v: number];

/** A part of an opening. `tone`: the light of the wall, times this. `glass` has its own light when somebody works. */
export interface Panel {
  tone: number | 'glass';
  spots: readonly Spot[];
}

interface Look {
  roofs: Partial<Record<Family, readonly Roof[]>> & { other: readonly Roof[] };
  openings: Partial<Record<Family, readonly Opening[]>> & { other: readonly Opening[] };
  /** Posts under a floor that hangs. */
  posts: boolean;
}

const LOOKS: Record<Exclude<Skin, 'plain'>, Look> = {
  town: {
    roofs: {
      hook: ['shed', 'gable'],
      twist: ['gable', 'tree'],
      brick: ['tank', 'parapet'],
      slab: ['tree', 'parapet'],
      free: ['gable', 'parapet'],
      other: ['gable'],
    },
    openings: {
      hook: ['awning', 'window'],
      twist: ['shutter', 'round'],
      brick: ['grid', 'none'],
      slab: ['awning', 'window'],
      comb: ['window', 'grid'],
      other: ['window', 'shutter', 'window', 'none'],
    },
    posts: true,
  },
  castle: {
    roofs: {
      branch: ['spire'],
      twist: ['spire', 'merlon'],
      comb: ['gable'],
      slab: ['merlon', 'tree'],
      other: ['merlon'],
    },
    openings: { branch: ['arch', 'slit'], slab: ['arch', 'none'], twist: ['round', 'slit'], other: ['slit', 'none'] },
    posts: false,
  },
  concrete: {
    roofs: { brick: ['tank'], comb: ['shed'], slab: ['tree'], other: ['parapet'] },
    openings: { brick: ['none', 'grid'], twist: ['grid'], comb: ['grid', 'ribbon'], other: ['ribbon'] },
    posts: true,
  },
};

const pick = <T>(list: readonly T[], ...seeds: number[]): T => list[Math.floor(noise(...seeds) * list.length)]!;

export const hasPosts = (skin: Skin) => skin !== 'plain' && LOOKS[skin].posts;

export function roofOf(skin: Skin, { family, seed }: { family: Family; seed: number }): Roof {
  if (skin === 'plain') return 'flat';
  const { roofs } = LOOKS[skin];
  return pick(roofs[family] ?? roofs.other, seed, 21);
}

/** The opening of a wall. A draft is a building site.  `place` tells one wall of the piece from another one. */
export function openingOf(
  skin: Skin,
  { kind, family, seed }: { kind: string; family: Family; seed: number },
  place: number,
): Opening {
  if (skin === 'plain') return 'none';
  if (kind === 'draft') return 'scaffold';
  const { openings } = LOOKS[skin];
  return pick(openings[family] ?? openings.other, seed, 22, place);
}

const box = (left: number, low: number, right: number, high: number): Spot[] => [
  [left, low],
  [right, low],
  [right, high],
  [left, high],
];

const round = (v: number, radius: number, from = 0, to = 8): Spot[] =>
  Array.from({ length: to - from + 1 }, (_, index) => {
    const angle = ((from + index) * Math.PI) / 4;
    return [Math.cos(angle) * radius, v + Math.sin(angle) * radius];
  });

const arch = (radius: number, low: number, high: number): Spot[] => [
  [-radius, low],
  [radius, low],
  ...round(high, radius, 0, 4),
];

const FRAME = 1.28;
const DARK = 0.5;

export const PANELS: Record<Opening, readonly Panel[]> = {
  none: [],
  window: [
    { tone: FRAME, spots: box(-0.24, -0.22, 0.24, 0.26) },
    { tone: 'glass', spots: box(-0.18, -0.15, -0.02, 0.2) },
    { tone: 'glass', spots: box(0.02, -0.15, 0.18, 0.2) },
  ],
  shutter: [
    { tone: DARK * 1.3, spots: box(-0.34, -0.18, -0.16, 0.24) },
    { tone: DARK * 1.3, spots: box(0.16, -0.18, 0.34, 0.24) },
    { tone: 'glass', spots: box(-0.13, -0.18, 0.13, 0.24) },
  ],
  awning: [
    { tone: 'glass', spots: box(-0.34, -0.36, 0.34, 0.12) },
    ...[-0.38, -0.19, 0, 0.19].map((left, index) => ({
      tone: index % 2 === 0 ? 1.55 : 0.8,
      spots: [
        [left, 0.06],
        [left + 0.19, 0.06],
        [left * 0.84 + 0.16, 0.3],
        [left * 0.84, 0.3],
      ] as Spot[],
    })),
  ],
  arch: [
    { tone: FRAME, spots: arch(0.24, -0.42, 0.06) },
    { tone: 'glass', spots: arch(0.17, -0.42, 0.06) },
  ],
  slit: [{ tone: 'glass', spots: box(-0.06, -0.2, 0.06, 0.24) }],
  ribbon: [{ tone: 'glass', spots: box(-0.5, -0.06, 0.5, 0.22) }],
  grid: [-0.3, 0.04].flatMap((left) =>
    [-0.28, 0.06].map((low): Panel => ({ tone: 'glass', spots: box(left, low, left + 0.26, low + 0.24) })),
  ),
  scaffold: [
    { tone: 0.62, spots: box(-0.5, 0.3, 0.5, 0.37) },
    {
      tone: 0.62,
      spots: [
        [-0.38, -0.4],
        [-0.3, -0.4],
        [0.38, 0.3],
        [0.3, 0.3],
      ],
    },
    {
      tone: 0.62,
      spots: [
        [0.3, -0.4],
        [0.38, -0.4],
        [-0.3, 0.3],
        [-0.38, 0.3],
      ],
    },
  ],
  round: [
    { tone: FRAME, spots: round(0.02, 0.25) },
    { tone: 'glass', spots: round(0.02, 0.17) },
  ],
};

/** The light of the glass: somebody works there, or not. */
export const GLASS = { on: 1.72, off: 0.42 };

type Point3 = readonly [x: number, y: number, z: number];

/** The flat parts of a solid in a cell, from (0, 0, 0) to (1, 1, 1). `tone`: as for a panel. */
export interface Solid {
  tone: number;
  parts: readonly (readonly Point3[])[];
  /** A point inside, for a solid that has not all its sides. */
  core?: Point3;
}

const CORE: Point3 = [0.5, 0.2, 0.5];

const block = ([x0, y0, z0]: Point3, [x1, y1, z1]: Point3, tone = 1): Solid => ({
  tone,
  parts: [
    [
      [x0, y1, z0],
      [x1, y1, z0],
      [x1, y1, z1],
      [x0, y1, z1],
    ],
    [
      [x0, y0, z0],
      [x1, y0, z0],
      [x1, y1, z0],
      [x0, y1, z0],
    ],
    [
      [x0, y0, z1],
      [x1, y0, z1],
      [x1, y1, z1],
      [x0, y1, z1],
    ],
    [
      [x0, y0, z0],
      [x0, y0, z1],
      [x0, y1, z1],
      [x0, y1, z0],
    ],
    [
      [x1, y0, z0],
      [x1, y0, z1],
      [x1, y1, z1],
      [x1, y1, z0],
    ],
  ],
});

/** A roof or a tank with many sides: `bottom` and `top` are the radius at each end. */
function turned(low: number, high: number, bottom: number, top: number, count: number, tone: number): Solid {
  const at = (index: number, radius: number, y: number): Point3 => {
    const angle = ((index + 0.5) * 2 * Math.PI) / count;
    return [0.5 + Math.cos(angle) * radius, y, 0.5 + Math.sin(angle) * radius];
  };
  const ring = (radius: number, y: number) => Array.from({ length: count }, (_, index) => at(index, radius, y));
  const sides = Array.from({ length: count }, (_, index) => [
    at(index, bottom, low),
    at(index + 1, bottom, low),
    ...(top > 0 ? [at(index + 1, top, high)] : []),
    at(index, top, high),
  ]);
  return { tone, parts: top > 0 ? [...sides, ring(top, high)] : sides };
}

/** For each side of a cell, `true` if the roof goes on in the next cell: -x, +x, -z, +z. */
export type Joins = readonly [boolean, boolean, boolean, boolean];

const ROOF = 0.66;

/** The solids of a roof on one cell. `isMain`: the cell of the piece that has its tower, its tank or its tree. */
export function roofSolids(roof: Roof, joins: Joins, isMain: boolean): readonly Solid[] {
  const key = `${roof}${joins.join()}${isMain}`;
  const known = ROOFS.get(key) ?? makeRoof(roof, joins, isMain);
  ROOFS.set(key, known);
  return known;
}

/** There are few different roofs, and a frame needs many of them. */
const ROOFS = new Map<string, readonly Solid[]>();

function makeRoof(roof: Roof, joins: Joins, isMain: boolean): Solid[] {
  const [left, right, back, front] = joins;
  if (roof === 'gable') {
    const alongX = left || right || !(back || front);
    const turn = ([a, y, b]: Point3): Point3 => (alongX ? [a, y, b] : [b, y, a]);
    const [from, to] = alongX ? [left, right] : [back, front];
    const [start, end, high] = [from ? 0 : 0.04, to ? 1 : 0.96, 0.52];
    const slopes = [0, 1].map((b) =>
      [
        [start, 0, b],
        [end, 0, b],
        [end, high, 0.5],
        [start, high, 0.5],
      ].map((point) => turn(point as unknown as Point3)),
    );
    const ends = [from ? [] : [start], to ? [] : [end]].flat();
    const walls = ends.map((a) =>
      [
        [a, 0, 0.06],
        [a, 0, 0.94],
        [a, high - 0.05, 0.5],
      ].map((point) => turn(point as unknown as Point3)),
    );
    return [
      { tone: ROOF, parts: slopes, core: CORE },
      ...(walls.length > 0 ? [{ tone: 1.1, parts: walls, core: CORE }] : []),
    ];
  }
  if (roof === 'shed')
    return [
      {
        core: CORE,
        tone: ROOF,
        parts: [
          [
            [0, 0.5, 0],
            [1, 0.5, 0],
            [1, 0.08, 1],
            [0, 0.08, 1],
          ],
        ],
      },
      {
        core: CORE,
        tone: 1,
        parts: [
          [
            [0, 0, 0],
            [1, 0, 0],
            [1, 0.5, 0],
            [0, 0.5, 0],
          ],
          [
            [0, 0, 1],
            [1, 0, 1],
            [1, 0.08, 1],
            [0, 0.08, 1],
          ],
          ...(left
            ? []
            : [
                [
                  [0, 0, 0],
                  [0, 0, 1],
                  [0, 0.08, 1],
                  [0, 0.5, 0],
                ] as const,
              ]),
          ...(right
            ? []
            : [
                [
                  [1, 0, 0],
                  [1, 0, 1],
                  [1, 0.08, 1],
                  [1, 0.5, 0],
                ] as const,
              ]),
        ],
      },
    ];
  if (roof === 'spire' && isMain) return [turned(0, 0.22, 0.44, 0.44, 8, 1.1), turned(0.22, 1, 0.5, 0, 8, ROOF)];
  if (roof === 'merlon' || roof === 'spire') {
    const size = 0.22;
    const spots = [0, 0.5 - size / 2, 1 - size];
    return spots.flatMap((x, i) =>
      spots
        .filter((_, j) => (i === 0 && !left) || (i === 2 && !right) || (j === 0 && !back) || (j === 2 && !front))
        .map((z) => block([x, 0, z], [x + size, 0.24, z + size], 1.05)),
    );
  }
  if (roof === 'flat') return [];
  const [thin, high] = [0.1, 0.16];
  const edge = [
    ...(left ? [] : [block([0, 0, 0], [thin, high, 1])]),
    ...(back ? [] : [block([0, 0, 0], [1, high, thin])]),
    ...(right ? [] : [block([1 - thin, 0, 0], [1, high, 1])]),
    ...(front ? [] : [block([0, 0, 1 - thin], [1, high, 1])]),
  ];
  if (roof === 'tank' && isMain) return [turned(0.12, 0.62, 0.32, 0.32, 8, 0.95), turned(0.62, 0.8, 0.36, 0, 8, ROOF)];
  return edge;
}

/** The round parts of a tree: the place of the middle, and the radius. */
export const LEAVES: readonly { at: Point3; radius: number; tone: number }[] = [
  { at: [0.2, 0.78, 0.4], radius: 0.4, tone: 0.85 },
  { at: [0.84, 0.72, 0.6], radius: 0.38, tone: 1.02 },
  { at: [0.5, 1.12, 0.46], radius: 0.44, tone: 1.3 },
];

/** A post of the height of a cell. */
export const postAt = (at: number): Solid => block([at, 0, at], [at + 0.1, 1, at + 0.1], 0.8);
