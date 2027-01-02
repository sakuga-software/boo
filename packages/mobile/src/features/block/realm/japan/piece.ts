import { pick } from '../../world/city';
import { keyOf, noise, type Cell, type Family } from '../../world/shape';
import { hex, mergedTone, type Color } from '../../skins';
import type { Face } from '../../world/mark';
import type { Body, Kind } from '../../world/world';
import type { BaseLook, Craft, WallJob } from '../engine/house';
import { corners, LAYER, mix, mul, Pen, WHITE } from '../engine/pen';
import { normalOf, onFace, openness, picture, rightOf, slab, WALL, type SignLook } from '../engine/walls';
import { banner, lamp, scaffold, stilts, worksite, type SiteColors } from '../engine/props';
import { balcony, noren, terrace } from './details';
import {
  atlas,
  BAMBOO,
  LAMP,
  LANTERN,
  RAW_WOOD,
  SLATE,
  TINT,
  WOOD,
  type JapanPen,
  type Leaves,
  type Sprite,
} from './look';
import { eave, pagoda, roof } from './roofs';

// A pull request as a part of the Japanese building. Its walls and its roofs keep the color of its state.

type Style = 'plaster' | 'boards' | 'lattice';

const STYLES: Record<Family, readonly Style[]> = {
  branch: ['plaster', 'plaster', 'lattice'],
  hook: ['boards', 'plaster'],
  twist: ['plaster', 'lattice'],
  brick: ['boards'],
  slab: ['plaster'],
  comb: ['lattice', 'boards'],
  free: ['plaster', 'boards'],
};

/** What a wall can have. `undefined` is an empty wall. */
const WOODEN: readonly (Sprite | undefined)[] = [
  'koshi',
  'shoji',
  'shut',
  'blind',
  'star',
  'koshi',
  undefined,
  'moon',
  undefined,
];
const PLASTERED: readonly (Sprite | undefined)[] = [
  'shoji',
  'moon',
  'wide',
  'blind',
  'flower',
  'shoji',
  'star',
  'koshi',
  'wide',
  undefined,
  undefined,
];
/** The width of an opening, in cells. */
const WIDTHS: Partial<Record<Sprite, number>> = { door: 0.86, wide: 0.84, star: 0.34, moon: 0.58, flower: 0.66 };
/** The openings with paper: a shadow shows through them. */
const PAPERS: readonly Sprite[] = ['shoji', 'wide', 'door', 'flower', 'moon'];

const SIGN = { paper: [1, 0.95, 0.82], arm: WOOD } as const;
const SIGNS: Record<'needs' | 'ready', SignLook> = {
  needs: { ...SIGN, frame: hex('#8E1F14'), ink: hex('#C4200F'), light: [1, 0.42, 0.25] },
  ready: { ...SIGN, frame: hex('#2F5A2A'), ink: hex('#1F6B22'), light: [0.7, 1, 0.5] },
};

/** The glow of a window with its light off: the chip still shows its paper. */
const DIM = 0.02;
const OVERHANG = 0.32;

interface Look extends BaseLook {
  plaster: Color;
  style: Style;
}

function lookOf({ seed, kind, pace, family }: Body): Look {
  const isDraft = kind === 'draft';
  const light = 1 + (noise(seed, 3) - 0.5) * 0.16 + { fast: 0.06, slow: -0.14, none: 0 }[pace ?? 'none'];
  const tint = mul(kind === 'merged' ? mergedTone(TINT.merged, seed) : TINT[kind], light);
  return {
    tint,
    plaster: mix(mul(tint, 1.08), WHITE, 0.08),
    boards: mul(tint, 0.86),
    tile: mix(mul(tint, 0.98), SLATE, isDraft ? 0.5 : 0.12),
    wood: isDraft ? RAW_WOOD : WOOD,
    style: isDraft ? 'boards' : pick(STYLES[family], seed, 61),
    isDraft,
    isLit: kind !== 'merged' && pace !== 'slow',
  };
}

const SITE: SiteColors = { post: BAMBOO, floor: hex('#A98A5C'), cloth: [0.8, 0.78, 0.74] };

/** A lamp under a roof. It is red only for a piece that needs the person. */
function lantern(pen: JapanPen, face: Face, right: number, kind: Kind, phase: number, isLit: boolean): void {
  let tint = LANTERN;
  if (kind === 'needs') tint = [1, 0.36, 0.24];
  else if (kind === 'ready') tint = [0.86, 1, 0.7];
  const light: Color = kind === 'needs' ? [1, 0.25, 0.12] : LAMP;
  lamp(pen, face, { right, phase, tint, ...(isLit && { glow: light }) });
}

type Job = WallJob<Sprite, Look>;

export const craftOf = (leaves: Leaves): Craft<Sprite, Look> => ({
  newPen: () => new Pen(atlas.pictures),
  lookOf,
  signs: SIGNS,
  overhang: OVERHANG,
  roofHeight: (half) => 0.95 * (half + OVERHANG) + 0.12,
  flatPart: ({ family }) => (family === 'slab' || family === 'brick' ? 0.7 : 0.2),
  deck: ({ pen, box, look, body, around, cells, room, isBare }) =>
    terrace(pen, box, { ...look, leaves, seed: body.seed, kind: body.kind, room, cells, around, isBare }),
  roof({ pen, box, look: { tile, tint, wood, isLit }, cells, room, roll, hides }) {
    const isSmall = cells.length === 1;
    if (isSmall && room >= 4 && roll > 0.45 && !hides(-0.15, 3)) pagoda(pen, box, { tile, wall: tint, wood, isLit });
    else roof(pen, box, { tile, wall: tint, kind: isSmall ? 'point' : 'ridge', room });
  },
  surface,
  eave: ({ pen, face, left, right, look }) => eave(pen, face, left, right, look.tile, look.wood),
  opening,
  scaffold: ({ pen, face, phase, left, right, body }) =>
    scaffold(pen, face, { phase, hasCloth: noise(body.seed, keyOf(...face.cell), 64) < 0.4, left, right }, SITE),
  worksite: (pen, tops, seed) => worksite(pen, tops, seed, SITE),
  stilts: (pen, cells, around, { wood }) => stilts(pen, cells, around, mix(wood, [0.5, 0.36, 0.26], 0.35)),
});

/** The wall itself, with its frame of posts and beams. */
function surface({ pen, face, around, look, isOwn, left, right }: Omit<Job, 'hasEave' | 'isFront'>): void {
  const [x, y, z] = face.cell;
  const { wood, style, isDraft } = look;
  const across = [left === 'in' ? WALL : 0, right === 'in' ? 1 - WALL : 1] as const;
  const way = rightOf(face);
  const rise = Math.min(1.06, 0.9 + y * 0.02);
  const light = (isRight: boolean, isUp: boolean) => {
    const beside: Cell = isRight ? way : [-way[0], 0, -way[2]];
    return openness(around.used, face.cell, normalOf(face), beside, [0, isUp ? 1 : -1, 0]) * rise;
  };
  const part = (low: number, high: number, color: Color, layer: number, size: number) =>
    pen.poly(
      corners(across[0], low, across[1], high).map(([r, u]) => onFace(face, r, u, WALL)),
      {
        color,
        layer,
        uv: corners(across[0], low, across[1], high).map(([r, u]) => [(r + x + z) * size, -(u + y) * size] as const),
        shade: [light(false, low > 0), light(true, low > 0), light(true, true), light(false, true)],
      },
    );
  const beam = (low: number, high: number, out: number, sides: string, color = wood) =>
    slab(pen, face, { across, up: [low, high], out: [WALL, out], color, sides });
  if (style === 'plaster') {
    part(0, 0.3, look.boards, LAYER.boards, 0.5);
    part(0.3, 1, look.plaster, LAYER.plaster, 0.5);
    beam(0.28, 0.33, -0.015, 'tb');
  } else if (style === 'lattice') {
    part(0, 0.62, mul(look.boards, 1.1), LAYER.lattice, 1);
    part(0.62, 1, look.plaster, LAYER.plaster, 0.5);
    beam(0.6, 0.65, -0.01, 'tb');
  } else part(0, 1, isDraft ? look.tint : mul(look.tint, 0.95), LAYER.boards, 0.55);

  for (const [beside, isRight] of [
    [left, false],
    [right, true],
  ] as const) {
    if (beside === 'in') continue;
    const [wide, out] = beside === 'own' ? [0.028, -0.015] : [0.07, 0.005];
    slab(pen, face, {
      across: isRight ? [1 - wide, 1] : [0, wide],
      up: [0, 1],
      out: [WALL, out],
      color: wood,
      sides: 'lr',
    });
  }
  if (!isOwn(x, y - 1, z)) beam(0, 0.06, 0.015, 't', mul(wood, 0.8));
  beam(0.93, 1, 0.01, 'b');
}

/** A window or a door, its light, and what hangs on the wall. */
function opening(job: Job): void {
  const { pen, face, body, around, look, isOwn, order, phase, hasEave, isFront, once } = job;
  const { seed, kind, pace } = body;
  const [x, y, z] = face.cell;
  const [dx, , dz] = normalOf(face);
  const { wood, tint, isLit } = look;
  const chance = (salt: number) => noise(seed, order, salt);
  const isDoor = y === 0 && chance(65) < 0.5;
  const name = isDoor ? 'door' : pick(look.style === 'boards' ? WOODEN : PLASTERED, seed, order, 66);
  if (!name) {
    if (!isOwn(x, y + 1, z) && chance(67) < 0.7) lantern(pen, face, 0.5, kind, phase, isLit);
    return;
  }
  const ratio = pen.ratioOf(name);
  const height = Math.min(isDoor ? 0.84 : 0.6, (WIDTHS[name] ?? 0.6) / ratio);
  const width = height * ratio;
  const low = isDoor ? 0.02 : 0.52 - height / 2;
  const isShut = name === 'shut';
  const isOn = isLit && !isShut && chance(68) > 0.14;
  const view = {
    width,
    height,
    low,
    phase,
    glow: isOn ? 1 : DIM,
    tint: isOn || isShut ? WHITE : ([0.62, 0.64, 0.74] as const),
  };
  if (name !== 'moon')
    slab(pen, face, {
      across: [0.5 - width / 2, 0.5 + width / 2],
      up: [low + 0.01, low + height - 0.01],
      out: [WALL, 0.01],
      color: mul(wood, 0.9),
    });
  if (name === 'star') for (const right of [0.27, 0.73]) picture(pen, face, name, { ...view, right });
  else {
    const isBusy = kind === 'progress' && pace !== 'slow';
    picture(pen, face, name, { ...view, hasWorker: isBusy && PAPERS.includes(name) && chance(69) < 0.8 });
  }
  if (isOn) pen.halo(onFace(face, 0.5, 0.45, 0.14), 0.85, [1, 0.62, 0.26], 0.2, phase);

  const isFree = !isFront && name !== 'flower' && name !== 'moon' && !around.used(x + dx, y - 1, z + dz);
  if (isDoor) noren(pen, face, tint, phase, width);
  else if (isFree && chance(70) < 0.2) balcony(pen, face, wood, tint);
  if (hasEave && chance(71) < 0.34) lantern(pen, face, chance(72) < 0.5 ? 0.12 : 0.88, kind, phase, isLit);
  else if (isOwn(x, y - 1, z) && !isFront && chance(73) < 0.16 && once('banner')) banner(pen, face, tint, phase, WOOD);
}
