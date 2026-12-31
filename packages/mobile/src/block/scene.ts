import { extentOf, type Cell } from './layout';
import type { Body, Glyph, Kind, World } from './world';

export type Point = [x: number, y: number];

/** What the screen draws, from the back to the front. */
export interface Shape {
  id: string;
  /** The key of the piece, for a tap. */
  key: string;
  d: string;
  /** `gap`: the dark line around a piece. A number: the light of the face. */
  paint: { type: 'gap' } | { type: 'face'; kind: Kind; light: number } | { type: 'glyph' };
  opacity: number;
  line: number;
}

/** The outline of a face on the screen, to find the piece under a finger. */
export interface Target {
  key: string;
  points: Point[];
}

export interface Scene {
  shapes: Shape[];
  /** From the back to the front, as the shapes. */
  targets: Target[];
}

/** A row of cells of one piece, along `x`. Its faces are the ones that no still neighbor covers. */
interface Row {
  body: Body;
  /** The place on the grid, for the order. */
  at: Cell;
  lo: Cell;
  hi: Cell;
  /** The parts of the top or the bottom, and of the front or the back, that show: from and to, in cells. */
  shows: { end: boolean; flat: [number, number][]; upright: [number, number][] };
}

const LIGHT = [0.72, 1.12, 0.9];
const EPSILON = 1e-6;
const AXES = [0, 1, 2] as const;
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

const outAxis = (body: Body) => (body.side === 'front' ? 2 : 0);
const isStill = (body: Body) => !body.leaves && body.wait <= 0 && body.drop === 0 && body.out < 0.001;

/** The cells of the still pieces. A string for each cell is too slow for a frame. */
function gridOf(world: World) {
  const { left, back, height } = extentOf(world.bodies);
  const [wide, deep] = [world.n - left, world.n - back];
  const cells = new Uint8Array(wide * deep * height);
  const index = (x: number, y: number, z: number) => (y * deep + z - back) * wide + x - left;
  for (const body of world.bodies) {
    if (!isStill(body)) continue;
    for (let y = body.lo[1]; y < body.hi[1]; y++)
      for (let z = body.lo[2]; z < body.hi[2]; z++) cells.fill(1, index(body.lo[0], y, z), index(body.hi[0], y, z));
  }
  return (x: number, y: number, z: number) =>
    x >= left && y >= 0 && z >= back && x < world.n && y < height && z < world.n && cells[index(x, y, z)] === 1;
}

/** The parts of `from` to `to` where `covered` is false. */
function openParts(from: number, to: number, covered: (x: number) => boolean): [number, number][] {
  const parts: [number, number][] = [];
  for (let x = from; x < to; x++) {
    if (covered(x)) continue;
    const last = parts.at(-1);
    if (last && last[1] === x) last[1] = x + 1;
    else parts.push([x, x + 1]);
  }
  return parts;
}

/**
 * The rows that show, from the back to the front. The order is the floor, then `z`, then `x`: a piece
 * that sticks out moves only along `x` or `z` away from the block, so this order stays exact for it.
 */
function rowsOf(world: World, direction: Cell): Row[] {
  const still = gridOf(world);
  const [sx, sy, sz] = [Math.sign(direction[0]), Math.sign(direction[1]), Math.sign(direction[2])];
  const rows: Row[] = [];
  const falling: Row[] = [];
  for (const body of world.bodies) {
    if (body.wait > 0) continue;
    const { lo, hi } = body;
    const hides = isStill(body);
    const scale = body.leaves ? 0.6 + 0.4 * body.shown : 1;
    const move: Cell = [0, body.drop, 0];
    move[outAxis(body)] += body.out;
    const put = (i: 0 | 1 | 2, value: number) => {
      const middle = (lo[i] + hi[i]) / 2;
      return middle + (value - middle) * scale + move[i];
    };
    for (let y = lo[1]; y < hi[1]; y++)
      for (let z = lo[2]; z < hi[2]; z++) {
        const inPiece = (a: number, b: number) => a >= lo[1] && a < hi[1] && b >= lo[2] && b < hi[2];
        const covers = (a: number, b: number) => (x: number) => inPiece(a, b) || (hides && still(x, a, b));
        const shows = {
          end: !(hides && still(sx > 0 ? hi[0] : lo[0] - 1, y, z)),
          flat: openParts(lo[0], hi[0], covers(y + sy, z)),
          upright: openParts(lo[0], hi[0], covers(y, z + sz)),
        };
        if (!shows.end && shows.flat.length === 0 && shows.upright.length === 0) continue;
        const row: Row = {
          body,
          at: [lo[0], y, z],
          lo: [put(0, lo[0]), put(1, y), put(2, z)],
          hi: [put(0, hi[0]), put(1, y + 1), put(2, z + 1)],
          shows,
        };
        (body.drop > 0 ? falling : rows).push(row);
      }
  }
  const byPlace = (a: Row, b: Row) => (a.at[1] - b.at[1]) * sy || (a.at[2] - b.at[2]) * sz || (a.at[0] - b.at[0]) * sx;
  rows.sort(byPlace);
  // A piece that falls goes between the rows behind it and the rows in front of it, on the screen.
  for (const row of falling.sort(byPlace)) {
    const span = spanOf(row, direction);
    const meets = rows.map((other) => {
      const front = isInFront(other, row, direction);
      if (!(front || isInFront(row, other, direction)) || !overlaps(span, spanOf(other, direction))) return 0;
      return front ? 1 : -1;
    });
    const first = meets.indexOf(1);
    rows.splice(first < 0 ? meets.lastIndexOf(-1) + 1 : first, 0, row);
  }
  return rows;
}

type Span = [from: number, to: number][];

/** The size of a row on the screen, along the normals of the three axes. Two rows overlap if all of them do. */
function spanOf({ lo, hi }: Row, [dx, dy, dz]: Cell): Span {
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

/** An axis that separates two rows tells which one is in front. With two answers, they are apart on the screen. */
function isInFront(row: Row, other: Row, direction: Cell): boolean {
  let front = false;
  for (const i of AXES) {
    const after = other.hi[i] <= row.lo[i] + EPSILON;
    const before = row.hi[i] <= other.lo[i] + EPSILON;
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
  const project = ([px, py, pz]: Cell): Point => {
    const [x, y, z] = [px - camera.middle[0], py - camera.middle[1], pz - camera.middle[2]];
    return [
      screen.width / 2 + (x * ca - z * sa) * camera.size,
      camera.y + dip - (y * cb - (x * sa + z * ca) * sb) * camera.size,
    ];
  };
  // `join` makes the faces of the rows of one piece overlap: their round corners would leave dots.
  const quad = (axis: 0 | 1 | 2, row: Row, part: [number, number] | undefined, inset: number, join: number) => {
    const { body, at } = row;
    const [a, b] = [((axis + 1) % 3) as 0 | 1 | 2, ((axis + 2) % 3) as 0 | 1 | 2];
    const edge = (i: 0 | 1 | 2, end: 0 | 1) => {
      let [from, to] = [row.lo[i], row.hi[i]];
      let open = end ? at[i] + 1 < body.hi[i] : at[i] > body.lo[i];
      if (i === 0 && part) {
        const cell = (to - from) / (body.hi[0] - body.lo[0]);
        [from, to] = [from + (part[0] - body.lo[0]) * cell, from + (part[1] - body.lo[0]) * cell];
        open = end ? part[1] < body.hi[0] : part[0] > body.lo[0];
      }
      const gap = open ? -join : inset;
      return end ? to - gap : from + gap;
    };
    return CORNERS.map(([u, v]) => {
      const point: Cell = [0, 0, 0];
      point[axis] = direction[axis] > 0 ? row.hi[axis] : row.lo[axis];
      point[a] = edge(a, u);
      point[b] = edge(b, v);
      return project(point);
    });
  };

  const shapes: Shape[] = [];
  const targets: Target[] = [];
  const rows = rowsOf(world, direction);
  const lastRow = new Map<Body, number>();
  rows.forEach(({ body }, index) => lastRow.set(body, index));
  for (let start = 0; start < rows.length;) {
    const { body } = rows[start]!;
    let end = start;
    let gap = '';
    const faces = ['', '', ''];
    const draw = (axis: 0 | 1 | 2, row: Row, part?: [number, number]) => {
      if (Math.abs(direction[axis]) < 0.02) return;
      gap += pathOf(quad(axis, row, part, 0.03, 0), true);
      faces[axis] += pathOf(quad(axis, row, part, 0.075, 0.06), true);
      targets.push({ key: body.key, points: quad(axis, row, part, 0, 0) });
    };
    for (; end < rows.length && rows[end]!.body === body; end++) {
      const row = rows[end]!;
      if (row.shows.end) draw(0, row);
      for (const part of row.shows.flat) draw(1, row, part);
      for (const part of row.shows.upright) draw(2, row, part);
    }
    let opacity = 1;
    if (body.leaves) opacity = body.shown;
    else if (body.from > 0 && body.drop > 0) opacity = Math.min(1, Math.max(0, (body.from - body.drop) / 1.2));
    const id = `${body.key}${body.leaves ? ':left' : ''}:${rows[start]!.at.join()}`;
    const common = { key: body.key, opacity };
    if (gap) shapes.push({ ...common, id: `${id}:gap`, d: gap, paint: { type: 'gap' }, line: camera.size * 0.06 });
    for (const axis of AXES)
      if (faces[axis])
        shapes.push({
          ...common,
          id: `${id}:${axis}`,
          d: faces[axis]!,
          paint: { type: 'face', kind: body.kind, light: LIGHT[axis]! + body.fresh * 0.3 },
          line: camera.size * 0.09,
        });
    const axis = outAxis(body);
    if (body.glyph && lastRow.get(body) === end - 1 && direction[axis] > 0.12)
      shapes.push({ ...common, id: `${id}:glyph`, ...glyphOf(body, body.glyph), paint: { type: 'glyph' } });
    start = end;
  }
  return { shapes, targets };

  function glyphOf(piece: Body, glyph: Glyph) {
    const axis = outAxis(piece);
    const across = axis === 2 ? 0 : 2;
    const middle = AXES.map((i) => (piece.lo[i] + piece.hi[i]) / 2);
    const scale = Math.min(1.7, piece.hi[1] - piece.lo[1], piece.hi[across] - piece.lo[across]);
    const strokes = GLYPHS[glyph].map((stroke) =>
      pathOf(
        stroke.map(([u, v]) => {
          const point: Cell = [middle[0]!, middle[1]! + piece.drop + v * scale, middle[2]!];
          point[axis] = piece.hi[axis] + piece.out;
          point[across] += (axis === 2 ? u : -u) * scale;
          return project(point);
        }),
        false,
      ),
    );
    return { d: strokes.join(''), line: camera.size * 0.1 * Math.sqrt(scale) };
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

/** The piece under a finger. A finger is larger than a small piece: the nearest one in `slop` points counts. */
export function pieceAt(targets: readonly Target[], at: Point, slop = 22): string | undefined {
  let near: { key: string; distance: number } | undefined;
  for (let index = targets.length - 1; index >= 0; index--) {
    const { key, points } = targets[index]!;
    if (isInside(at, points)) return key;
    const x = points.reduce((sum, point) => sum + point[0], 0) / points.length;
    const y = points.reduce((sum, point) => sum + point[1], 0) / points.length;
    const distance = Math.hypot(at[0] - x, at[1] - y);
    if (distance <= slop && (!near || distance < near.distance)) near = { key, distance };
  }
  return near?.key;
}
