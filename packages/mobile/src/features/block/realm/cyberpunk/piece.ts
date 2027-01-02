import { hex, mergedTone, type Color } from '../../skins';
import { pick } from '../../world/city';
import type { Face } from '../../world/mark';
import { noise, type Family } from '../../world/shape';
import type { Body, Kind } from '../../world/world';
import { beam, posts, sheet } from '../engine/facade';
import type { BaseLook, Craft, TopJob, WallJob } from '../engine/house';
import { MODE } from '../engine/mode';
import { LAYER, mix, mul, Pen, WHITE, type P3 } from '../engine/pen';
import { gusset } from '../engine/brackets';
import { edges, lamp, unfinished, wheel, window, worksite, type SiteColors } from '../engine/props';
import { gable } from '../engine/roofs';
import { normalOf, onFace, picture, slab, type SignLook } from '../engine/walls';
import { AMBER, atlas, CYAN, HAZARD, PALE_STEEL, PINK, STEEL, TINT, type CyberPen, type Sprite } from './look';

// A pull request as a part of a megablock: painted metal, neons on its edges, machines on its roofs.

type Style = 'panel' | 'ribbed' | 'vent';
const STYLES: Record<Family, readonly Style[]> = {
  branch: ['panel', 'vent'],
  hook: ['ribbed', 'panel'],
  twist: ['panel', 'ribbed'],
  brick: ['ribbed'],
  slab: ['panel'],
  comb: ['vent', 'ribbed'],
  free: ['panel', 'ribbed'],
};

const WINDOWS: readonly (Sprite | undefined)[] = [
  'blinds',
  'cooler',
  'port',
  'wide',
  'blinds',
  'neon',
  'strip',
  'plants',
  'cooler',
  'shut',
  'blinds',
  undefined,
  'wide',
];
const WIDTHS: Partial<Record<Sprite, number>> = {
  door: 0.8,
  wide: 0.92,
  port: 0.54,
  strip: 0.3,
  blinds: 0.72,
  cooler: 0.62,
};
const LIGHTS: Partial<Record<Sprite, Color>> = {
  door: CYAN,
  port: CYAN,
  strip: CYAN,
  neon: PINK,
  plants: [0.3, 1, 0.7],
};
/** The windows where the shadow of somebody goes by. */
const CLEAR: readonly Sprite[] = ['blinds', 'cooler', 'wide', 'neon', 'door'];

const SIGN = { paper: [0.96, 0.98, 1], arm: STEEL } as const;
const SIGNS: Record<'needs' | 'ready', SignLook> = {
  needs: { ...SIGN, frame: hex('#A3141E'), ink: hex('#D0121E'), light: [1, 0.25, 0.22] },
  ready: { ...SIGN, frame: hex('#1F6B45'), ink: hex('#0F7A3C'), light: [0.35, 1, 0.55] },
};
const SITE: SiteColors = { post: PALE_STEEL, floor: HAZARD, hole: mul(STEEL, 0.5), cloth: [0.8, 0.84, 0.92] };

interface Look extends BaseLook {
  style: Style;
  panel: Color;
  /** The neon of the piece: the color of its state, with more light. */
  neon: Color;
}
type Job = WallJob<Sprite, Look>;
type Top = TopJob<Sprite, Look>;

const NEONS: Record<Kind, Color> = {
  needs: [1.5, 0.3, 0.26],
  ready: [0.4, 1.5, 0.66],
  progress: [0.3, 0.9, 1.6],
  draft: [0.8, 0.8, 0.84],
  merged: [0.86, 0.5, 1.6],
};

function lookOf({ seed, kind, pace, family }: Body): Look {
  const isDraft = kind === 'draft';
  const light = 1 + (noise(seed, 3) - 0.5) * 0.16 + { fast: 0.06, slow: -0.14, none: 0 }[pace ?? 'none'];
  const tint = mul(kind === 'merged' ? mergedTone(TINT.merged, seed) : TINT[kind], light);
  return {
    tint,
    panel: mix(mul(tint, 1.04), WHITE, 0.06),
    boards: mul(tint, 0.86),
    tile: mix(mul(tint, 0.82), STEEL, 0.3),
    wood: STEEL,
    neon: NEONS[kind],
    style: isDraft ? 'ribbed' : pick(STYLES[family], seed, 61),
    isDraft,
    isLit: kind !== 'merged' && pace !== 'slow',
  };
}

const roofHeight = (half: number, room: number) => Math.min(room - 0.8, half * 0.62 + 0.1);

export const craft: Craft<Sprite, Look> = {
  newPen: () => new Pen(atlas.pictures),
  lookOf,
  signs: SIGNS,
  overhang: 0.08,
  roofHeight: (half) => half * 0.62 + 0.3,
  flatPart: () => 0.72,
  roof,
  deck,
  surface,
  eave(job) {
    const { look } = job;
    beam(job, [0.9, 1.01], { out: 0.1, color: mul(look.boards, 0.72), sides: 'tblr', layer: LAYER.plaster });
    tube(job, [0.865, 0.915], 0.115, look);
  },
  opening,
  site: (job) => unfinished(job, SITE),
  worksite: (pen, tops, seed) => worksite(pen, tops, seed, SITE),
  bracket(pen, face, { neon, isLit }) {
    for (const [from, to] of gusset(pen, face, { color: mix(STEEL, PALE_STEEL, 0.35), thick: 0.08 }))
      neonBar(pen, from, to, 0.035, neon, isLit);
  },
};

/** A line of neon across a wall. It is off for a piece where nobody is. */
function tube(
  { pen, face, left, right }: Pick<Job, 'pen' | 'face' | 'left' | 'right'>,
  [low, high]: readonly [number, number],
  out: number,
  { neon, isLit }: Look,
): void {
  const [from, to] = [left === 'out' ? -out : 0, right === 'out' ? 1 + out : 1];
  const at = (r: number, u: number) => onFace(face, r, u, out);
  pen.poly([at(from, low), at(to, low), at(to, high), at(from, high)], {
    color: isLit ? neon : mul(neon, 0.4),
    glow: isLit ? 1.2 : 0,
    normal: normalOf(face),
  });
}

function surface(job: Omit<Job, 'hasEave' | 'isFront'>): void {
  const { pen, look, isOwn, face, order, body } = job;
  const { style, wood } = look;
  const [x, y, z] = face.cell;
  if (style === 'panel') sheet(job, [0, 1], look.panel, LAYER.plaster, 0.6);
  else if (style === 'ribbed') sheet(job, [0, 1], look.isDraft ? look.tint : look.panel, LAYER.boards, 0.6);
  else {
    sheet(job, [0, 0.3], mul(look.panel, 0.92), LAYER.lattice, 0.8);
    sheet(job, [0.3, 1], look.panel, LAYER.plaster, 0.6);
    beam(job, [0.28, 0.33], { out: -0.01, color: wood, layer: LAYER.plain });
  }
  posts(job, { wide: 0.06, own: 0.02, out: 0.01, color: wood, layer: LAYER.plain });
  beam(job, [0.95, 1], { out: 0.015, color: wood, sides: 'b', layer: LAYER.plain });
  if (!isOwn(x, y - 1, z)) beam(job, [0, 0.07], { out: 0.03, color: wood, sides: 't', layer: LAYER.plain });
  if (look.isDraft || noise(body.seed, order, 52) > 0.3) return;
  // A pipe goes up the wall.
  const right = noise(body.seed, order, 53) < 0.5 ? 0.09 : 0.91;
  const color = mix(PALE_STEEL, look.tint, 0.3);
  pen.bar(onFace(face, right, 0, 0.02), onFace(face, right, 1, 0.02), 0.055, color);
  for (const up of [0.2, 0.7])
    slab(pen, face, {
      across: [right - 0.045, right + 0.045],
      up: [up, up + 0.05],
      out: [-0.05, 0.06],
      color: mul(color, 0.7),
      layer: LAYER.plain,
    });
}

function opening(job: Job): void {
  const { pen, face, body, around, look, isOwn, order, phase, hasEave, isFront, once } = job;
  const { seed, kind, pace } = body;
  const [x, y, z] = face.cell;
  const [dx, , dz] = normalOf(face);
  const chance = (salt: number) => noise(seed, order, salt);
  const isDoor = y === 0 && chance(65) < 0.5;
  const name = isDoor ? 'door' : pick(WINDOWS, seed, order, 66);
  if (name) {
    const isBusy = kind === 'progress' && pace !== 'slow';
    window(pen, face, {
      name,
      width: WIDTHS[name] ?? 0.6,
      maxHeight: isDoor ? 0.74 : 0.66,
      ...(isDoor && { low: 0.01 }),
      isOn: look.isLit && name !== 'shut' && chance(68) > 0.12,
      light: LIGHTS[name] ?? AMBER,
      hasWorker: isBusy && CLEAR.includes(name) && chance(69) < 0.8,
      phase,
    });
  } else if (!isFront) fan(pen, face, phase, look);
  if (isFront) return;
  const isFree = !around.used(x + dx, y - 1, z + dz);
  if (isOwn(x, y - 1, z) && isFree && chance(73) < 0.3 && once('board')) board(job);
  else if (hasEave && chance(71) < 0.16)
    lamp(pen, face, { right: 0.9, phase, size: 0.42, tint: [1, 0.94, 0.84], ...(look.isLit && { glow: AMBER }) });
  else if (chance(74) < 0.18) {
    const height = 0.44;
    picture(pen, face, 'cables', {
      width: height * pen.ratioOf('cables'),
      height,
      low: 0.5,
      right: 0.74,
      glow: 0,
      phase,
      tint: [0.26, 0.28, 0.36],
    });
  }
}

/** A fan behind a round hole. */
function fan(pen: CyberPen, face: Face, phase: number, { tint }: Look): void {
  slab(pen, face, {
    across: [0.24, 0.76],
    up: [0.26, 0.78],
    out: [-0.05, 0.03],
    color: mul(STEEL, 0.7),
    layer: LAYER.plain,
  });
  wheel(pen, onFace(face, 0.5, 0.52, 0.05), {
    normal: normalOf(face),
    count: 5,
    length: 0.23,
    wide: 0.1,
    speed: 0.9,
    phase,
    color: mix(PALE_STEEL, tint, 0.35),
    layer: LAYER.plain,
  });
}

/** A tall board of light beside a wall, with signs that say nothing. */
function board({ pen, face, body, look, phase, order }: Job): void {
  const right = order % 2 ? 0.12 : 0.88;
  const [near, far, low, high] = [0.06, 0.36, -0.7, 0.72];
  const color = body.seed % 2 ? CYAN : PINK;
  const light = look.isLit ? 1 : 0;
  for (const up of [low + 0.2, high - 0.2])
    pen.bar(onFace(face, right, up, -0.05), onFace(face, right, up, near), 0.04, STEEL);
  const at = (out: number, up: number, side = 0): P3 => onFace(face, right + side, up, out);
  const quad = (o0: number, u0: number, o1: number, u1: number, side: number, tint: Color, glow: number) => {
    const points = [at(o0, u0, side), at(o1, u0, side), at(o1, u1, side), at(o0, u1, side)];
    pen.poly(points, { color: tint, glow, isDouble: true });
  };
  for (const side of [-0.03, 0.03]) {
    quad(near, low, far, high, side, mul(STEEL, 0.55), 0);
    const out = side * 1.25;
    const thin = 0.022;
    quad(near, low, near + thin, high, out, color, 1.3 * light);
    quad(far - thin, low, far, high, out, color, 1.3 * light);
    for (let index = 0; index < 5; index++) {
      const up = high - 0.2 - index * 0.26;
      const tint = index % 2 ? color : ([1, 0.95, 0.8] as const);
      // Each sign has some strokes of its own.
      quad(near + 0.07, up, far - 0.07, up + 0.03, out, tint, 1.2 * light);
      quad(near + 0.13, up - 0.09, near + 0.16, up + 0.07, out, tint, 1.2 * light);
      if (noise(body.seed, index, 54) < 0.6) quad(near + 0.08, up - 0.1, far - 0.08, up - 0.07, out, tint, 1.2 * light);
    }
  }
  if (light) pen.halo(at((near + far) / 2, 0), 1.1, color, 0.5, phase);
}

function roof({ pen, box, look, cells, room, roll }: Top): void {
  const { tile, panel, isLit, neon } = look;
  const half = Math.min(box.x1 - box.x0, box.z1 - box.z0) / 2;
  const height = roofHeight(half, room);
  gable(pen, box, { tile, wall: panel, wallLayer: LAYER.plaster, trim: isLit ? neon : STEEL, height, flare: 0 });
  if (cells.length > 1 && roll > 0.85)
    antenna(pen, [(box.x0 + box.x1) / 2, box.y + height, (box.z0 + box.z1) / 2], 0.9, roll * 6);
}

const LOW = ['crates', 'vent', 'cat', 'planter', 'dish', 'vending'] as const;
const HIGH = ['mast', 'dish', 'vent', 'holo', 'crates', 'mast', 'cat', 'tank', 'vending'] as const;
const SIZES: Partial<Record<Sprite, number>> = {
  crates: 0.44,
  cat: 0.46,
  planter: 0.34,
  dish: 0.74,
  vending: 0.66,
  mast: 1.55,
};

function deck({ pen, box, look, body, around, cells, room, isBare }: Top): void {
  const { x0, x1, z0, z1, y } = box;
  const { seed } = body;
  const { isLit, neon } = look;
  pen.box(
    [x0 + 0.02, y, z0 + 0.02],
    [x1 - 0.02, y + 0.04, z1 - 0.02],
    mix([1.6, 1.6, 1.7], look.tint, 0.3),
    LAYER.timber,
    'b',
  );
  edges(cells, around.used, y, (from, to) => {
    const up = ([a, b, c]: P3, by: number): P3 => [a, b + by, c];
    for (const part of [0.02, 0.5, 0.98]) {
      const foot: P3 = [from[0] + (to[0] - from[0]) * part, y, from[2] + (to[2] - from[2]) * part];
      pen.bar(foot, up(foot, 0.28), 0.03, STEEL);
    }
    pen.bar(up(from, 0.15), up(to, 0.15), 0.022, STEEL);
    neonBar(pen, up(from, 0.29), up(to, 0.29), 0.06, neon, isLit);
  });
  if (isBare) return;
  const phase = noise(seed, 75) * 2 * Math.PI;
  if (cells.length >= 2 && around.isFirst('pad')) return landing(pen, [(x0 + x1) / 2, y + 0.045, (z0 + z1) / 2], phase);
  cells.forEach(([x, , z], index) => {
    if (index > 0 && noise(seed, index, 77) < 0.4) return;
    const what = pick(room >= 3 ? HIGH : LOW, seed, index, x, 78);
    const at: P3 = [x + 0.5, y + 0.04, z + 0.5];
    if (what === 'vent') return vent(pen, at, phase, isLit);
    if (what === 'tank') return tank(pen, at, look);
    if (what === 'holo') return hologram(pen, at, seed % 2 ? CYAN : PINK, phase);
    const isOn = isLit && what === 'vending';
    pen.card(what, at, SIZES[what] ?? 0.5, { phase, glow: isOn ? 0.5 : 0 });
    if (isOn) pen.halo([at[0], at[1] + 0.4, at[2]], 0.8, CYAN, 0.4, phase);
    if (what === 'mast') pen.halo([at[0], at[1] + 1.5, at[2]], 0.34, AMBER, 1.2, phase);
  });
}

function neonBar(pen: Pen, from: P3, to: P3, thick: number, color: Color, isLit: boolean): void {
  const along: P3 = [to[0] - from[0], 0, to[2] - from[2]];
  const length = Math.hypot(...along);
  const [sx, sz] = [(-along[2] / length) * (thick / 2), (along[0] / length) * (thick / 2)];
  const half = thick / 2;
  const at = ([x, y, z]: P3, side: number, up: number): P3 => [x + sx * side, y + half * up, z + sz * side];
  const look = { color: isLit ? color : mul(color, 0.4), glow: isLit ? 1.2 : 0, isDouble: true };
  for (const side of [-1, 1])
    pen.poly([at(from, side, -1), at(to, side, -1), at(to, side, 1), at(from, side, 1)], look);
  pen.poly([at(from, -1, 1), at(to, -1, 1), at(to, 1, 1), at(from, 1, 1)], { ...look, normal: [0, 1, 0] });
}

const antenna = (pen: CyberPen, at: P3, height: number, phase: number) => pen.card('mast', at, height, { phase });

/** A box with a fan on its top, and its steam. */
function vent(pen: CyberPen, [x, y, z]: P3, phase: number, isLit: boolean): void {
  pen.box([x - 0.26, y, z - 0.22], [x + 0.26, y + 0.34, z + 0.22], mul(PALE_STEEL, 1.1), LAYER.lattice, 'b', 1.4);
  pen.box([x - 0.29, y + 0.34, z - 0.25], [x + 0.29, y + 0.39, z + 0.25], STEEL, LAYER.plain);
  if (!isLit) return;
  for (let index = 0; index < 4; index++)
    pen.steam([x, y + 0.4, z], 0.3, 0.46, index / 4 + phase, 0.15, [0.9, 0.92, 1]);
}

/** A water tank on legs. */
function tank(pen: CyberPen, [x, y, z]: P3, { tint, neon, isLit }: Look): void {
  const count = 10;
  const at = (index: number, up: number, size = 0.3): P3 => {
    const angle = (index * 2 * Math.PI) / count;
    return [x + Math.cos(angle) * size, y + up, z + Math.sin(angle) * size];
  };
  for (const [a, b] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const)
    pen.bar([x + a * 0.2, y, z + b * 0.2], [x + a * 0.2, y + 0.3, z + b * 0.2], 0.05, STEEL);
  const color = mix(PALE_STEEL, tint, 0.5);
  for (let index = 0; index < count; index++) {
    pen.poly([at(index + 1, 0.28), at(index, 0.28), at(index, 0.84), at(index + 1, 0.84)], {
      color,
      layer: LAYER.boards,
      uv: [
        [0.2, 0],
        [0, 0],
        [0, 0.5],
        [0.2, 0.5],
      ],
    });
    pen.poly([at(index + 1, 0.84), at(index, 0.84), [x, y + 1, z]], { color: mul(color, 1.15) });
    neonBar(pen, at(index, 0.62, 0.31), at(index + 1, 0.62, 0.31), 0.045, neon, isLit);
  }
}

/** A picture of light over a small machine. */
function hologram(pen: CyberPen, [x, y, z]: P3, color: Color, phase: number): void {
  pen.box([x - 0.2, y, z - 0.2], [x + 0.2, y + 0.14, z + 0.2], STEEL, LAYER.timber, 'b', 1.5);
  pen.card('whale', [x, y + 0.72, z], 0.44, {
    mode: MODE.float,
    from: 'middle',
    upright: 0.3,
    phase,
    tint: mix(WHITE, color, 0.6),
    glow: 0.5,
  });
  pen.halo([x, y + 0.6, z], 0.8, color, 0.28, phase);
}

/** A place where a car lands, and the car. Boo sleeps on it. */
function landing(pen: CyberPen, [x, y, z]: P3, phase: number): void {
  const count = 16;
  const ring = (index: number, size: number): P3 => {
    const angle = (index * 2 * Math.PI) / count;
    return [x + Math.cos(angle) * size, y + 0.01, z + Math.sin(angle) * size];
  };
  for (let index = 0; index < count; index++)
    pen.poly([ring(index + 1, 0.4), ring(index, 0.4), ring(index, 0.46), ring(index + 1, 0.46)], {
      color: HAZARD,
      glow: 0.8,
      normal: [0, 1, 0],
    });
  pen.card('car', [x, y + 0.16, z], 0.44, { mode: MODE.float, upright: 0.5, phase, nearer: 0.1 });
  pen.card('booSleep', [x + 0.05, y + 0.56, z], 0.5, { mode: MODE.float, upright: 0.5, phase, nearer: 0.2 });
  pen.halo([x, y + 0.12, z], 0.9, CYAN, 0.7, phase);
}
