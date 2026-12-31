import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { groupOf } from '../pulls/triage';
import { reportKey } from '../pulls/view';
import { sameDay } from '../ui/time';
import {
  cellSize,
  extentOf,
  faceOf,
  fallOf,
  groundOf,
  PITCH,
  placeOf,
  screenSize,
  YAW,
  type Cell,
  type Place,
} from './layout';

export type Kind = 'needs' | 'ready' | 'progress' | 'draft' | 'merged';
export type Glyph = 'cross' | 'pencil' | 'warn' | 'check';

/** A pull request as a piece of the block. */
export interface Item {
  key: string;
  kind: Kind;
  glyph?: Glyph;
  lines: number;
  seed: number;
}

const GLYPHS: Record<string, Glyph> = { 'checks failing': 'cross', 'changes requested': 'pencil' };

/** The piece of a report. A pull request that was closed, or merged before today, has none. */
export function itemOf(report: PullRequestReport, now: Date): Item | undefined {
  const { state, number, mergedAt } = report;
  if (state === 'closed' || (state === 'merged' && !(mergedAt && sameDay(new Date(mergedAt), now)))) return undefined;
  const lines = (report.changes?.additions ?? 0) + (report.changes?.deletions ?? 0);
  const item = { key: reportKey(report), lines, seed: number };
  if (state === 'merged') return { ...item, kind: 'merged' };
  if (report.isDraft) return { ...item, kind: 'draft' };
  const group = groupOf(report);
  if (group === 'needs') return { ...item, kind: 'needs', glyph: GLYPHS[state] ?? 'warn' };
  return group === 'ready' ? { ...item, kind: 'ready', glyph: 'check' } : { ...item, kind: 'progress' };
}

/** The order of the first block: the same list always gives the same block. */
export const itemsOf = (reports: readonly PullRequestReport[], now: Date): Item[] =>
  reports.flatMap((report) => itemOf(report, now) ?? []).sort((a, b) => a.seed - b.seed || (a.key < b.key ? -1 : 1));

export interface Body extends Place, Item {
  /** How far the piece sticks out, in cells. */
  out: number;
  outSpeed: number;
  /** How high the piece is above its place, in cells. */
  drop: number;
  dropSpeed: number;
  /** The height of the start of its fall. 0: it fell because a piece under it left. */
  from: number;
  /** The seconds before its fall starts. */
  wait: number;
  /** 1 for a new piece, then 0: it is brighter. */
  fresh: number;
  /** 1 for a piece that is there, then 0 when it leaves. */
  shown: number;
  leaves: boolean;
}

export interface Camera {
  yaw: number;
  pitch: number;
  /** The size of a cell on the screen. */
  size: number;
  /** The vertical place of `middle` on the screen. */
  y: number;
  /** The point of the block that the camera looks at. */
  middle: Cell;
}

export interface World {
  screen: { width: number; height: number };
  n: number;
  bodies: Body[];
  camera: Camera;
  aim: Camera;
  /** The block goes down a little when a piece falls on it, in points. */
  dip: number;
  dipSpeed: number;
}

const GRAVITY = 2_600;
const OUT: Record<Kind, number> = { needs: 0.62, ready: 0.34, progress: 0, draft: 0, merged: 0 };
const staying = (world: World) => world.bodies.filter((body) => !body.leaves);
const faceOfItem = (item: Item) => faceOf(item.lines, item.seed + item.lines);

function cameraOf({ n, screen, bodies }: Pick<World, 'n' | 'screen' | 'bodies'>): Camera {
  const found = extentOf(bodies.filter((body) => !body.leaves));
  const extent = { ...found, height: Math.max(1, found.height) };
  const size = cellSize(n, extent, screen);
  // The base stays on the same line of the screen: the block grows up.
  const y = screen.height * 0.93 - (size * screenSize(n, extent).height) / 2;
  const middle: Cell = [(n + extent.left) / 2, extent.height / 2, (n + extent.back) / 2];
  return { yaw: YAW, pitch: PITCH, size, y, middle };
}

const bodyOf = (item: Item, place: Place): Body => ({
  ...item,
  ...place,
  out: OUT[item.kind],
  outSpeed: 0,
  drop: 0,
  dropSpeed: 0,
  from: 0,
  wait: 0,
  fresh: 0,
  shown: 1,
  leaves: false,
});

const areaOf = (items: readonly Item[]) =>
  items.reduce((sum, item) => sum + faceOfItem(item)[0] * faceOfItem(item)[1], 0);

/** A block built again would have cells this many times larger: its tower is too high for its ground. */
const TOO_HIGH = 1.2;

function build(items: readonly Item[], screen: World['screen']) {
  const n = groundOf(areaOf(items), screen);
  const bodies: Body[] = [];
  for (const item of items) bodies.push(bodyOf(item, placeOf(faceOfItem(item), item.seed, bodies, n)));
  return { n, bodies };
}

export function createWorld(items: readonly Item[], screen: World['screen']): World {
  const { n, bodies } = build(items, screen);
  const camera = cameraOf({ n, bodies, screen });
  return { screen, n, bodies, camera, aim: { ...camera }, dip: 0, dipSpeed: 0 };
}

/** The other pieces fall in the place of the pieces that left. */
function settle(world: World): void {
  const bodies = staying(world);
  for (const body of [...bodies].sort((a, b) => a.lo[1] - b.lo[1])) {
    const count = fallOf(
      body,
      bodies.filter((other) => other !== body),
    );
    if (count === 0) continue;
    body.lo = [body.lo[0], body.lo[1] - count, body.lo[2]];
    body.hi = [body.hi[0], body.hi[1] - count, body.hi[2]];
    if (body.drop === 0) body.from = 0;
    body.drop += count;
  }
}

function aimAtBlock(world: World): void {
  const { size, y, middle } = cameraOf(world);
  world.aim = { ...world.aim, size, y, middle };
}

/**
 * Gives the new list to the block. A new pull request falls on it, one that left the list leaves, and one
 * that changes its state changes its color and goes in or out.
 */
export function syncWorld(world: World, items: readonly Item[]): void {
  if (staying(world).length === 0) world.n = groundOf(areaOf(items), world.screen);
  const next = new Map(items.map((item) => [item.key, item]));
  for (const body of staying(world)) {
    const item = next.get(body.key);
    const [width, height] = item ? faceOfItem(item) : [0, 0];
    const [before, beforeHeight] = faceOfItem(body);
    // A pull request that grew leaves its place, then falls again with its new size.
    if (!item || width !== before || height !== beforeHeight) body.leaves = true;
    else {
      body.kind = item.kind;
      body.lines = item.lines;
      if (item.glyph) body.glyph = item.glyph;
      else delete body.glyph;
      next.delete(body.key);
    }
  }
  let count = 0;
  const cos = Math.cos(world.camera.pitch) * world.camera.size;
  for (const item of items) {
    if (!next.has(item.key)) continue;
    const place = placeOf(faceOfItem(item), item.seed, staying(world), world.n);
    const body = bodyOf(item, place);
    const above = world.camera.y - (place.hi[1] - world.camera.middle[1]) * cos;
    body.from = Math.max(2, (above + 70) / cos);
    body.drop = body.from;
    body.wait = count++ * 0.13;
    body.fresh = 1;
    body.out = 0;
    world.bodies.push(body);
  }
  // To build the block again is slow, and it moves every piece: only for a tower.
  if (count > 0 && extentOf(staying(world)).height > world.n * 2.5) {
    const again = build(items, world.screen);
    if (cameraOf({ ...again, screen: world.screen }).size > cameraOf(world).size * TOO_HIGH)
      Object.assign(world, again);
  }
  aimAtBlock(world);
}

/** Moves the world by `dt` seconds. It returns false when nothing moves any more. `calm`: no animation. */
export function stepWorld(world: World, dt: number, calm = false, dragged = false): boolean {
  const { camera, aim } = world;
  let moves = false;
  const toward = (from: number, to: number) => {
    const gap = to - from;
    if (calm || Math.abs(gap) < 0.002) return to;
    moves = true;
    return from + gap * Math.min(1, dt * 9);
  };
  if (!dragged) {
    camera.yaw = toward(camera.yaw, aim.yaw);
    camera.pitch = toward(camera.pitch, aim.pitch);
  }
  camera.size = toward(camera.size, aim.size);
  camera.y = toward(camera.y, aim.y);
  camera.middle = [
    toward(camera.middle[0], aim.middle[0]),
    toward(camera.middle[1], aim.middle[1]),
    toward(camera.middle[2], aim.middle[2]),
  ];

  let left = false;
  let hit = 0;
  for (const body of world.bodies) {
    if (body.leaves) {
      body.shown = calm ? 0 : Math.max(0, body.shown - dt * 4.5);
      left ||= body.shown === 0;
      moves = true;
      continue;
    }
    const gap = OUT[body.kind] - body.out;
    // A piece comes out only after its fall.
    if (body.drop === 0 && (Math.abs(gap) > 0.002 || Math.abs(body.outSpeed) > 0.02)) {
      body.outSpeed += (gap * 420 - body.outSpeed * 26) * dt;
      body.out = calm ? OUT[body.kind] : Math.max(0, body.out + body.outSpeed * dt);
      if (calm) body.outSpeed = 0;
      moves = true;
    }
    if (calm) {
      body.drop = 0;
      body.wait = 0;
      body.fresh = 0;
    } else if (body.wait > 0) {
      body.wait -= dt;
      moves = true;
    } else if (body.drop > 0) {
      body.dropSpeed += (GRAVITY / camera.size) * dt;
      body.drop -= body.dropSpeed * dt;
      moves = true;
      if (body.drop <= 0) {
        const speed = body.dropSpeed * camera.size;
        hit = Math.max(hit, speed);
        body.dropSpeed = speed > 260 ? -body.dropSpeed * 0.17 : 0;
        body.drop = body.dropSpeed < 0 ? 0.001 : 0;
      }
    } else if (body.fresh > 0) {
      body.fresh = Math.max(0, body.fresh - dt / 1.4);
      moves = true;
    }
  }
  if (hit > 260) world.dipSpeed += Math.min(90, hit * 0.07);
  if (world.dip !== 0 || world.dipSpeed !== 0) {
    world.dipSpeed += (-world.dip * 520 - world.dipSpeed * 24) * dt;
    world.dip += world.dipSpeed * dt;
    moves = true;
    if (Math.abs(world.dip) < 0.05 && Math.abs(world.dipSpeed) < 1) {
      world.dip = 0;
      world.dipSpeed = 0;
    }
  }
  if (left) {
    world.bodies = world.bodies.filter((body) => !body.leaves || body.shown > 0);
    if (!world.bodies.some((body) => body.leaves)) settle(world);
    aimAtBlock(world);
    moves = true;
  }
  return moves;
}

/** Turns the camera with the finger, by a move in points. */
export function turnWorld(world: World, dx: number, dy: number): void {
  const { camera, aim } = world;
  camera.yaw -= dx * 0.011;
  camera.pitch = Math.max(0.1, Math.min(1.15, camera.pitch + dy * 0.009));
  aim.yaw = camera.yaw;
  aim.pitch = camera.pitch;
}
