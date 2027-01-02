import { hex, mergedTone, type Color } from '../../skins';
import { pick } from '../../world/city';
import { noise, type Family } from '../../world/shape';
import type { Body, Kind } from '../../world/world';
import { beam, posts, sheet, skirt } from '../engine/facade';
import type { BaseLook, Craft, TopJob, WallJob } from '../engine/house';
import { MODE } from '../engine/mode';
import { LAYER, mix, mul, Pen, WHITE, type P3 } from '../engine/pen';
import { curvedBracket, steppedBracket } from '../engine/brackets';
import { banner, edges, flag, lamp, unfinished, window, worksite, type SiteColors } from '../engine/props';
import { cone, drum, gable, plate } from '../engine/roofs';
import { normalOf, onFace, slab, type SignLook } from '../engine/walls';
import { atlas, CLAY, FIRE, GOLD, IRON, LIMESTONE, OAK, RAW_OAK, TINT, type MedievalPen, type Sprite } from './look';

// A pull request as a part of a castle town: cut stones, oak frames, clay tiles, towers and battlements.

type Style = 'stone' | 'frame' | 'boards';
const STYLES: Record<Family, readonly Style[]> = {
  branch: ['frame', 'stone'],
  hook: ['frame', 'boards'],
  twist: ['stone', 'frame'],
  brick: ['stone'],
  slab: ['stone', 'frame'],
  comb: ['frame'],
  free: ['frame', 'stone'],
};

const WINDOWS: Record<Style, readonly (Sprite | undefined)[]> = {
  stone: ['arch', 'cross', 'slit', 'wide', 'arch', 'rose', undefined, 'slit', 'cross', undefined],
  frame: ['open', 'flower', 'cross', 'open', 'wide', 'flower', 'shut', undefined],
  boards: ['open', 'shut', 'cross', 'flower', undefined],
};
const WIDTHS: Partial<Record<Sprite, number>> = {
  door: 0.74,
  wide: 0.92,
  rose: 0.56,
  slit: 0.34,
  open: 0.78,
  arch: 0.5,
};
/** The windows where the shadow of somebody goes by. */
const CLEAR: readonly Sprite[] = ['arch', 'cross', 'wide', 'open', 'flower'];

const SIGN = { paper: [1, 0.96, 0.84], arm: IRON } as const;
const SIGNS: Record<'needs' | 'ready', SignLook> = {
  needs: { ...SIGN, frame: hex('#94261A'), ink: hex('#C4200F'), light: [1, 0.42, 0.25] },
  ready: { ...SIGN, frame: hex('#3A6A2E'), ink: hex('#1F6B22'), light: [0.7, 1, 0.5] },
};
const SITE: SiteColors = { post: RAW_OAK, floor: hex('#A07C50'), hole: hex('#3B2B20'), cloth: [0.92, 0.88, 0.78] };

interface Look extends BaseLook {
  style: Style;
  plaster: Color;
}
type Job = WallJob<Sprite, Look>;
type Top = TopJob<Sprite, Look>;

function lookOf({ seed, kind, pace, family }: Body): Look {
  const isDraft = kind === 'draft';
  const light = 1 + (noise(seed, 3) - 0.5) * 0.14 + { fast: 0.06, slow: -0.14, none: 0 }[pace ?? 'none'];
  const tint = mul(kind === 'merged' ? mergedTone(TINT.merged, seed) : TINT[kind], light);
  return {
    tint,
    plaster: mix(mul(tint, 1.1), WHITE, 0.14),
    boards: mul(tint, 0.9),
    tile: mix(mul(tint, 0.94), CLAY, isDraft ? 0.4 : 0.1),
    wood: isDraft ? mul(RAW_OAK, 1.35) : OAK,
    style: isDraft ? 'boards' : pick(STYLES[family], seed, 61),
    isDraft,
    isLit: kind !== 'merged' && pace !== 'slow',
  };
}

const gableHeight = (half: number, room: number) => Math.min(room - 0.75, half * 1.2 + 0.1);

export const craft: Craft<Sprite, Look> = {
  newPen: () => new Pen(atlas.pictures),
  lookOf,
  signs: SIGNS,
  overhang: 0.22,
  roofHeight: (half) => half * 1.2 + 0.4,
  flatPart: ({ family }) => (family === 'slab' || family === 'brick' ? 0.62 : 0.24),
  roof,
  deck,
  surface,
  eave(job) {
    const { look } = job;
    if (look.style !== 'stone')
      return skirt(job, { out: 0.2, drop: 0.17, color: look.tile, trim: mul(look.tile, 0.5) });
    // A wall of stones has a cornice on small blocks, and no tile.
    const color = mul(look.plaster, 0.96);
    beam(job, [0.9, 1.01], { out: 0.1, color, sides: 'tblr', layer: LAYER.lattice });
    for (const right of [0.14, 0.38, 0.62, 0.86])
      slab(job.pen, job.face, {
        across: [right - 0.05, right + 0.05],
        up: [0.79, 0.9],
        out: [-0.05, 0.07],
        color: mul(color, 0.88),
        layer: LAYER.plaster,
        sides: 'blr',
      });
  },
  opening,
  site: (job) => unfinished(job, SITE),
  worksite: (pen, tops, seed) => worksite(pen, tops, seed, SITE),
  bracket: (pen, face, { style, plaster, wood }) =>
    style === 'stone'
      ? steppedBracket(pen, face, { color: mul(plaster, 0.9), wide: 0.2, steps: 3, layer: LAYER.plaster })
      : curvedBracket(pen, face, { color: wood, thick: 0.1 }),
};

function surface(job: Omit<Job, 'hasEave' | 'isFront'>): void {
  const { pen, look, isOwn, face, order } = job;
  const { style, wood } = look;
  const [x, y, z] = face.cell;
  if (style === 'stone') {
    sheet(job, [0, 1], look.plaster, LAYER.lattice, 0.9);
    // The large stones of a corner.
    posts(job, { wide: 0.1, own: 0, out: 0, color: mul(look.plaster, 1.1), layer: LAYER.plaster });
    if (!isOwn(x, y - 1, z))
      beam(job, [0, 0.1], { out: 0.03, color: mul(look.plaster, 0.84), sides: 't', layer: LAYER.lattice });
    return;
  }
  // A draft has walls with no paint yet: brown boards would look like a finished house.
  const hasBoards = style === 'boards' && !look.isDraft;
  sheet(job, [0, 1], hasBoards ? look.boards : look.plaster, hasBoards ? LAYER.boards : LAYER.plaster, 0.55);
  posts(job, { wide: 0.09, own: 0.04, out: 0.01, color: wood });
  beam(job, [0, 0.07], { out: 0.02, color: wood, sides: 't' });
  beam(job, [0.92, 1], { out: 0.03, color: wood, sides: 'b' });
  if (style === 'boards') return;
  beam(job, [0.24, 0.29], { out: 0, color: wood });
  const at = (right: number, up: number) => onFace(face, right, up, -0.03);
  // The braces of an oak frame. They leave the middle free for a window.
  const isTall = noise(order, look.tile[0], 51) < 0.5;
  for (const side of [0, 1]) {
    const [near, far] = side ? [0.95, 0.76] : [0.05, 0.24];
    pen.bar(at(near, isTall ? 0.28 : 0.92), at(far, isTall ? 0.92 : 0.28), 0.045, wood, LAYER.timber);
  }
  for (const right of [0.28, 0.5, 0.72]) pen.bar(at(right, 0.06), at(right, 0.26), 0.045, wood, LAYER.timber);
}

function opening(job: Job): void {
  const { pen, face, body, around, look, isOwn, order, phase, hasEave, isFront, once } = job;
  const { seed, kind, pace } = body;
  const [x, y, z] = face.cell;
  const [dx, , dz] = normalOf(face);
  const chance = (salt: number) => noise(seed, order, salt);
  const isDoor = y === 0 && chance(65) < 0.5;
  const name = isDoor ? 'door' : pick(WINDOWS[look.style], seed, order, 66);
  if (name) {
    const isBusy = kind === 'progress' && pace !== 'slow';
    window(pen, face, {
      name,
      width: WIDTHS[name] ?? 0.56,
      maxHeight: isDoor ? 0.84 : 0.62,
      ...(isDoor && { low: 0.01 }),
      isOn: look.isLit && name !== 'shut' && chance(68) > 0.14,
      light: [1, 0.64, 0.28],
      hasWorker: isBusy && CLEAR.includes(name) && chance(69) < 0.8,
      phase,
    });
  }
  if (isFront) return;
  if (!name || isDoor || (hasEave && chance(71) < 0.24)) hang(job, name ? 0.92 : 0.5);
  else if (isOwn(x, y - 1, z) && !around.used(x + dx, y - 1, z + dz) && chance(73) < 0.3 && once('banner'))
    banner(pen, face, look.tint, phase, OAK);
}

const hang = ({ pen, face, body, phase, look }: Job, right: number) =>
  lamp(pen, face, {
    right,
    phase,
    size: 0.44,
    tint: lampOf(body.kind),
    ...(look.isLit && { glow: body.kind === 'needs' ? ([1, 0.25, 0.12] as const) : FIRE }),
  });

function lampOf(kind: Kind): Color {
  if (kind === 'needs') return [1, 0.5, 0.4];
  return kind === 'ready' ? [0.9, 1, 0.75] : [1, 0.92, 0.76];
}

function roof(job: Top): void {
  const { pen, box, look, cells, room, roll, body } = job;
  const { tile, plaster, wood, tint, isLit, style } = look;
  const [cx, cz] = [(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2];
  const half = Math.min(box.x1 - box.x0, box.z1 - box.z0) / 2;
  const phase = roll * 6;
  const pole = { color: mul(tint, 1.1), pole: IRON, phase };
  if (cells.length === 1 && (style === 'stone' || roll > 0.55)) {
    const isTower = room >= 3 && !job.hides(-0.05, 2.4);
    const foot = box.y + (isTower ? 0.66 : 0.06);
    if (isTower) {
      drum(pen, [cx, box.y, cz], { sides: 12, radius: 0.47, height: 0.62, color: plaster, layer: LAYER.lattice });
      drum(pen, [cx, box.y + 0.54, cz], {
        sides: 12,
        radius: 0.47,
        top: 0.58,
        height: 0.12,
        color: mul(plaster, 0.9),
        layer: LAYER.plaster,
      });
      for (const [isAlongX, end] of [
        [true, 1],
        [true, -1],
        [false, 1],
        [false, -1],
      ] as const)
        plate(pen, 'slit', isAlongX ? [cx + end * 0.46, box.y + 0.3, cz] : [cx, box.y + 0.3, cz + end * 0.46], 0.34, {
          isAlongX,
          end,
          glow: isLit ? 1 : 0.02,
          phase,
        });
    }
    const height = Math.min(room - (isTower ? 1.3 : 0.6), isTower ? 1.35 : 1.15);
    const tip = cone(pen, [cx, foot, cz], {
      tile,
      sides: 12,
      height,
      radius: isTower ? 0.64 : half * 1.02,
      flare: 0.16,
      trim: GOLD,
    });
    if (roll > 0.4) flag(pen, [tip[0], tip[1] + 0.05, tip[2]], { ...pole, height: 0.52, size: 0.55 });
    return;
  }
  const height = gableHeight(half, room);
  gable(pen, box, {
    tile,
    wall: plaster,
    wallLayer: LAYER.plaster,
    trim: wood,
    height,
    flare: 0.2,
    dress(at, size, isAlongX, end) {
      if (size < 0.5) return;
      plate(pen, 'cross', at, Math.min(0.36, size * 0.42), { isAlongX, end, glow: isLit ? 1 : 0.02, phase });
      const point = (side: number, up: number): P3 =>
        isAlongX ? [at[0], at[1] + up, at[2] + side * size] : [at[0] + side * size, at[1] + up, at[2]];
      pen.bar(point(-0.62, -0.24 * size), point(0.62, -0.24 * size), 0.045, wood);
      pen.bar(point(0, 0.24 * size), point(0, 0.6 * size), 0.045, wood);
    },
  });
  if (cells.length > 1 && roll < 0.62)
    chimney(pen, [cx + half * 0.45, box.y + height * 0.5, cz + half * 0.4], height * 0.5 + 0.28, isLit, phase);
  else if (body.seed % 4 === 0) flag(pen, [cx, box.y + height, cz], { ...pole, height: 0.6, size: 0.55 });
}

function chimney(pen: MedievalPen, [x, y, z]: P3, height: number, isLit: boolean, phase: number): void {
  const wide = 0.13;
  pen.box([x - wide, y, z - wide], [x + wide, y + height, z + wide], LIMESTONE, LAYER.stone, 'b', 1.2);
  pen.box(
    [x - wide - 0.03, y + height, z - wide - 0.03],
    [x + wide + 0.03, y + height + 0.05, z + wide + 0.03],
    mul(LIMESTONE, 0.8),
    LAYER.stone,
  );
  if (!isLit) return;
  for (let index = 0; index < 4; index++) pen.steam([x, y + height + 0.05, z], 0.26, 0.5, index / 4 + phase, 0.13);
}

const LOW = ['barrels', 'hay', 'flag', 'hollyhock'] as const;
const HIGH = ['flag', 'barrels', 'apple', 'hay', 'flag', 'hollyhock', 'poplar'] as const;
const SIZES: Partial<Record<Sprite, number>> = { barrels: 0.46, hay: 0.5, hollyhock: 0.56 };

function deck({ pen, box, look, body, around, cells, room, isBare }: Top): void {
  const { x0, x1, z0, z1, y } = box;
  const { seed } = body;
  const floor = mix(LIMESTONE, look.tint, 0.2);
  pen.box([x0 + 0.02, y, z0 + 0.02], [x1 - 0.02, y + 0.04, z1 - 0.02], floor, LAYER.stone, 'b', 0.9);
  edges(cells, around.used, y, (from, to, way) => battlements(pen, from, to, way, look.plaster));
  if (isBare) return;
  const phase = noise(seed, 75) * 2 * Math.PI;
  if (cells.length >= 2 && around.isFirst('sleep')) {
    const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
    pen.card('hay', [x, y + 0.04, z], 0.52, { phase });
    pen.card('booSleep', [x, y + 0.3, z], 0.6, { sway: 0.02, phase, upright: 0.9, nearer: 0.06 });
    return;
  }
  cells.forEach(([x, , z], index) => {
    if (index > 0 && noise(seed, index, 77) < 0.5) return;
    const what = pick(room >= 3 ? HIGH : LOW, seed, index, x, 78);
    const at: P3 = [x + 0.5, y + 0.04, z + 0.5];
    if (what === 'flag')
      return flag(pen, at, {
        height: room >= 3 ? 1.5 : 0.95,
        color: mul(look.tint, 1.1),
        pole: OAK,
        phase: phase + index,
        size: 0.8,
      });
    if (what === 'apple' || what === 'poplar') {
      pen.box(
        [at[0] - 0.22, at[1], at[2] - 0.22],
        [at[0] + 0.22, at[1] + 0.2, at[2] + 0.22],
        LIMESTONE,
        LAYER.stone,
        'b',
        1.2,
      );
      const look = { tint: hex('#8FBE5C'), phase };
      if (what === 'poplar') return pen.card('poplar', [at[0], at[1] + 0.16, at[2]], 1, { ...look, sway: 0.02 });
      pen.card('appleTrunk', [at[0], at[1] + 0.16, at[2]], 0.72, { phase });
      return pen.card('apples', [at[0], at[1] + 0.9, at[2]], 0.62, {
        ...look,
        from: 'middle',
        mode: MODE.leaf,
        sway: 0.03,
        upright: 0.3,
      });
    }
    pen.card(what, at, SIZES[what] ?? 0.5, { phase, sway: what === 'hollyhock' ? 0.04 : 0 });
  });
}

/** A low wall with teeth along the edge of a flat top. */
function battlements(pen: MedievalPen, from: P3, to: P3, [dx, dz]: readonly [number, number], color: Color): void {
  const thick = 0.07;
  const block = (a: number, b: number, height: number, light: number) => {
    const at = (part: number, axis: 0 | 2) => from[axis] + (to[axis] - from[axis]) * part;
    const [x0, x1] = dx ? [from[0] - thick, from[0] + thick] : [at(a, 0), at(b, 0)];
    const [z0, z1] = dz ? [from[2] - thick, from[2] + thick] : [at(a, 2), at(b, 2)];
    pen.box([x0, from[1], z0], [x1, from[1] + height, z1], mul(color, light), LAYER.lattice, 'b', 1);
  };
  block(0, 1, 0.16, 0.95);
  for (const start of [0.04, 0.38, 0.72]) block(start, start + 0.24, 0.34, 1.05);
}
