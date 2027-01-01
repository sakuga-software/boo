import { hex, type Color } from '../../skins';
import { pick } from '../../world/city';
import { noise, type Family } from '../../world/shape';
import type { Body, Kind } from '../../world/world';
import { beam, posts, sheet, skirt } from '../engine/facade';
import type { BaseLook, Craft, TopJob, WallJob } from '../engine/house';
import { MODE } from '../engine/mode';
import { LAYER, mix, mul, Pen, WHITE, type P3 } from '../engine/pen';
import { edges, lamp, rail, scaffold, stilts, window, worksite, type SiteColors } from '../engine/props';
import { cone, gable, plate } from '../engine/roofs';
import { normalOf, onFace, picture, slab, type SignLook } from '../engine/walls';
import { atlas, BONE, CANDLE, IRON, PALE_WOOD, SLATE, TINT, WISP, WOOD, type HauntedPen, type Sprite } from './look';

// A pull request as a part of a Victorian manor: boards, panels, steep roofs, and somebody with a candle.

type Style = 'boards' | 'panels' | 'plaster';
const STYLES: Record<Family, readonly Style[]> = {
  branch: ['plaster', 'panels'],
  hook: ['boards', 'panels'],
  twist: ['panels', 'plaster'],
  brick: ['boards'],
  slab: ['boards', 'plaster'],
  comb: ['panels'],
  free: ['plaster', 'boards'],
};

const WINDOWS: readonly (Sprite | undefined)[] = [
  'gothic',
  'sash',
  'rose',
  'lancet',
  'gothic',
  'wide',
  'boarded',
  'sash',
  'gothic',
  'shut',
  'green',
  'wide',
  undefined,
];
const WIDTHS: Partial<Record<Sprite, number>> = { door: 0.66, wide: 0.9, rose: 0.62, lancet: 0.32, gothic: 0.5 };
/** The windows where the shadow of somebody goes by. */
const CURTAINS: readonly Sprite[] = ['gothic', 'sash', 'wide', 'rose'];

const SIGN = { paper: [1, 0.94, 0.8], arm: IRON } as const;
const SIGNS: Record<'needs' | 'ready', SignLook> = {
  needs: { ...SIGN, frame: hex('#7E1620'), ink: hex('#C4200F'), light: [1, 0.36, 0.22] },
  ready: { ...SIGN, frame: hex('#2C5530'), ink: hex('#1F6B22'), light: [0.66, 1, 0.5] },
};
const SITE: SiteColors = { post: PALE_WOOD, floor: hex('#7A6660'), cloth: [0.86, 0.85, 0.9] };

interface Look extends BaseLook {
  style: Style;
  plaster: Color;
}
type Job = WallJob<Sprite, Look>;
type Top = TopJob<Sprite, Look>;

function lookOf({ seed, kind, pace, family }: Body): Look {
  const isDraft = kind === 'draft';
  const light = 1 + (noise(seed, 3) - 0.5) * 0.16 + { fast: 0.06, slow: -0.14, none: 0 }[pace ?? 'none'];
  const tint = mul(TINT[kind], light);
  return {
    tint,
    plaster: mix(mul(tint, 1.06), WHITE, 0.06),
    boards: mul(tint, 0.9),
    tile: mix(mul(tint, 0.86), SLATE, isDraft ? 0.5 : 0.24),
    wood: isDraft ? PALE_WOOD : WOOD,
    style: isDraft ? 'boards' : pick(STYLES[family], seed, 61),
    isDraft,
    isLit: kind !== 'merged' && pace !== 'slow',
  };
}

const lightOf = (kind: Kind): Color => (kind === 'needs' ? [1, 0.25, 0.14] : CANDLE);

const spireHeight = (room: number) => Math.min(room - 0.55, 1.9);
const gableHeight = (half: number, room: number) => Math.min(room - 0.75, half * 1.5 + 0.1);

export const craft: Craft<Sprite, Look> = {
  newPen: () => new Pen(atlas.pictures),
  lookOf,
  signs: SIGNS,
  overhang: 0.2,
  roofHeight: (half) => half * 1.5 + 0.5,
  flatPart: ({ family }) => (family === 'slab' ? 0.5 : 0.14),
  roof,
  deck,
  surface,
  eave: (job) => skirt(job, { out: 0.2, drop: 0.2, color: job.look.tile, trim: mul(job.look.tile, 0.45) }),
  opening,
  scaffold: ({ pen, face, phase, left, right, body, order }) =>
    scaffold(pen, face, { phase, hasCloth: noise(body.seed, order, 64) < 0.5, left, right }, SITE),
  worksite: (pen, tops, seed) => worksite(pen, tops, seed, SITE),
  stilts: (pen, cells, used, { wood }) => stilts(pen, cells, used, mix(wood, SLATE, 0.3)),
};

function surface(job: Omit<Job, 'hasEave' | 'isFront'>): void {
  const { look, isOwn, face } = job;
  const { style, wood } = look;
  const [x, y, z] = face.cell;
  if (style === 'boards') sheet(job, [0, 1], look.isDraft ? look.tint : mul(look.tint, 0.96), LAYER.boards, 0.5);
  else if (style === 'panels') {
    sheet(job, [0, 0.36], mul(look.boards, 1.05), LAYER.lattice, 0.72);
    sheet(job, [0.36, 1], look.plaster, LAYER.plaster, 0.5);
    beam(job, [0.34, 0.39], { out: -0.01, color: wood });
  } else {
    sheet(job, [0, 0.3], look.boards, LAYER.boards, 0.5);
    sheet(job, [0.3, 1], look.plaster, LAYER.plaster, 0.5);
    beam(job, [0.28, 0.33], { out: -0.015, color: wood });
  }
  posts(job, { wide: 0.085, own: 0.03, out: 0.015, color: wood });
  if (!isOwn(x, y - 1, z)) beam(job, [0, 0.07], { out: 0.025, color: mul(wood, 0.8), sides: 't' });
  beam(job, [0.92, 1], { out: 0.02, color: wood, sides: 'b' });
  if (look.isDraft || isOwn(x, y + 1, z)) return;
  // The small brackets under the roof, as on the old wooden houses.
  for (const right of [0.2, 0.4, 0.6, 0.8])
    slab(job.pen, face, {
      across: [right - 0.025, right + 0.025],
      up: [0.8, 0.93],
      out: [-0.05, 0.09],
      color: wood,
      sides: 'blr',
    });
}

function opening(job: Job): void {
  const { pen, face, body, around, look, isOwn, order, phase, hasEave, isFront, once } = job;
  const { seed, kind, pace } = body;
  const [x, y, z] = face.cell;
  const [dx, , dz] = normalOf(face);
  const chance = (salt: number) => noise(seed, order, salt);
  const isDoor = y === 0 && chance(65) < 0.5;
  let name = isDoor ? 'door' : pick(WINDOWS, seed, order, 66);
  // Two pictures need a free wall under them: a balcony, and an old window that nobody opens.
  if (name === 'green' && (isFront || around.used(x + dx, y - 1, z + dz))) name = 'gothic';
  if (!name) {
    if (!isOwn(x, y + 1, z)) hang(job, 0.5);
    return;
  }
  const isOn = look.isLit && name !== 'shut' && chance(68) > 0.14;
  const isBusy = kind === 'progress' && pace !== 'slow';
  window(pen, face, {
    name,
    width: WIDTHS[name] ?? 0.56,
    maxHeight: isDoor ? 0.86 : 0.7,
    ...(isDoor && { low: 0 }),
    isOn,
    light: name === 'green' ? WISP : [1, 0.6, 0.24],
    hasWorker: isBusy && CURTAINS.includes(name) && chance(69) < 0.8,
    phase,
  });
  if (hasEave && chance(71) < 0.3) hang(job, chance(72) < 0.5 ? 0.1 : 0.9);
  else if (chance(74) < 0.2 && !isFront) ivy(job);
  if (isOwn(x, y - 1, z) && !isFront && chance(73) < 0.12 && once('boo'))
    // A small ghost looks at what happens.
    pen.card('booMask', onFace(face, 0.86, 0.2, 0.34), 0.62, { mode: MODE.float, upright: 0.2, phase, nearer: 0.2 });
}

const hang = ({ pen, face, body, phase, look }: Job, right: number) =>
  lamp(pen, face, {
    right,
    phase,
    size: 0.5,
    tint: body.kind === 'needs' ? [1, 0.5, 0.4] : [1, 0.86, 0.62],
    ...(look.isLit && { glow: lightOf(body.kind) }),
  });

function ivy({ pen, face, phase, order }: Job): void {
  const height = 0.62;
  picture(pen, face, 'ivy', {
    width: height * pen.ratioOf('ivy'),
    height,
    low: 0.38,
    right: order % 2 ? 0.2 : 0.8,
    glow: 0,
    phase,
    tint: [0.4, 0.52, 0.34],
  });
}

function roof(job: Top): void {
  const { pen, box, look, cells, room, roll, body } = job;
  const { tile, tint, wood, isLit } = look;
  const [cx, cz] = [(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2];
  const half = Math.min(box.x1 - box.x0, box.z1 - box.z0) / 2;
  const phase = roll * 6;
  if (cells.length === 1 && roll > 0.3) {
    const height = job.hides(-0.1, 2) ? gableHeight(half, room) : spireHeight(room);
    const isRound = roll > 0.66;
    const tip = cone(pen, [cx, box.y, cz], {
      tile,
      sides: isRound ? 8 : 4,
      height,
      radius: half * (isRound ? 1.16 : Math.SQRT2),
      flare: 0.5,
      lean: isRound ? 0.2 : 0,
      trim: IRON,
    });
    if (roll > 0.85) pen.card('raven', [tip[0], tip[1] + 0.12, tip[2]], 0.34, { sway: 0.02, phase });
    return;
  }
  const height = gableHeight(half, room);
  gable(pen, box, {
    tile,
    wall: mix(tint, WHITE, 0.08),
    wallLayer: LAYER.boards,
    trim: wood,
    height,
    flare: 0.34,
    dress: (at, size, isAlongX, end) =>
      size > 0.55 &&
      plate(pen, 'rose', at, Math.min(0.5, size * 0.5), { isAlongX, end, glow: isLit ? 1 : 0.02, phase }),
  });
  spikes(pen, box, height);
  if (roll < 0.55 && cells.length > 1)
    chimney(pen, [cx + half * 0.5, box.y + height * 0.45, cz + half * 0.45], height * 0.55 + 0.36, tint, isLit, phase);
  else if (body.seed % 3 === 0) pen.card('raven', [cx, box.y + height + 0.05, cz], 0.36, { sway: 0.02, phase });
}

/** The iron points along the top of a roof. */
function spikes(pen: HauntedPen, { x0, x1, z0, z1, y }: Top['box'], height: number): void {
  const alongX = x1 - x0 >= z1 - z0;
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const length = (alongX ? x1 - x0 : z1 - z0) / 2;
  const count = Math.round(length * 5);
  for (let index = 0; index <= count; index++) {
    const along = -length + (2 * length * index) / count;
    const at: P3 = alongX ? [cx + along, y + height, cz] : [cx, y + height, cz + along];
    const high = index === 0 || index === count ? 0.34 : 0.15;
    pen.bar(at, [at[0], at[1] + high, at[2]], index % count ? 0.022 : 0.035, IRON);
  }
}

function chimney(pen: HauntedPen, [x, y, z]: P3, height: number, tint: Color, isLit: boolean, phase: number): void {
  const wide = 0.12;
  pen.box(
    [x - wide, y, z - wide],
    [x + wide, y + height, z + wide],
    mix([1.2, 1.1, 1.3], tint, 0.25),
    LAYER.stone,
    'b',
    1.2,
  );
  pen.box(
    [x - wide - 0.03, y + height, z - wide - 0.03],
    [x + wide + 0.03, y + height + 0.05, z + wide + 0.03],
    IRON,
    LAYER.plain,
  );
  if (!isLit) return;
  for (let index = 0; index < 4; index++)
    pen.steam([x, y + height + 0.05, z], 0.26, 0.5, index / 4 + phase, 0.13, [0.72, 0.8, 0.76]);
}

const LOW = ['candles', 'cat', 'pumpkins', 'mushrooms', 'raven'] as const;
const HIGH = ['gargoyle', 'candles', 'cat', 'pumpkins', 'mushrooms', 'gargoyle', 'tree'] as const;
const SIZES: Partial<Record<Sprite, number>> = {
  candles: 0.66,
  cat: 0.5,
  pumpkins: 0.46,
  mushrooms: 0.5,
  raven: 0.4,
  gargoyle: 0.74,
};

function deck({ pen, box, look, body, around, cells, room, isBare }: Top): void {
  const { x0, x1, z0, z1, y } = box;
  const { seed } = body;
  pen.box(
    [x0 + 0.02, y, z0 + 0.02],
    [x1 - 0.02, y + 0.05, z1 - 0.02],
    mix([1.5, 1.4, 1.5], look.tint, 0.35),
    LAYER.timber,
    'b',
  );
  edges(cells, around.used, y, (from, to) => rail(pen, from, to, { color: IRON, height: 0.3, posts: 6, tip: IRON }));
  if (isBare) return;
  const phase = noise(seed, 75) * 2 * Math.PI;
  if (cells.length >= 2 && around.isFirst('sleep')) {
    const at: P3 = [(x0 + x1) / 2, y + 0.05, (z0 + z1) / 2];
    coffin(pen, at);
    pen.card('booSleep', [at[0], at[1] + 0.2, at[2]], 0.66, { mode: MODE.float, upright: 0.4, phase });
    return;
  }
  cells.forEach(([x, , z], index) => {
    if (index > 0 && noise(seed, index, 77) < 0.45) return;
    const what = pick(room >= 3 ? HIGH : LOW, seed, index, x, 78);
    const at: P3 = [x + 0.5, y + 0.05, z + 0.5];
    if (what === 'tree') return pen.card('deadB', at, 1.2, { sway: 0.02, phase });
    const isLamp = what === 'candles' || what === 'pumpkins';
    const isOn = look.isLit && (isLamp || what === 'mushrooms');
    pen.card(what, at, SIZES[what] ?? 0.5, { phase, glow: isOn ? 0.4 : 0 });
    if (isOn) pen.halo([at[0], at[1] + 0.32, at[2]], 0.8, isLamp ? CANDLE : [0.3, 0.9, 0.8], 0.45, phase);
  });
}

function coffin(pen: HauntedPen, [x, y, z]: P3): void {
  const line = [
    [-0.46, 0.13],
    [-0.16, 0.23],
    [0.46, 0.12],
    [0.46, -0.12],
    [-0.16, -0.23],
    [-0.46, -0.13],
  ] as const;
  const at = (index: number, up: number): P3 => {
    const [along, side] = line[index % line.length]!;
    return [x + along, y + up, z + side];
  };
  line.forEach((_, index) =>
    pen.poly([at(index, 0), at(index + 1, 0), at(index + 1, 0.18), at(index, 0.18)], {
      color: [1.6, 1.4, 1.5],
      layer: LAYER.timber,
      isDouble: true,
      uv: [
        [0, 0],
        [0.4, 0],
        [0.4, 0.18],
        [0, 0.18],
      ],
    }),
  );
  pen.poly(
    line.map((_, index) => at(line.length - index, 0.16)),
    { color: mul(BONE, 0.8), normal: [0, 1, 0] },
  );
}
