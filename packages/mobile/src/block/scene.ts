import type { Axis } from './layout';
import { keyOf, noise, type Cell } from './shape';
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
}

type Point3 = [x: number, y: number, z: number];

interface Face {
  axis: Axis;
  /** The sides where the piece goes on: for each axis, its low side and its high side. */
  open: [boolean, boolean][];
}

const LIGHT = [0.72, 1.12, 0.9];
const EPSILON = 1e-6;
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

const isStill = (body: Body) => !body.leaves && body.wait <= 0 && body.drop === 0;

/** The blocks that show, from the back to the front. */
function blocksOf(world: World, direction: Cell): Block[] {
  const signs = direction.map((part) => (part > 0 ? 1 : -1));
  const still = new Set<number>();
  // A ghost is almost clear: the pieces behind it show.
  for (const body of world.bodies)
    if (isStill(body) && body.solid > 0.99) for (const cell of body.cells) still.add(keyOf(...cell));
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
        if (Math.abs(direction[axis]) < 0.02) continue;
        const next = near(axis, signs[axis]!);
        if (ownCells.has(next) || (isPart && axis === side.axis && signs[axis] !== side.end)) continue;
        // The part that sticks out is shorter than its cell, so its neighbors do not cover its end.
        if (isStill(body) && still.has(next) && !(isPart && axis === side.axis)) continue;
        const open = AXES.map((i): [boolean, boolean] => [ownCells.has(near(i, -1)), ownCells.has(near(i, 1))]);
        const [inner, outer] = side.end > 0 ? ([0, 1] as const) : ([1, 0] as const);
        if (isPart) open[side.axis]![inner] = true;
        else if (exits.has(near(side.axis, side.end))) open[side.axis]![outer] = true;
        faces.push({ axis, open });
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
  }
  const byPlace = (a: Block, b: Block) =>
    (a.at[1] - b.at[1]) * signs[1]! || (a.at[2] - b.at[2]) * signs[2]! || (a.at[0] - b.at[0]) * signs[0]!;
  blocks.sort(byPlace);
  const ordered = together(blocks, direction);
  // A piece that falls goes between the blocks behind it and the blocks in front of it, on the screen.
  for (const block of falling.sort(byPlace)) {
    const span = spanOf(block, direction);
    const meets = ordered.map((other) => {
      const front = isInFront(other, block, direction);
      if (!(front || isInFront(block, other, direction)) || !overlaps(span, spanOf(other, direction))) return 0;
      return front ? 1 : -1;
    });
    const first = meets.indexOf(1);
    ordered.splice(first < 0 ? meets.lastIndexOf(-1) + 1 : first, 0, block);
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
  // Two cells of the grid meet on the screen or not from their distance only.
  const memo = new Map<number, boolean>();
  const covers = (front: Block, back: Block) => {
    const [dx, dy, dz] = AXES.map((i) => front.at[i] - back.at[i]) as [number, number, number];
    if (dx * direction[0] < 0 || dy * direction[1] < 0 || dz * direction[2] < 0) return false;
    const key = keyOf(dx, dy, dz);
    let meets = memo.get(key);
    if (meets === undefined) {
      const cube = (x: number, y: number, z: number) => ({ lo: [x, y, z], hi: [x + 1, y + 1, z + 1] }) as const;
      meets = overlaps(spanOf(cube(dx, dy, dz), direction), spanOf(cube(0, 0, 0), direction));
      memo.set(key, meets);
    }
    return meets;
  };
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

type Span = [from: number, to: number][];
type Box = { readonly lo: Cell; readonly hi: Cell };

/** The size of a box on the screen, along the normals of the three axes. Two boxes overlap if all of them do. */
function spanOf({ lo, hi }: Box, [dx, dy, dz]: Cell): Span {
  // The weights of `x`, `y` and `z`: the normal of an axis on the screen gives 0 to this axis.
  return [
    [0, dz, -dy],
    [-dz, 0, dx],
    [dy, -dx, 0],
  ].map((weights) => {
    let [from, to] = [0, 0];
    for (const i of AXES) {
      const [a, b] = [lo[i] * weights[i]!, hi[i] * weights[i]!];
      from += Math.min(a, b);
      to += Math.max(a, b);
    }
    return [from, to];
  });
}

const overlaps = (a: Span, b: Span) => a.every(([from, to], i) => to > b[i]![0] + 0.01 && b[i]![1] > from + 0.01);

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
const pathOf = (points: readonly Point[], close: boolean) =>
  `M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}${close ? 'Z' : ''}`;

export function sceneOf(world: World): Scene {
  const { camera, screen, dip } = world;
  const [ca, sa] = [Math.cos(camera.yaw), Math.sin(camera.yaw)];
  const [cb, sb] = [Math.cos(camera.pitch), Math.sin(camera.pitch)];
  const direction: Cell = [sa * cb, sb, ca * cb];
  const project = ([px, py, pz]: Point3): Point => {
    const [x, y, z] = [px - camera.middle[0], py - camera.middle[1], pz - camera.middle[2]];
    return [
      screen.width / 2 + (x * ca - z * sa) * camera.size,
      camera.y + dip - (y * cb - (x * sa + z * ca) * sb) * camera.size,
    ];
  };
  // `join` makes the faces of the cubes of one piece overlap: their round corners would leave dots.
  const quad = ({ lo, hi }: Block, { axis, open }: Face, inset: number, join: number) => {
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
      return project(point);
    });
  };

  const shapes: Shape[] = [];
  const targets: Target[] = [];
  const blocks = blocksOf(world, direction);
  const marks = new Map<Body, Block>();
  for (const block of blocks) if (block.body.glyph && isMark(block)) marks.set(block.body, block);
  for (let start = 0; start < blocks.length;) {
    const { body } = blocks[start]!;
    let end = start;
    let gap = '';
    let mark: Block | undefined;
    const faces = ['', '', ''];
    for (; end < blocks.length && blocks[end]!.body === body; end++) {
      const block = blocks[end]!;
      if (marks.get(body) === block) mark = block;
      for (const face of block.faces) {
        gap += pathOf(quad(block, face, 0.03, 0), true);
        faces[face.axis] += pathOf(quad(block, face, 0.085, 0.03), true);
        const waits = body.kind === 'needs' || body.kind === 'ready';
        if (!body.ghost) targets.push({ key: body.key, waits, points: quad(block, face, 0, 0) });
      }
    }
    let opacity = body.solid;
    if (body.leaves) opacity *= body.shown;
    else if (body.from > 0 && body.drop > 0) opacity = Math.min(1, Math.max(0, (body.from - body.drop) / 1.2));
    const id = `${body.key}${body.leaves ? ':left' : ''}:${blocks[start]!.at.join()}`;
    const common = { key: body.key, opacity };
    shapes.push({ ...common, id: `${id}:gap`, d: gap, paint: { type: 'gap' }, line: camera.size * 0.08 });
    for (const axis of AXES)
      if (faces[axis])
        shapes.push({
          ...common,
          id: `${id}:${axis}`,
          d: faces[axis]!,
          paint: { type: 'face', kind: body.kind, light: LIGHT[axis]! + shadeOf(body) + body.fresh * 0.3 },
          line: camera.size * 0.09,
        });
    if (mark && body.glyph) {
      const d = glyphPath(mark, body.glyph);
      shapes.push({
        ...common,
        id: `${id}:glyph`,
        d,
        paint: { type: 'glyph', kind: body.kind },
        line: camera.size * 0.1,
      });
    }
    start = end;
  }
  return { shapes, targets };

  /** The mark goes on the end that sticks out the most in front. */
  function isMark(block: Block): boolean {
    const { side, exits } = block.body;
    if (block.body.out < 0.05 || direction[side.axis] * side.end < 0.12) return false;
    if (!exits.some((cell) => cell.join() === block.at.join())) return false;
    const before = marks.get(block.body);
    return !before || depthOf(block) >= depthOf(before);
  }

  function depthOf({ at }: Block): number {
    return AXES.reduce<number>((sum, i) => sum + at[i] * direction[i], 0);
  }

  function glyphPath({ body, lo, hi }: Block, glyph: Glyph): string {
    const { axis, end } = body.side;
    const across = axis === 2 ? 0 : 2;
    // From the front, `x` goes to the right of the screen. From the right, `z` goes to its left.
    const turn = axis === 2 ? end : -end;
    return GLYPHS[glyph]
      .map((stroke) =>
        pathOf(
          stroke.map(([u, v]) => {
            const point: Point3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
            point[axis] = end > 0 ? hi[axis] : lo[axis];
            point[across] += u * turn;
            point[1] += v;
            return project(point);
          }),
          false,
        ),
      )
      .join('');
  }
}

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
