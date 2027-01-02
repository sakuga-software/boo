import { hex, mergedTone, type Color } from '../../skins';
import { pick } from '../../world/city';
import type { Face } from '../../world/mark';
import { noise, type Family } from '../../world/shape';
import type { Body } from '../../world/world';
import { beam, posts, sheet } from '../engine/facade';
import type { BaseLook, Craft, TopJob, WallJob } from '../engine/house';
import { MODE } from '../engine/mode';
import { LAYER, mix, mul, Pen, type P3 } from '../engine/pen';
import { edges, lamp, rail, scaffold, stilts, window, worksite, type SiteColors } from '../engine/props';
import { normalOf, onFace, picture, slab, type SignLook } from '../engine/walls';
import { atlas, BONE, CANDLE, GLOW, INK, IRON, SLATE, TINT, WISP, type HauntedPen, type Sprite } from './look';
import { crookedChimney, hat, mansard } from './roofs';

// A pull request as a part of a black manor. Its walls are dark, and its state is in its light: the windows, and an
// ectoplasm that flows from its ledges. A merged piece has no light: it has webs and ivy.

type Style = 'boards' | 'panels' | 'crypt';
const STYLES: Record<Family, readonly Style[]> = {
  branch: ['panels', 'boards'],
  hook: ['boards', 'crypt'],
  twist: ['panels'],
  brick: ['crypt'],
  slab: ['crypt', 'boards'],
  comb: ['panels', 'crypt'],
  free: ['boards', 'panels'],
};

/** Two narrow windows go side by side. */
const WINDOWS: readonly (Sprite | undefined)[] = [
  'gothic',
  'rose',
  'lancet',
  'gothic',
  'lancet',
  'boarded',
  'gothic',
  'green',
  'rose',
  undefined,
];
const WIDTHS: Partial<Record<Sprite, number>> = { door: 0.64, rose: 0.72, lancet: 0.34, gothic: 0.54, boarded: 0.56 };

const SIGN = { paper: [1, 0.95, 0.8], arm: IRON } as const;
const SIGNS: Record<'needs' | 'ready', SignLook> = {
  needs: { ...SIGN, frame: hex('#5E0F18'), ink: hex('#C4160F'), light: [1, 0.24, 0.16] },
  ready: { ...SIGN, frame: hex('#1E4A22'), ink: hex('#17681C'), light: [0.5, 1, 0.35] },
};
/** A draft is a skeleton: its scaffold is of bones, and its cloths are shrouds. */
const SITE: SiteColors = { post: BONE, floor: mul(BONE, 0.62), cloth: [0.9, 0.9, 0.84] };

interface Look extends BaseLook {
  style: Style;
  glow: Color;
}
type Job = WallJob<Sprite, Look>;
type Top = TopJob<Sprite, Look>;

function lookOf({ seed, kind, pace, family }: Body): Look {
  const isDraft = kind === 'draft';
  const light = 1 + (noise(seed, 3) - 0.5) * 0.18 + { fast: 0.06, slow: -0.14, none: 0 }[pace ?? 'none'];
  const tint = mul(kind === 'merged' ? mergedTone(TINT.merged, seed) : TINT[kind], light);
  return {
    tint,
    boards: mul(tint, 0.8),
    tile: mix(mul(tint, 0.9), SLATE, 0.5),
    wood: INK,
    glow: GLOW[kind],
    style: isDraft ? 'boards' : pick(STYLES[family], seed, 61),
    isDraft,
    isLit: kind !== 'merged' && pace !== 'slow',
  };
}

const roofLookOf = ({ tile, glow, isLit }: Look, phase: number) => ({ tile, glow, isLit, phase });

export const craft: Craft<Sprite, Look> = {
  newPen: () => new Pen(atlas.pictures),
  lookOf,
  signs: SIGNS,
  overhang: 0.14,
  roofHeight: () => 1.15,
  flatPart: ({ family }) => (family === 'slab' ? 0.45 : 0.16),
  roof,
  deck,
  surface,
  eave(job) {
    const { look, body } = job;
    beam(job, [0.9, 1.01], { out: 0.13, color: INK, sides: 'tblr', layer: LAYER.plain });
    if (look.isLit) ooze(job, body.seed);
    else if (noise(body.seed, job.order, 55) < 0.6) web(job);
  },
  opening,
  scaffold: ({ pen, face, phase, left, right, body, order }) =>
    scaffold(pen, face, { phase, hasCloth: noise(body.seed, order, 64) < 0.6, left, right }, SITE),
  worksite: (pen, tops, seed) => worksite(pen, tops, seed, SITE),
  stilts: (pen, cells, around) => stilts(pen, cells, around, mix(INK, SLATE, 0.5)),
};

/** What flows from a ledge. Its color is the one of the state. */
function ooze({ pen, face, look, order }: Omit<Job, 'hasEave' | 'isFront'>, seed: number): void {
  const count = 7;
  const out = 0.14;
  const at = (right: number, up: number) => onFace(face, right, up, out);
  const paint = { color: look.glow, glow: 1, normal: normalOf(face) };
  const wide = 1 / count;
  for (let index = 0; index < count; index++) {
    const middle = (index + 0.5) * wide;
    const long = 0.03 + 0.2 * noise(seed, order, index, 56) ** 2.2;
    const low = 0.95 - long;
    const half = wide * 0.27;
    pen.poly(
      [at(index * wide, 0.95), at((index + 1) * wide, 0.95), at((index + 1) * wide, 0.985), at(index * wide, 0.985)],
      paint,
    );
    // A drop: round at its end, and wide at its head.
    const points = Array.from({ length: 7 }, (_, step): P3 => {
      const angle = Math.PI + (step * Math.PI) / 6;
      return at(middle + Math.cos(angle) * half, low + Math.sin(angle) * half);
    });
    pen.poly(points, paint);
    pen.poly([points[0]!, points[6]!, at(middle + wide * 0.48, 0.955), at(middle - wide * 0.48, 0.955)], paint);
  }
}

/** A web in the corner of a wall where nobody lives. */
function web({ pen, face, order }: Omit<Job, 'hasEave' | 'isFront'>): void {
  const isRight = order % 2 === 0;
  const color = hex('#A9A5B4');
  const at = (far: number, angle: number): P3 => {
    const [a, b] = [Math.cos(angle) * far, Math.sin(angle) * far];
    return onFace(face, isRight ? 1 - a : a, 0.9 - b, 0.03 + a * 0.1);
  };
  const rays = [0, 0.4, 0.8, 1.2, Math.PI / 2];
  for (const angle of rays) pen.bar(at(0, angle), at(0.46, angle), 0.009, color);
  for (const far of [0.14, 0.26, 0.4])
    rays.slice(1).forEach((angle, index) => pen.bar(at(far, rays[index]!), at(far, angle), 0.008, color));
}

function surface(job: Omit<Job, 'hasEave' | 'isFront'>): void {
  const { look, isOwn, face, body, order } = job;
  const { style, tint } = look;
  const [x, y, z] = face.cell;
  if (style === 'boards') sheet(job, [0, 1], look.isDraft ? mul(tint, 1.15) : tint, LAYER.boards, 0.62);
  else if (style === 'panels') sheet(job, [0, 1], mul(tint, 1.05), LAYER.lattice, 0.68);
  // The stones have a dark color of their own, so they need more of the one of the state.
  else sheet(job, [0, 1], mul(tint, 2.5), LAYER.stone, 0.7);
  if (style !== 'crypt') posts(job, { wide: 0.05, own: 0, out: 0.005, color: INK, layer: LAYER.plain });
  if (!isOwn(x, y - 1, z)) beam(job, [0, 0.05], { out: 0.03, color: INK, sides: 't', layer: LAYER.plain });
  if (style !== 'boards' || look.isDraft) return;
  // Some boards are gone: the night shows behind them.
  for (let index = 0; index < 2; index++) {
    if (noise(body.seed, order, index, 57) > 0.4) continue;
    const [left, low] = [0.08 + noise(order, index, 58) * 0.5, index ? 0.1 : 0.84];
    slab(job.pen, face, {
      across: [left, left + 0.34],
      up: [low, low + 0.06],
      out: [-0.05, -0.044],
      color: mul(INK, 0.5),
      layer: LAYER.plain,
      sides: '',
    });
  }
}

function opening(job: Job): void {
  const { pen, face, body, around, look, isOwn, order, phase, hasEave, isFront, once } = job;
  const { seed, kind, pace } = body;
  const { glow } = look;
  const [x, y, z] = face.cell;
  const [dx, , dz] = normalOf(face);
  const chance = (salt: number) => noise(seed, order, salt);
  const isDoor = y === 0 && chance(65) < 0.5;
  let name = isDoor ? 'door' : pick(WINDOWS, seed, order, 66);
  // The balcony needs a free wall under it.
  if (name === 'green' && (isFront || around.used(x + dx, y - 1, z + dz))) name = 'gothic';
  if (!name) {
    if (look.isLit) hang(job, 0.5);
    else ivy(job, 0.5);
    return;
  }
  const isOn = look.isLit && chance(68) > 0.16;
  const isBusy = kind === 'progress' && pace !== 'slow';
  const shared = {
    width: WIDTHS[name] ?? 0.56,
    maxHeight: isDoor ? 0.86 : 0.76,
    ...(isDoor && { low: 0 }),
    isOn,
    tint: name === 'green' ? mix(glow, [1, 1, 1], 0.3) : glow,
    light: mul(glow, 0.45),
    phase,
  };
  if (name === 'lancet') for (const right of [0.28, 0.72]) window(pen, face, { name, ...shared, right });
  else window(pen, face, { name, ...shared, hasWorker: isBusy && name !== 'boarded' && chance(69) < 0.85 });
  if (!isOn && name !== 'boarded' && !isDoor && chance(59) < 0.5) eyes(pen, face, phase);
  if (isFront) return;
  if (!look.isLit && chance(74) < 0.5) ivy(job, order % 2 ? 0.16 : 0.84);
  else if (hasEave && chance(71) < 0.16) hang(job, chance(72) < 0.5 ? 0.1 : 0.9);
  if (look.isLit && isOwn(x, y - 1, z) && chance(73) < 0.14 && once('boo'))
    // A small ghost looks at what happens.
    pen.card('booMask', onFace(face, 0.86, 0.2, 0.34), 0.62, { mode: MODE.float, upright: 0.2, phase, nearer: 0.2 });
}

/** Two eyes behind a dark window. */
function eyes(pen: HauntedPen, face: Face, phase: number): void {
  const color: Color = [1.7, 1.4, 0.3];
  for (const side of [-1, 1]) {
    const middle = 0.5 + side * 0.07;
    const at = (a: number, b: number) => onFace(face, middle + a * side, 0.5 + b, 0.03);
    const points = [at(-0.04, -0.012), at(0.02, -0.03), at(0.045, 0.02), at(-0.02, 0.018)];
    pen.poly(side > 0 ? points : points.reverse(), { color, glow: 1.2, normal: normalOf(face) });
  }
  pen.halo(onFace(face, 0.5, 0.5, 0.06), 0.24, [1, 0.8, 0.2], 0.4, phase);
}

const hang = ({ pen, face, phase, look }: Job, right: number) =>
  lamp(pen, face, {
    right,
    phase,
    size: 0.5,
    tint: mix(look.glow, [1, 1, 1], 0.35),
    ...(look.isLit && { glow: look.glow }),
  });

function ivy({ pen, face, phase }: Job, right: number): void {
  const height = 0.8;
  picture(pen, face, 'ivy', {
    width: height * pen.ratioOf('ivy'),
    height,
    low: 0.2,
    right,
    glow: 0,
    phase,
    tint: [0.3, 0.34, 0.32],
  });
}

function roof({ pen, box, look, cells, room, roll, body, hides }: Top): void {
  const [cx, cz] = [(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2];
  const style = roofLookOf(look, roll * 6);
  if (cells.length === 1 && room >= 2 && roll > 0.34 && !hides(-0.05, room >= 3 ? 2.4 : 1.5)) {
    const tip = hat(pen, [cx, box.y, cz], room, mul(look.tint, 1.05), roll > 0.6 ? 0.42 : -0.34, style);
    if (roll > 0.84) pen.card('raven', [tip[0], tip[1] + 0.12, tip[2]], 0.36, { sway: 0.02, phase: roll });
    return;
  }
  const height = Math.min(room - 0.85, 0.92);
  mansard(pen, box, height, style);
  const [halfX, halfZ] = [(box.x1 - box.x0) / 2, (box.z1 - box.z0) / 2];
  const isHigh = room >= 3 && !hides(-0.2, 1.9);
  if (isHigh && cells.length > 1 && roll < 0.7)
    crookedChimney(pen, [cx + halfX * 0.3, box.y + height - 0.1, cz + halfZ * 0.25], 0.8, style);
  else if (isHigh)
    pen.card(body.seed % 2 ? 'gargoyle' : 'raven', [cx, box.y + height - 0.05, cz], body.seed % 2 ? 0.7 : 0.42, {
      phase: roll,
    });
}

const LOW = ['candles', 'cat', 'pumpkins', 'graves', 'raven'] as const;
const HIGH = ['gargoyle', 'candles', 'tree', 'pumpkins', 'graves', 'gargoyle', 'tree'] as const;
const SIZES: Partial<Record<Sprite, number>> = {
  candles: 0.66,
  cat: 0.5,
  pumpkins: 0.5,
  graves: 0.56,
  raven: 0.42,
  gargoyle: 0.78,
};

function deck({ pen, box, look, body, around, cells, room, isBare }: Top): void {
  const { x0, x1, z0, z1, y } = box;
  const { seed } = body;
  pen.box(
    [x0 + 0.02, y, z0 + 0.02],
    [x1 - 0.02, y + 0.05, z1 - 0.02],
    mix([1, 0.95, 1.1], look.tint, 0.5),
    LAYER.timber,
    'b',
  );
  edges(cells, around.used, y, (from, to) => rail(pen, from, to, { color: IRON, height: 0.36, posts: 7, tip: IRON }));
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
    if (what === 'tree')
      return pen.card(seed % 2 ? 'deadA' : 'deadB', at, 1.3, { sway: 0.02, phase, tint: [0.5, 0.48, 0.55] });
    const isOn = look.isLit && (what === 'candles' || what === 'pumpkins');
    pen.card(what, at, SIZES[what] ?? 0.5, { phase, glow: isOn ? 0.4 : 0 });
    if (isOn) pen.halo([at[0], at[1] + 0.32, at[2]], 0.8, CANDLE, 0.45, phase);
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
      color: mul(SLATE, 1.2),
      isDouble: true,
    }),
  );
  pen.poly(
    line.map((_, index) => at(line.length - index, 0.16)),
    { color: mul(WISP, 0.5), glow: 0.5, normal: [0, 1, 0] },
  );
}
