import type { Axis } from './layout';
import { keyOf, noise, type Cell } from './shape';
import {
  GLASS,
  hasPosts,
  LEAVES,
  openingOf,
  PANELS,
  postAt,
  roofOf,
  roofSolids,
  type Joins,
  type Panel,
  type Roof,
  type Skin,
  type Solid,
} from './skins';
import type { Body, Glyph, Kind, World } from './world';

export type Point = [x: number, y: number];

/** What the screen draws, from the back to the front. */
export interface Shape {
  id: string;
  /** The key of the piece, for a tap. */
  key: string;
  d: string;
  /** `gap`: the dark line around a piece. A number: the light of the face. */
  paint: { type: 'gap' } | { type: 'face'; kind: Kind; light: number } | { type: 'glyph'; kind: Kind };
  opacity: number;
  line: number;
}

/** The outline of a face on the screen, to find the piece under a finger. */
export interface Target {
  key: string;
  /** The piece needs the person, or can merge: a finger near it is for it. */
  waits: boolean;
  points: Point[];
}

export interface Scene {
  shapes: Shape[];
  /** From the back to the front, as the shapes. */
  targets: Target[];
}

/**
 * A cube of a piece, or the part of a piece that sticks out in a free cell. All of it is inside the cell `at`
 * of the grid, so the order of the grid is the order to draw.
 */
interface Block {
  body: Body;
  at: Cell;
  lo: Point3;
  hi: Point3;
  faces: Face[];
  /** What a skin adds in this cell. */
  solids?: readonly Solid[];
  hasTree?: boolean;
}

type Point3 = [x: number, y: number, z: number];

interface Face {
  axis: Axis;
  /** The sides where the piece goes on: for each axis, its low side and its high side. */
  open: [boolean, boolean][];
  panels: readonly Panel[];
}

const LIGHT = [0.72, 1.12, 0.9];
const EPSILON = 1e-6;
/** The most cells that a post goes down. */
const POSTS = 4;
const POST: readonly Solid[] = [postAt(0.14), postAt(0.76)];
const OUTS: Record<Kind, boolean> = { needs: true, ready: true, progress: false, draft: false, merged: false };
const AXES = [0, 1, 2] as const;
const PACE = { fast: 0.1, slow: -0.26 };

/**
 * Two neighbors of the same color have not the same light, so the eye sees where each one ends. A pull
 * request with a commit of the last hour is brighter, and one with no commit for a day is darker.
 */
const shadeOf = ({ seed, pace }: Body) => (noise(seed, 3) - 0.5) * 0.14 + (pace ? PACE[pace] : 0);

const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

/** The strokes of a glyph on a face of one cell. */
const GLYPHS: Record<Glyph, Point[][]> = {
  cross: [
    [
      [-0.2, -0.2],
      [0.2, 0.2],
    ],
    [
      [-0.2, 0.2],
      [0.2, -0.2],
    ],
  ],
  pencil: [
    [
      [-0.24, -0.24],
      [-0.22, -0.06],
      [0.1, 0.26],
      [0.26, 0.1],
      [-0.06, -0.22],
      [-0.24, -0.24],
    ],
  ],
  warn: [
    [
      [0, 0.27],
      [0, -0.04],
    ],
    [
      [0, -0.24],
      [0, -0.24],
    ],
  ],
  check: [
    [
      [-0.24, 0],
      [-0.07, -0.17],
      [0.24, 0.17],
    ],
  ],
};

interface SolidShape {
  middle: Point3;
  parts: { points: Solid['parts'][number]; normal: Point3; tone: number }[];
}
const shapes = new WeakMap<Solid, SolidShape>();

/** The normals and the lights of a solid: they do not change when the camera turns. */
function shapeOf(solid: Solid): SolidShape {
  let shape = shapes.get(solid);
  if (shape) return shape;
  const middleOf = (points: readonly Cell[]): Point3 => {
    const sum = (i: 0 | 1 | 2) => points.reduce((total, point) => total + point[i], 0) / points.length;
    return [sum(0), sum(1), sum(2)];
  };
  const middle = middleOf(solid.parts.flat());
  const core = solid.core ?? middle;
  const parts = solid.parts.map((points) => {
    const [a, b, c] = [points[0]!, points[1]!, points.at(-1)!];
    const [u, v] = [AXES.map((i) => b[i] - a[i]), AXES.map((i) => c[i] - a[i])];
    const normal = AXES.map((i) => u[(i + 1) % 3]! * v[(i + 2) % 3]! - u[(i + 2) % 3]! * v[(i + 1) % 3]!) as Point3;
    const at = middleOf(points);
    const isIn = AXES.reduce<number>((sum, i) => sum + (at[i] - core[i]) * normal[i], 0) < 0;
    const size = AXES.reduce<number>((sum, i) => sum + normal[i] ** 2, 0);
    const light = AXES.reduce<number>((sum, i) => sum + (normal[i] ** 2 / size) * LIGHT[i]!, 0);
    // Few different tones: the screen has one path for each of them.
    const tone = Math.round(light * solid.tone * 8) / 8;
    return { points, normal: (isIn ? normal.map((part) => -part) : normal) as Point3, tone };
  });
  shape = { middle, parts };
  shapes.set(solid, shape);
  return shape;
}

const isStill = (body: Body) => !body.leaves && body.wait <= 0 && body.drop === 0;

/** The blocks that show, from the back to the front. */
function blocksOf(world: World, direction: Cell, skin: Skin): Block[] {
  const signs = direction.map((part) => (part > 0 ? 1 : -1));
  const still = new Set<number>();
  // A ghost is almost clear: the pieces behind it show.
  for (const body of world.bodies)
    if (isStill(body) && body.solid > 0.99) for (const cell of body.cells) still.add(keyOf(...cell));
  // A roof or a post goes in a cell that nothing uses, not even a piece that sticks out.
  const taken = new Set(still);
  if (skin !== 'plain')
    for (const body of world.bodies)
      if (isStill(body) && OUTS[body.kind]) for (const cell of body.exits) taken.add(keyOf(...cell));
  const blocks: Block[] = [];
  const falling: Block[] = [];
  for (const body of world.bodies) {
    if (body.wait > 0) continue;
    const { side } = body;
    const own = new Set(body.cells.map((cell) => keyOf(...cell)));
    const middle = AXES.map((i) => body.cells.reduce((sum, cell) => sum + cell[i] + 0.5, 0) / body.cells.length);
    const scale = body.leaves ? 0.6 + 0.4 * body.shown : 1;
    const put = ([x, y, z]: Cell): Point3 => [
      middle[0]! + (x - middle[0]!) * scale,
      middle[1]! + (y - middle[1]!) * scale + body.drop,
      middle[2]! + (z - middle[2]!) * scale,
    ];
    const add = (at: Cell, ownCells: ReadonlySet<number>, isPart: boolean) => {
      const near = (axis: Axis, step: number) => keyOf(...moved(at, axis, step));
      const faces: Face[] = [];
      for (const axis of AXES) {
        const next = near(axis, signs[axis]!);
        if (ownCells.has(next) || (isPart && axis === side.axis && signs[axis] !== side.end)) continue;
        // The part that sticks out is shorter than its cell, so its neighbors do not cover its end.
        if (isStill(body) && still.has(next) && !(isPart && axis === side.axis)) continue;
        const open = AXES.map((i): [boolean, boolean] => [ownCells.has(near(i, -1)), ownCells.has(near(i, 1))]);
        const [inner, outer] = side.end > 0 ? ([0, 1] as const) : ([1, 0] as const);
        if (isPart) open[side.axis]![inner] = true;
        else if (exits.has(near(side.axis, side.end))) open[side.axis]![outer] = true;
        const wall = keyOf(...at) * 6 + axis * 2 + (signs[axis]! > 0 ? 1 : 0);
        const hasPanels = axis !== 1 && !(isPart && axis !== side.axis) && !exits.has(next);
        faces.push({ axis, open, panels: hasPanels ? PANELS[openingOf(skin, body, wall)] : [] });
      }
      if (faces.length === 0) return;
      const lo = put(at);
      const hi = put([at[0] + 1, at[1] + 1, at[2] + 1]);
      if (isPart && side.end > 0) hi[side.axis] = lo[side.axis] + body.out;
      else if (isPart) lo[side.axis] = hi[side.axis] - body.out;
      (body.drop > 0 ? falling : blocks).push({ body, at, lo, hi, faces });
    };
    const isOut = body.out > 0.001 && isStill(body);
    const exits = new Set(isOut ? body.exits.map((cell) => keyOf(...cell)) : []);
    // The end of a cube that sticks out is at the end of its part.
    const cubes = isOut ? new Set([...own, ...exits]) : own;
    for (const cell of body.cells) add(cell, cubes, false);
    if (isOut) for (const cell of body.exits) add(cell, exits, true);
    if (skin !== 'plain' && !body.leaves && body.kind !== 'draft') dress(body, own, put);
  }

  /** Adds the roofs, and the posts under the cells that hang. */
  function dress(body: Body, own: ReadonlySet<number>, put: (cell: Cell) => Point3): void {
    const extra = (at: Cell, more: Pick<Block, 'solids' | 'hasTree'>) => {
      const hi = put([at[0] + 1, at[1] + 1, at[2] + 1]);
      (body.drop > 0 ? falling : blocks).push({ body, at, lo: put(at), hi, faces: [], ...more });
    };
    const isFree = (cell: Cell) => !own.has(keyOf(...cell)) && !taken.has(keyOf(...cell));
    const tops = body.cells.filter((cell) => isFree(moved(cell, 1, 1)));
    const roof: Roof = roofOf(skin, body);
    const main = tops.reduce<Cell | undefined>((best, cell) => (!best || cell[1] > best[1] ? cell : best), undefined);
    for (const cell of tops) {
      const isTop = ([x, y, z]: Cell) => tops.some((top) => top[0] === x && top[1] === y && top[2] === z);
      const joins: Joins = [
        isTop(moved(cell, 0, -1)),
        isTop(moved(cell, 0, 1)),
        isTop(moved(cell, 2, -1)),
        isTop(moved(cell, 2, 1)),
      ];
      const solids = roofSolids(roof, joins, cell === main);
      const hasTree = roof === 'tree' && cell === main;
      if (solids.length > 0 || hasTree) extra(moved(cell, 1, 1), { solids, hasTree });
    }
    if (!hasPosts(skin) || !isStill(body)) return;
    for (const cell of body.cells) {
      const posts: Cell[] = [];
      for (let at = moved(cell, 1, -1); at[1] >= 0 && isFree(at) && posts.length <= POSTS; at = moved(at, 1, -1))
        posts.push(at);
      if (posts.length > POSTS) continue;
      for (const at of posts) extra(at, { solids: POST });
    }
  }

  const byPlace = (a: Block, b: Block) =>
    (a.at[1] - b.at[1]) * signs[1]! || (a.at[2] - b.at[2]) * signs[2]! || (a.at[0] - b.at[0]) * signs[0]!;
  blocks.sort(byPlace);
  const ordered = together(blocks, direction);
  // A piece that falls goes between the blocks behind it and the blocks in front of it, on the screen.
  const spans = ordered.map((block) => spanOf(block, direction));
  for (const block of falling.sort(byPlace)) {
    const span = spanOf(block, direction);
    let [first, last] = [-1, -1];
    for (let index = 0; index < ordered.length && first < 0; index++) {
      if (!overlaps(span, spans[index]!)) continue;
      if (isInFront(ordered[index]!, block, direction)) first = index;
      else if (isInFront(block, ordered[index]!, direction)) last = index;
    }
    const at = first < 0 ? last + 1 : first;
    ordered.splice(at, 0, block);
    spans.splice(at, 0, span);
  }
  return ordered;
}

const moved = ([x, y, z]: Cell, axis: Axis, step: number): Cell => [
  x + (axis === 0 ? step : 0),
  y + (axis === 1 ? step : 0),
  z + (axis === 2 ? step : 0),
];

/**
 * The same order, with the blocks of a piece together when nothing between them is behind one of them. The
 * screen then has fewer paths to draw.
 */
function together(blocks: readonly Block[], direction: Cell): Block[] {
  const covers = (front: Block, back: Block) =>
    (front.at[0] - back.at[0]) * direction[0] >= 0 &&
    (front.at[1] - back.at[1]) * direction[1] >= 0 &&
    (front.at[2] - back.at[2]) * direction[2] >= 0;
  const left = [...blocks];
  const ordered: Block[] = [];
  while (left.length > 0) {
    const first = left.shift()!;
    ordered.push(first);
    for (let index = 0; index < left.length; index++) {
      const block = left[index]!;
      if (block.body !== first.body) continue;
      let blocked = false;
      for (let before = 0; before < index && !blocked; before++) blocked = covers(block, left[before]!);
      if (blocked) continue;
      ordered.push(block);
      left.splice(index--, 1);
    }
  }
  return ordered;
}

type Box = { readonly lo: Cell; readonly hi: Cell };
type Span = readonly [number, number, number, number, number, number];

/** The size of a box on the screen, along the normals of the three axes: 3 times from, then 3 times to. */
function spanOf({ lo, hi }: Box, [dx, dy, dz]: Cell): Span {
  // The middle and the half of the size along each normal. The normal of an axis on the screen gives 0 to this axis.
  const [x, y, z] = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const [w, h, l] = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2];
  const [ax, ay, az] = [Math.abs(dx), Math.abs(dy), Math.abs(dz)];
  const [a, b, c] = [y * dz - z * dy, z * dx - x * dz, x * dy - y * dx];
  const [p, q, r] = [h * az + l * ay, l * ax + w * az, w * ay + h * ax];
  return [a - p, b - q, c - r, a + p, b + q, c + r];
}

/** Two boxes overlap on the screen if they do along the three normals. */
const overlaps = (a: Span, b: Span) =>
  a[3] > b[0] + 0.01 &&
  b[3] > a[0] + 0.01 &&
  a[4] > b[1] + 0.01 &&
  b[4] > a[1] + 0.01 &&
  a[5] > b[2] + 0.01 &&
  b[5] > a[2] + 0.01;

/** An axis that separates two boxes tells which one is in front. With two answers, they are apart on the screen. */
function isInFront(box: Box, other: Box, direction: Cell): boolean {
  let front = false;
  for (const i of AXES) {
    const after = other.hi[i] <= box.lo[i] + EPSILON;
    const before = box.hi[i] <= other.lo[i] + EPSILON;
    if (!after && !before) continue;
    if (after !== direction[i] > 0) return false;
    front = true;
  }
  return front;
}

const round = (value: number) => Math.round(value * 10) / 10;

/** A flat part of a shape, in the block. `normal`: it shows only when the camera is on this side. */
interface Poly {
  points: readonly Point3[];
  normal?: Point3;
}
/** A round part: it has the same outline from each point of view. */
interface Blob {
  at: Point3;
  radius: number;
}

/** A shape before the camera: a turn of the block changes none of it. */
interface Model extends Omit<Shape, 'd'> {
  parts: (Poly | Blob)[];
  isOpen?: boolean;
  /** The shape of a mark, which shows only from its side. */
  side?: Body['side'];
}

interface Draft {
  models: Model[];
  targets: (Omit<Target, 'points'> & { points: readonly Point3[] })[];
}

interface Kept extends Draft {
  key: string;
  bodies: readonly { body: Body; cells: readonly Cell[]; state: string }[];
}
const kept = new WeakMap<World, Kept>();

const stateOf = ({ kind, glyph, pace, out, solid, exits }: Body) =>
  `${kind} ${glyph} ${pace} ${out} ${solid} ${exits.length}`;
const isAtRest = (body: Body) => isStill(body) && body.fresh === 0;

/** The shapes of the block. While only the camera moves, they stay the same for a quarter of a turn. */
function draftOf(world: World, direction: Cell, skin: Skin, hasWalls: boolean): Draft {
  if (!world.bodies.every(isAtRest)) return makeDraft(world, direction, skin, hasWalls);
  const key = `${skin} ${hasWalls} ${direction.map((part) => part > 0).join()}`;
  const before = kept.get(world);
  if (
    before?.key === key &&
    before.bodies.length === world.bodies.length &&
    before.bodies.every(({ body, cells, state }, index) => {
      const now = world.bodies[index]!;
      return now === body && now.cells === cells && stateOf(now) === state;
    })
  )
    return before;
  const bodies = world.bodies.map((body) => ({ body, cells: body.cells, state: stateOf(body) }));
  const draft = { ...makeDraft(world, direction, skin, hasWalls), key, bodies };
  kept.set(world, draft);
  return draft;
}

/** `join` makes the faces of the cubes of one piece overlap: their round corners would leave dots. */
function quadOf({ lo, hi }: Block, { axis, open }: Face, direction: Cell, inset: number, join: number): Point3[] {
  const [a, b] = [((axis + 1) % 3) as Axis, ((axis + 2) % 3) as Axis];
  const edge = (i: Axis, end: 0 | 1) => {
    const gap = open[i]![end] ? -join : inset;
    return end ? hi[i] - gap : lo[i] + gap;
  };
  return CORNERS.map(([u, v]) => {
    const point: Point3 = [0, 0, 0];
    point[axis] = direction[axis] > 0 ? hi[axis] : lo[axis];
    point[a] = edge(a, u);
    point[b] = edge(b, v);
    return point;
  });
}

const middleOf = ({ lo, hi }: Block): Point3 => [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];

function onWall(block: Block, { axis, open }: Face, direction: Cell, spots: Panel['spots']): Point3[] {
  const across = axis === 2 ? 0 : 2;
  return spots.map(([u, v]) => {
    const point = middleOf(block);
    point[axis] = direction[axis] > 0 ? block.hi[axis] : block.lo[axis];
    // A band that goes from a cell to the next one stops at the end of the piece.
    const isEnd = Math.abs(u) === 0.5 && !open[across]![u > 0 ? 1 : 0];
    point[across] += isEnd ? u * 0.84 : u;
    point[1] += v;
    return point;
  });
}

type Toned = { part: Poly | Blob; tone: number };

/** The parts of the details of a cell, from the back to the front. */
function detailsOf({ solids = [], hasTree, lo }: Block, direction: Cell): Toned[] {
  const near = (point: Point3) => point[0] * direction[0] + point[1] * direction[1] + point[2] * direction[2];
  const put = (point: Cell): Point3 => [lo[0] + point[0], lo[1] + point[1], lo[2] + point[2]];
  const details: Toned[] = solids
    .map(shapeOf)
    .sort((a, b) => near(a.middle) - near(b.middle))
    .flatMap(({ parts }) =>
      parts.map(({ points, normal, tone }) => ({ part: { points: points.map(put), normal }, tone })),
    );
  if (!hasTree) return details;
  details.push({ part: { points: TRUNK.map(put) }, tone: 0.5 });
  for (const { at, radius, tone } of LEAVES) details.push({ part: { at: put(at), radius }, tone });
  return details;
}

const TRUNK: readonly Cell[] = [
  [0.45, 0, 0.5],
  [0.55, 0, 0.5],
  [0.53, 0.6, 0.5],
  [0.47, 0.6, 0.5],
];

/** The mark on the end of a piece that sticks out. */
function glyphOf(block: Block, glyph: Glyph): Poly[] {
  const { axis, end } = block.body.side;
  const across = axis === 2 ? 0 : 2;
  // From the front, `x` goes to the right of the screen. From the right, `z` goes to its left.
  const turn = axis === 2 ? end : -end;
  return GLYPHS[glyph].map((stroke) => ({
    points: stroke.map(([u, v]) => {
      const point = middleOf(block);
      point[axis] = end > 0 ? block.hi[axis] : block.lo[axis];
      point[across] += u * turn;
      point[1] += v;
      return point;
    }),
  }));
}

/** The mark of each piece goes on its end that sticks out the most in front. */
function marksOf(blocks: readonly Block[], direction: Cell): Map<Body, Block> {
  const marks = new Map<Body, Block>();
  const depthOf = ({ at }: Block) => AXES.reduce<number>((sum, i) => sum + at[i] * Math.sign(direction[i]), 0);
  for (const block of blocks) {
    const { side, exits, glyph, out } = block.body;
    if (!glyph || out < 0.05 || direction[side.axis] * side.end <= 0) continue;
    if (!exits.some((cell) => cell.join() === block.at.join())) continue;
    const before = marks.get(block.body);
    if (!before || depthOf(block) >= depthOf(before)) marks.set(block.body, block);
  }
  return marks;
}

function opacityOf({ solid, leaves, shown, from, drop }: Body): number {
  if (leaves) return solid * shown;
  return from > 0 && drop > 0 ? Math.min(1, Math.max(0, (from - drop) / 1.2)) : solid;
}

function makeDraft(world: World, direction: Cell, skin: Skin, hasWalls: boolean): Draft {
  const models: Model[] = [];
  const targets: Draft['targets'] = [];
  const blocks = blocksOf(world, direction, skin);
  const marks = marksOf(blocks, direction);
  const isFull = hasWalls && skin !== 'plain';
  for (let start = 0; start < blocks.length;) {
    const { body } = blocks[start]!;
    let end = start;
    const gap: Model['parts'] = [];
    // The details of a block go under the blocks of the same piece that are in front of it.
    const layers: { block: Block; details: Toned[] }[][] = [];
    for (; end < blocks.length && blocks[end]!.body === body; end++) {
      const block = blocks[end]!;
      const details = detailsOf(block, direction);
      const last = layers.at(-1);
      const isOver = isFull && last?.some((other) => isInFront(block, other.block, direction));
      if (last && !isOver) last.push({ block, details });
      else layers.push([{ block, details }]);
      for (const face of block.faces) {
        gap.push({ points: quadOf(block, face, direction, 0.03, 0) });
        const waits = body.kind === 'needs' || body.kind === 'ready';
        if (!body.ghost) targets.push({ key: body.key, waits, points: quadOf(block, face, direction, 0, 0) });
      }
      for (const { part } of details) gap.push(part);
    }
    const id = `${body.key}${body.leaves ? ':left' : ''}:${blocks[start]!.at.join()}`;
    const common = { key: body.key, opacity: opacityOf(body) };
    models.push({ ...common, id: `${id}:gap`, parts: gap, paint: { type: 'gap' }, line: 0.08 });
    const light = shadeOf(body) + body.fresh * 0.3;
    const paint = (name: string, parts: Model['parts'], tone: number, line: number) => {
      if (parts.length > 0)
        models.push({
          ...common,
          id: `${id}:${name}`,
          parts,
          paint: { type: 'face', kind: body.kind, light: tone + light },
          line,
        });
    };
    const mark = marks.get(body);
    layers.forEach((layer, index) => {
      for (const axis of AXES) {
        const faces = layer.flatMap(({ block }) =>
          block.faces
            .filter((face) => face.axis === axis)
            .map((face) => ({ points: quadOf(block, face, direction, 0.085, 0.03) })),
        );
        paint(`${index}:${axis}`, faces, LIGHT[axis]!, 0.09);
      }
      // One shape for each tone, in the order of the details: a frame, then its glass.
      const tones = new Map<string, { parts: Model['parts']; tone: number }>();
      const put = (name: string, tone: number, part: Poly | Blob) => {
        const before = tones.get(name);
        if (before) before.parts.push(part);
        else tones.set(name, { parts: [part], tone });
      };
      for (const { block, details } of layer) {
        if (hasWalls && block !== mark)
          for (const face of block.faces)
            face.panels.forEach(({ tone, spots }, order) => {
              const isOn =
                body.pace === 'fast' ||
                (body.kind !== 'merged' && body.pace !== 'slow' && noise(body.seed, order, ...block.at) < 0.3);
              const glass = isOn ? GLASS.on : GLASS.off;
              const value = tone === 'glass' ? glass : LIGHT[face.axis]! * tone;
              const name = `p${tone === 'glass' ? 1 : 0}${value.toFixed(2)}`;
              put(name, value, { points: onWall(block, face, direction, spots) });
            });
        // To move fast, a roof has two tones only.
        for (const { part, tone } of details) {
          const light = tone < 0.9 ? 0.7 : 1;
          const value = isFull ? tone : light;
          put(`s${value}`, value, part);
        }
      }
      for (const [name, { parts, tone }] of tones) paint(`${index}:${name}`, parts, tone, 0.02);
    });
    if (mark && mark.body.glyph && blocks.indexOf(mark, start) < end && blocks.indexOf(mark) >= start)
      models.push({
        ...common,
        id: `${id}:glyph`,
        parts: glyphOf(mark, mark.body.glyph),
        paint: { type: 'glyph', kind: body.kind },
        line: 0.1,
        isOpen: true,
        side: body.side,
      });
    start = end;
  }
  return { models, targets };
}

/** `hasWalls`: false draws the roofs but no window, for a phone that is too slow to move them. */
export function sceneOf(world: World, skin: Skin = 'plain', hasWalls = true): Scene {
  const { camera, screen, dip } = world;
  const { middle, size } = camera;
  const [ca, sa] = [Math.cos(camera.yaw), Math.sin(camera.yaw)];
  const [cb, sb] = [Math.cos(camera.pitch), Math.sin(camera.pitch)];
  const direction: Cell = [sa * cb, sb, ca * cb];
  const [left, top] = [screen.width / 2, camera.y + dip];
  // The screen is flat: a point goes on it with two sums. They are in the loop, because a frame has 10,000 points.
  const across: Cell = [ca * size, 0, -sa * size];
  const down: Cell = [sa * sb * size, -cb * size, ca * sb * size];
  const x0 = left - middle[0] * across[0] - middle[2] * across[2];
  const y0 = top - middle[0] * down[0] - middle[1] * down[1] - middle[2] * down[2];
  const xOf = (point: Point3) => x0 + point[0] * across[0] + point[2] * across[2];
  const yOf = (point: Point3) => y0 + point[0] * down[0] + point[1] * down[1] + point[2] * down[2];

  const outline = (part: Poly | Blob, isOpen: boolean): string => {
    if ('at' in part) {
      const [x, y] = [xOf(part.at), yOf(part.at)];
      return BLOB.reduce((d, [u, v], index) => {
        const [px, py] = [x + u * part.radius * size, y + v * part.radius * size];
        return `${d}${index === 0 ? 'M' : 'L'}${round(px)} ${round(py)}`;
      }, '').concat('Z');
    }
    const { points, normal } = part;
    if (normal && normal[0] * direction[0] + normal[1] * direction[1] + normal[2] * direction[2] <= 0) return '';
    let d = '';
    for (let index = 0; index < points.length; index++) {
      const point = points[index]!;
      d += `${index === 0 ? 'M' : 'L'}${round(xOf(point))} ${round(yOf(point))}`;
    }
    return isOpen ? d : `${d}Z`;
  };

  // On a cell that is too small, the details are only noise.
  const draft = draftOf(world, direction, size < 11 ? 'plain' : skin, hasWalls);
  const shapes: Shape[] = [];
  for (const { parts, isOpen = false, side, line, ...rest } of draft.models) {
    if (side && direction[side.axis] * side.end < 0.12) continue;
    let d = '';
    for (const part of parts) d += outline(part, isOpen);
    if (d) shapes.push({ ...rest, d, line: line * size });
  }
  let targets: Target[] | undefined;
  return {
    shapes,
    // Only a tap needs them.
    get targets() {
      targets ??= draft.targets.map(({ points, ...rest }) => ({
        ...rest,
        points: points.map((point): Point => [xOf(point), yOf(point)]),
      }));
      return targets;
    },
  };
}

/** The outline of a round part, for a radius of 1. */
const BLOB: readonly Point[] = Array.from({ length: 9 }, (_, index) => {
  const angle = (index * 2 * Math.PI) / 9;
  const radius = index % 2 === 0 ? 1.06 : 0.94;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
});

function isInside([x, y]: Point, points: readonly Point[]): boolean {
  let inside = false;
  for (let a = 0, b = points.length - 1; a < points.length; b = a++) {
    const [[ax, ay], [bx, by]] = [points[a]!, points[b]!];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/**
 * The piece under a finger. A finger is larger than a small piece: a piece that waits for the person wins when
 * it is `reach` points away or less, and out of the block the nearest piece in `slop` points counts.
 */
export function pieceAt(targets: readonly Target[], at: Point, slop = 22, reach = 14): string | undefined {
  let inside: Target | undefined;
  let near: { target: Target; distance: number } | undefined;
  let waiting: { target: Target; distance: number } | undefined;
  for (let index = targets.length - 1; index >= 0; index--) {
    const target = targets[index]!;
    const { points } = target;
    if (!inside && isInside(at, points)) inside = target;
    const x = points.reduce((sum, point) => sum + point[0], 0) / points.length;
    const y = points.reduce((sum, point) => sum + point[1], 0) / points.length;
    const distance = Math.hypot(at[0] - x, at[1] - y);
    if (distance <= slop && (!near || distance < near.distance)) near = { target, distance };
    if (target.waits && distance <= Math.min(slop, reach) && (!waiting || distance < waiting.distance))
      waiting = { target, distance };
  }
  if (inside?.waits) return inside.key;
  return (waiting?.target ?? inside ?? near?.target)?.key;
}
