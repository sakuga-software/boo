import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { groupOf } from '@/features/pulls/list/triage';
import { reportKey } from '@/features/pulls/view';
import { PITCH, Plan, YAW } from './city';
import {
  cellSize,
  exitsOf,
  extentOf,
  fallOf,
  fullnessOf,
  groundOf,
  isOnGround,
  MAX_GROUND,
  placeOf,
  screenSize,
  SLIM,
  type Place,
  type Side,
} from './layout';
import { cubesOf, familyOf, keyOf, type Cell, type Family } from './shape';

export const KINDS = ['needs', 'ready', 'progress', 'draft', 'merged'] as const;
export type Kind = (typeof KINDS)[number];
export type Glyph = 'cross' | 'pencil' | 'warn' | 'check';

/** A pull request as a piece of the block. */
export interface Item {
  key: string;
  kind: Kind;
  glyph?: Glyph;
  lines: number;
  family: Family;
  seed: number;
  /** The last commit is of the last hour, or older than a day: the piece is brighter, or darker. */
  pace?: 'fast' | 'slow';
  /** For a merged pull request. */
  mergedAt?: string;
  /** The person hides it: the piece stays at its place, almost clear, so nothing moves. */
  ghost?: boolean;
}

const GLYPHS: Record<string, Glyph> = { 'checks failing': 'cross', 'changes requested': 'pencil' };

const linesOf = (changes: { additions: number; deletions: number } | null | undefined) =>
  changes ? changes.additions + changes.deletions : undefined;

function paceOf(idleMinutes: number | null): Item['pace'] {
  if (idleMinutes === null) return undefined;
  if (idleMinutes < 60) return 'fast';
  return idleMinutes > 24 * 60 ? 'slow' : undefined;
}

/** The piece of an open pull request. One that left the list has none here: `merged.ts` keeps the merged ones. */
export function itemOf(report: PullRequestReport): Item | undefined {
  const { state, number } = report;
  if (state === 'closed' || state === 'merged') return undefined;
  const item = {
    key: reportKey(report),
    lines: linesOf(report.changes) ?? 0,
    family: familyOf(report.title),
    seed: number,
  };
  if (report.isDraft) return { ...item, kind: 'draft' };
  const group = groupOf(report);
  if (group === 'needs') return { ...item, kind: 'needs', glyph: GLYPHS[state] ?? 'warn' };
  if (group === 'ready') return { ...item, kind: 'ready', glyph: 'check' };
  const pace = paceOf(report.idleMinutes);
  return { ...item, kind: 'progress', ...(pace && { pace }) };
}

/** The order of the first block: the same list always gives the same block. */
export const itemsOf = (reports: readonly PullRequestReport[]): Item[] =>
  reports.flatMap((report) => itemOf(report) ?? []).sort((a, b) => a.seed - b.seed || (a.key < b.key ? -1 : 1));

export interface Body extends Place, Item {
  /** The side where the piece sticks out, and the free cells where it does. */
  side: Side;
  exits: readonly Cell[];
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
  /** 1 for a full piece, less for a ghost. */
  solid: number;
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

/** What is around the building: nothing, an island with lamps, or an island with a garden. */
export type Room = 'none' | 'island' | 'garden';

export interface World {
  screen: { width: number; height: number };
  plan: Plan;
  bodies: Body[];
  /** The building is on an island, with trees and roofs over it: it needs more room on the screen. */
  room: Room;
  /** How many times the person arranged the block: each time gives other places. */
  arrangement: number;
  camera: Camera;
  aim: Camera;
  /** The block goes down a little when a piece falls on it, in points. */
  dip: number;
  dipSpeed: number;
}

const GRAVITY = 2_600;
const GHOST = 0.14;
// Red comes out the most: a large piece that can wait must not be louder than a small one that needs the person.
export const OUT: Record<Kind, number> = { needs: 0.52, ready: 0.24, progress: 0, draft: 0, merged: 0 };
/** How much a piece waits for the person. */
const weightOf = ({ kind }: Item) => ({ needs: 5, ready: 1, progress: 0, draft: 0, merged: 0 })[kind];
const staying = (world: World) => world.bodies.filter((body) => !body.leaves);
const groundFor = (items: readonly Item[]) => groundOf(items.map(({ lines }) => cubesOf(lines)));

/** The room over the building and under it, in cells. */
const ROOMS: Record<Room, { over: number; under: number; beside: number }> = {
  none: { over: 0, under: 0, beside: 0 },
  island: { over: 1, under: 1.3, beside: 0.5 },
  garden: { over: 1.5, under: 2.9, beside: 1.5 },
};

function cameraOf({ plan, screen, bodies, room }: Pick<World, 'plan' | 'screen' | 'bodies' | 'room'>): Camera {
  const extent = extentOf(
    bodies.filter((body) => !body.leaves),
    plan.n,
  );
  const { over, under, beside } = ROOMS[room];
  const around = {
    x: [extent.x[0] - beside, extent.x[1] + beside],
    z: [extent.z[0] - beside, extent.z[1] + beside],
    height: extent.height + over + under,
  } as const;
  const size = cellSize(around, screen);
  // The base stays on the same line of the screen: the block grows up.
  const foot =
    screen.height * 0.93 -
    size * (under * Math.cos(PITCH) + (screenSize(around).width - screenSize(extent).width) * 0.2);
  const y = foot - (size * screenSize(extent).height) / 2;
  const middle: Cell = [(extent.x[0] + extent.x[1]) / 2, extent.height / 2, (extent.z[0] + extent.z[1]) / 2];
  return { yaw: YAW, pitch: PITCH, size, y, middle };
}

const bodyOf = (item: Item, place: Place, plan: Plan): Body => ({
  ...item,
  ...place,
  ...exitsOf(place, plan),
  out: OUT[item.kind],
  outSpeed: 0,
  drop: 0,
  dropSpeed: 0,
  from: 0,
  wait: 0,
  fresh: 0,
  solid: item.ghost ? GHOST : 1,
  shown: 1,
  leaves: false,
});

const placeFor = (item: Item, bodies: readonly Body[], plan: Plan, arrangement: number, isTop = false) =>
  placeOf(
    {
      family: item.family,
      count: cubesOf(item.lines),
      seed: item.seed + arrangement * 7_919,
      inFront: weightOf(item) > 0,
      isTop,
    },
    bodies,
    plan,
  );

const planFor = (items: readonly Item[], arrangement: number) => new Plan(groundFor(items), arrangement);

function build(items: readonly Item[], plan: Plan, arrangement: number): Body[] {
  const bodies: Body[] = [];
  items.forEach((item, index) => {
    const isTop = index >= items.length * 0.75;
    bodies.push(bodyOf(item, placeFor(item, bodies, plan, arrangement, isTop), plan));
  });
  return bodies;
}

export function createWorld(items: readonly Item[], screen: World['screen']): World {
  const plan = planFor(items, 0);
  return start(build(items, plan, 0), plan, 0, screen);
}

/** A block from pieces that have their places. */
export const worldOf = (pieces: readonly (Item & Place)[], plan: Plan, arrangement: number, screen: World['screen']) =>
  start(
    pieces.map((piece) => bodyOf(piece, piece, plan)),
    plan,
    arrangement,
    screen,
  );

function start(bodies: Body[], plan: Plan, arrangement: number, screen: World['screen']): World {
  const camera = cameraOf({ plan, bodies, screen, room: 'none' });
  camera.yaw = YAW + bestFace(bodies, plan) * QUARTER;
  return { screen, plan, bodies, room: 'none', arrangement, camera, aim: { ...camera }, dip: 0, dipSpeed: 0 };
}

/** The same block on a screen of another size, such as after a turn of the phone. */
export function resizeWorld(world: World, screen: World['screen']): void {
  world.screen = screen;
  aimAtBlock(world);
  Object.assign(world.camera, { size: world.aim.size, y: world.aim.y, middle: world.aim.middle });
}

/** A skin needs more room around the building than the plain cubes. */
export function dressWorld(world: World, room: Room): void {
  if (world.room === room) return;
  world.room = room;
  aimAtBlock(world);
}

// A face is a point of view on two sides and the top. There are four, one for each quarter of a turn.
const QUARTER = Math.PI / 2;
const faceOf = (yaw: number) => ((Math.round((yaw - YAW) / QUARTER) % 4) + 4) % 4;

const FACES = [0, 1, 2, 3];

const showsFrom = ({ cells }: Place, plan: Plan, face: number) => cells.some((cell) => plan.isSeen(...cell, face));

/** The face with the most pieces that wait for the person. */
function bestFace(bodies: readonly Body[], plan: Plan): number {
  const scores = FACES.map((face) =>
    bodies.reduce((sum, body) => sum + (weightOf(body) > 0 && showsFrom(body, plan, face) ? weightOf(body) : 0), 0),
  );
  return scores.indexOf(Math.max(...scores));
}

/** The camera goes to the face where the most pieces wait for the person. */
export function faceWorld(world: World): void {
  turnTo(world, bestFace(staying(world), world.plan));
}

/** Turns to the face that shows the most of the pieces that are behind and that wait for the person. */
export function turnBehind(world: World): void {
  turnTo(world, bestFace(waitingBehind(world), world.plan));
}

/** Turns to a face by the shortest way. */
function turnTo(world: World, face: number): void {
  const yaw = YAW + face * QUARTER;
  world.aim.yaw = yaw + Math.round((world.camera.yaw - yaw) / (4 * QUARTER)) * 4 * QUARTER;
  world.aim.pitch = PITCH;
}

/** The pieces that wait for the person and that this face does not show. */
export function waitingBehind(world: World): Body[] {
  const face = faceOf(world.aim.yaw);
  return staying(world).filter((body) => weightOf(body) > 0 && !showsFrom(body, world.plan, face));
}

/** Puts a piece above the screen: it falls to its place after `wait` seconds. */
function lift(world: World, body: Body, wait: number): void {
  const cos = Math.cos(world.camera.pitch) * world.camera.size;
  const top = Math.max(...body.cells.map((cell) => cell[1])) + 1;
  const above = world.camera.y - (top - world.camera.middle[1]) * cos;
  Object.assign(body, { drop: Math.max(2, (above + 70) / cos), dropSpeed: 0, wait, fresh: 1, out: 0, outSpeed: 0 });
  body.from = body.drop;
}

/** The other pieces fall in the place of the pieces that left. */
function settle(world: World): void {
  const bodies = staying(world);
  const low = (body: Body) => Math.min(...body.cells.map((cell) => cell[1]));
  // A piece can lose what holds it beside when its neighbor falls: then it falls too.
  for (let moves = true; moves;) {
    moves = false;
    for (const body of [...bodies].sort((a, b) => low(a) - low(b))) {
      const others = bodies.filter((other) => other !== body);
      const count = fallOf(body, others, world.plan);
      if (count === 0) continue;
      moves = true;
      body.cells = body.cells.map(([x, y, z]): Cell => [x, y - count, z]);
      if (body.drop === 0) body.from = 0;
      body.drop += count;
    }
  }
  const used = new Set(bodies.flatMap(({ cells }) => cells.map((cell) => keyOf(...cell))));
  for (const body of bodies)
    Object.assign(
      body,
      exitsOf(body, world.plan, (cell) => used.has(keyOf(...cell))),
    );
}

function aimAtBlock(world: World): void {
  const { size, y, middle } = cameraOf(world);
  world.aim = { ...world.aim, size, y, middle };
}

/**
 * Gives the new list to the block. A new pull request falls on it, one that left the list leaves, and one
 * that changes its state changes its color and goes in or out. `partial`: the list misses some merges, so a
 * piece that is not in it stays.
 */
export function syncWorld(world: World, items: readonly Item[], partial = false): void {
  if (staying(world).length === 0) world.plan = planFor(items, world.arrangement);
  const next = new Map(items.map((item) => [item.key, item]));
  for (const body of staying(world)) {
    const item = next.get(body.key);
    // A pull request that grew leaves its place, then falls again with its new size. A merge moves nothing.
    const grew = item && item.kind !== 'merged' && cubesOf(item.lines) !== cubesOf(body.lines);
    if (!item && partial) continue;
    if (!item || grew) {
      body.leaves = true;
      continue;
    }
    body.kind = item.kind;
    if (item.kind !== 'merged') body.lines = item.lines;
    if (item.mergedAt) body.mergedAt = item.mergedAt;
    body.ghost = item.ghost ?? false;
    if (item.glyph) body.glyph = item.glyph;
    else delete body.glyph;
    if (item.pace) body.pace = item.pace;
    else delete body.pace;
    next.delete(body.key);
  }
  let count = 0;
  for (const item of items) {
    if (!next.has(item.key)) continue;
    const body = bodyOf(item, placeFor(item, staying(world), world.plan, world.arrangement), world.plan);
    lift(world, body, count++ * 0.13);
    world.bodies.push(body);
  }
  tidy(world);
  aimAtBlock(world);
  // A block that the person turned stays as it is: the screen turns it back later.
  if (Math.abs(world.aim.yaw - YAW - Math.round((world.aim.yaw - YAW) / QUARTER) * QUARTER) < 0.01) faceWorld(world);
}

/** The tower is too slim or too flat, or it has holes on its sides: the pieces grow again, in the same order. */
function tidy(world: World): void {
  const bodies = staying(world);
  if (bodies.length === 0) return;
  const { n } = world.plan;
  const floors = bodies.reduce((sum, { cells }) => sum + cells.length, 0) / (n * n);
  // The limits are far apart, so the tower keeps its ground for a long time.
  const isOut = n > MAX_GROUND || floors > n * SLIM * 1.2 || floors < n * 0.9;
  if ((isOut && groundFor(bodies) !== n) || fullnessOf(bodies, world.plan) < FULL || !isOnGround(bodies))
    rebuild(world, bodies);
}

/** With less than this part of its sides full, the block is not clean. */
const FULL = 0.75;

/**
 * Builds the block again, for a person who asks for it: the pieces go, then they fall one after the other in
 * the order of `items`, with other shapes at other places.
 */
export function arrangeWorld(world: World, items: readonly Item[]): void {
  world.arrangement++;
  rebuild(world, items);
}

function rebuild(world: World, items: readonly Item[]): void {
  for (const body of world.bodies) body.leaves = true;
  world.plan = planFor(items, world.arrangement);
  const bodies = build(items, world.plan, world.arrangement);
  // About 1.5 s for the whole block, whatever its size.
  const step = Math.min(0.08, 1.5 / Math.max(1, bodies.length));
  world.bodies.push(...bodies);
  aimAtBlock(world);
  faceWorld(world);
  bodies.forEach((body, index) => {
    lift(world, body, 0.25 + index * step);
    body.fresh = 0;
  });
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
    body.solid = toward(body.solid, body.ghost ? GHOST : 1);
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
    if (!world.bodies.some((body) => body.leaves)) {
      settle(world);
      tidy(world);
    }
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
