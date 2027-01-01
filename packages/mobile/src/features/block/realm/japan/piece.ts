import { pick, type Plan } from '../../world/city';
import { markFace, type Face } from '../../world/mark';
import { keyOf, noise, type Cell, type Family } from '../../world/shape';
import { hex, type Color } from '../../skins';
import type { Body } from '../../world/world';
import type { Mesh } from '../engine/painter';
import { corners, LAYER, mix, mul, Pen, WHITE, type P3 } from '../engine/pen';
import {
  hides,
  isSameFace,
  normalOf,
  onFace,
  openness,
  picture,
  rectangles,
  rightOf,
  sign,
  slab,
  WALL,
  type Rectangle,
  type SignLook,
  type Used,
} from '../engine/walls';
import { balcony, banner, lantern, noren, scaffold, stilts, terrace, worksite } from './details';
import { atlas, RAW_WOOD, SLATE, TINT, WOOD, type JapanPen, type Site, type Sprite } from './look';
import { eave, pagoda, roof, type Beside } from './roofs';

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
const NO_EDGE = 0.02;
const OVERHANG = 0.32;

interface Look {
  tint: Color;
  plaster: Color;
  boards: Color;
  tile: Color;
  wood: Color;
  style: Style;
  isDraft: boolean;
  /** Nobody is in a merged piece or in one that waits for a long time: the lights are off. */
  isLit: boolean;
}

function lookOf({ seed, kind, pace, family }: Body): Look {
  const isDraft = kind === 'draft';
  const light = 1 + (noise(seed, 3) - 0.5) * 0.16 + { fast: 0.06, slow: -0.14, none: 0 }[pace ?? 'none'];
  const tint = mul(TINT[kind], light);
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

/** A piece while its shape grows. */
interface Work {
  pen: JapanPen;
  body: Body;
  site: Site;
  look: Look;
  isOwn: Used;
  /** The cells with a large roof: they need no small one on their walls. */
  roofed: Set<number>;
  marked: Face | undefined;
  /** A piece has one flag at most. */
  hasBanner: boolean;
}

export function pieceMesh(body: Body, site: Site, plan: Plan): Mesh {
  const own = new Set(body.cells.map((cell) => keyOf(...cell)));
  const work: Work = {
    pen: new Pen(atlas.pictures),
    body,
    site,
    look: lookOf(body),
    isOwn: (x, y, z) => own.has(keyOf(x, y, z)),
    roofed: new Set(),
    marked: body.glyph ? markFace(body, plan) : undefined,
    hasBanner: false,
  };
  const { pen, look } = work;
  const tops = body.cells.filter(([x, y, z]) => !site.used(x, y + 1, z));
  if (!look.isDraft)
    for (const part of rectangles(tops.filter((cell) => roomOver(cell, site.used) >= 2))) cover(work, part, tops);
  for (const cell of body.cells) {
    aim(work, [cell]);
    for (const axis of [0, 2] as const) for (const end of [1, -1] as const) wall(work, { cell, axis, end });
    top(work, cell);
  }
  pen.end = undefined;
  stilts(pen, body.cells, site.used, look.wood);
  if (look.isDraft) worksite(pen, tops, body.seed);
  return pen.mesh;
}

/** The free floors over a cell, up to 5. */
function roomOver([x, y, z]: Cell, used: Used): number {
  let room = 1;
  while (room < 5 && !used(x, y + 1 + room, z)) room++;
  return room;
}

/** Is this cell at the end that sticks out? */
function isAtEnd({ side, exits }: Body, [x, y, z]: Cell): boolean {
  const [dx, dz] = [side.axis === 0 ? side.end : 0, side.axis === 2 ? side.end : 0];
  return exits.some((exit) => exit[0] === x + dx && exit[1] === y && exit[2] === z + dz);
}

/** What the pen draws next is on these cells: it moves with them if they are at the end that sticks out. */
function aim({ pen, body }: Work, cells: readonly Cell[]): void {
  const { axis, end } = body.side;
  const last = cells.filter((cell) => isAtEnd(body, cell)).map((cell) => cell[axis]);
  pen.end =
    axis === 1 || last.length === 0
      ? undefined
      : { axis, end, from: end > 0 ? Math.max(...last) : Math.min(...last) + 1 };
}

/** Covers a rectangle of the top with a roof or a terrace. */
function cover(work: Work, part: Rectangle, tops: readonly Cell[]): void {
  const { pen, body, site, look, roofed } = work;
  const { used, sights } = site;
  const { cells, x0, z0, x1, z1 } = part;
  const y = part.y + 1;
  const grown = (by: number) => ({ x0: x0 - by, z0: z0 - by, x1: x1 + by, z1: z1 + by, y });
  const room = Math.min(...cells.map((cell) => roomOver(cell, used)));
  const roll = noise(body.seed, x0, part.y, z0, 62);
  const isFlat = roll < (body.family === 'slab' || body.family === 'brick' ? 0.7 : 0.2);
  // A roof that would hide the mark of a piece becomes a terrace, with nothing on it if that is not enough.
  const height = 0.95 * (Math.min(x1 - x0, z1 - z0) / 2 + OVERHANG) + 0.12;
  aim(work, cells);
  if (isFlat || hides(sights, grown(0.3), height)) {
    terrace(pen, grown(0), {
      ...look,
      seed: body.seed,
      kind: body.kind,
      room,
      cells,
      site,
      isBare: hides(sights, grown(0), 1.1),
    });
    return;
  }
  for (const cell of cells) roofed.add(keyOf(...cell));
  const isIn = (x: number, z: number) => x >= x0 && x < x1 && z >= z0 && z < z1;
  const isTop = (x: number, z: number) => tops.some((cell) => cell[0] === x && cell[1] === part.y && cell[2] === z);
  /** A roof goes over its walls only where nothing stops it. */
  const over = (dx: number, dz: number) =>
    cells.every(([x, , z]) => isIn(x + dx, z + dz) || (!used(x + dx, y, z + dz) && !isTop(x + dx, z + dz)))
      ? OVERHANG
      : NO_EDGE;
  const box = { x0: x0 - over(-1, 0), x1: x1 + over(1, 0), z0: z0 - over(0, -1), z1: z1 + over(0, 1), y };
  const { tile, tint, wood, isLit } = look;
  const isSmall = cells.length === 1;
  if (isSmall && room >= 4 && roll > 0.45 && !hides(sights, grown(-0.15), 3))
    pagoda(pen, box, { tile, wall: tint, wood, isLit });
  else roof(pen, box, { tile, wall: tint, kind: isSmall ? 'point' : 'ridge', room });
}

/** The top of a cell, under a roof or under the next piece. */
function top({ pen, site, look, isOwn }: Work, cell: Cell): void {
  const [x, y, z] = cell;
  if (isOwn(x, y + 1, z)) return;
  const uv = corners(0, 0, 1, 1);
  pen.poly(
    uv.map(([right, up]): P3 => [x + right, y + 1, z + 1 - up]),
    {
      color: look.isDraft ? look.tint : mul(look.tile, 0.8),
      layer: look.isDraft ? LAYER.timber : LAYER.plain,
      uv,
      shade: uv.map(([right, up]) => openness(site.used, cell, [0, 1, 0], [right ? 1 : -1, 0, 0], [0, 0, up ? -1 : 1])),
    },
  );
}

function wall(work: Work, face: Face): void {
  const { pen, body, site, look, isOwn, roofed } = work;
  const { used } = site;
  const [x, y, z] = face.cell;
  const [dx, , dz] = normalOf(face);
  if (isOwn(x + dx, y, z + dz)) return;
  const isHidden = used(x + dx, y, z + dz);
  if (isHidden && !pen.end && !isAtEnd(body, [x + dx, y, z + dz])) {
    // The next piece hides it. It shows only while that piece falls.
    const plain = { color: mul(look.boards, 0.9), layer: LAYER.boards, sides: '' };
    return slab(pen, face, { across: [0, 1], up: [0, 1], out: [0, WALL], ...plain });
  }
  const way = rightOf(face);
  const beside = (side: 1 | -1): Beside => {
    const [a, b] = [x + way[0] * side, z + way[2] * side];
    if (used(a + dx, y, b + dz)) return 'in';
    if (isOwn(a, y, b)) return 'own';
    return used(a, y, b) ? 'other' : 'out';
  };
  const [left, right] = [beside(-1), beside(1)];
  surface(work, face, left, right);
  if (isHidden) return;

  const key = keyOf(...face.cell);
  const order = key + face.axis + face.end * 7;
  const phase = noise(body.seed, key, face.axis + face.end, 63) * 2 * Math.PI;
  if (look.isDraft) return scaffold(pen, face, { phase, hasCloth: noise(body.seed, key, 64) < 0.4, left, right });
  const hasEave = !isOwn(x, y + 1, z) && !roofed.has(key);
  if (hasEave) eave(pen, face, left, right, look.tile, look.wood);
  if (body.glyph && isSameFace(work.marked, face))
    return sign(pen, face, body.glyph, SIGNS[body.kind === 'ready' ? 'ready' : 'needs']);
  opening(work, face, { order, phase, hasEave });
}

/** The wall itself, with its frame of posts and beams. */
function surface({ pen, site, look, isOwn }: Work, face: Face, left: Beside, right: Beside): void {
  const [x, y, z] = face.cell;
  const { wood, style, isDraft } = look;
  const across = [left === 'in' ? WALL : 0, right === 'in' ? 1 - WALL : 1] as const;
  const way = rightOf(face);
  const rise = Math.min(1.06, 0.9 + y * 0.02);
  const light = (isRight: boolean, isUp: boolean) => {
    const beside: Cell = isRight ? way : [-way[0], 0, -way[2]];
    return openness(site.used, face.cell, normalOf(face), beside, [0, isUp ? 1 : -1, 0]) * rise;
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
function opening(
  work: Work,
  face: Face,
  { order, phase, hasEave }: { order: number; phase: number; hasEave: boolean },
) {
  const { pen, body, site, look, isOwn } = work;
  const { seed, kind, pace, side } = body;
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

  const isFront = pen.end !== undefined && face.axis === side.axis && face.end === side.end;
  const isFree = !isFront && name !== 'flower' && name !== 'moon' && !site.used(x + dx, y - 1, z + dz);
  if (isDoor) noren(pen, face, tint, phase, width);
  else if (isFree && chance(70) < 0.2) balcony(pen, face, wood, tint);
  if (hasEave && chance(71) < 0.34) lantern(pen, face, chance(72) < 0.5 ? 0.12 : 0.88, kind, phase, isLit);
  else if (isOwn(x, y - 1, z) && !work.hasBanner && !isFront && chance(73) < 0.16) {
    work.hasBanner = true;
    banner(pen, face, tint, phase);
  }
}
