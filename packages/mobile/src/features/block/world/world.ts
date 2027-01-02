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
import { coversOf, shownFrom } from './sight';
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
  /** It is in front of the piece that the person opened: it is almost clear, as a ghost. */
  veiled: boolean;
  /** 1 for a piece that is there, then 0 when it leaves. */
  shown: number;
  /** From -1 to 1: 1 for the piece that the person looks at, and -1 for the others meanwhile. 0: nobody chose one. */
  lit: number;
  /** The seconds since its merge started, and less than 0 before. Undefined: no merge goes on. */
  merge: number | undefined;
  /** 1 when it changes its state, then 0: the flash hides the change of its color. */
  flash: number;
  /** From 0 to 1: the light of a merge near it that goes through the block. */
  wave: number;
  leaves: boolean;
}

/** The light that a merge sends through the block. */
interface Wave {
  from: Cell;
  age: number;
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

/** What is around the building: nothing, or an island with a garden. */
export type Room = 'none' | 'garden';

export interface Focus {
  key: string;
  /** In points, as `camera.y`. */
  top: number;
  bottom: number;
}

export interface World {
  screen: { width: number; height: number };
  plan: Plan;
  bodies: Body[];
  /** The building is on an island, with trees and roofs over it: it needs more room on the screen. */
  room: Room;
  /** How many times the person arranged the block: each time gives other places. */
  arrangement: number;
  /** The piece that the person opened, and the part of the screen that is free for it. */
  focus: Focus | undefined;
  /** The side from which the pieces in front of the open piece are almost clear. */
  veiledFrom: number | undefined;
  /** How much the person made the block larger with two fingers. 1: the whole block is on the screen. */
  zoom: number;
  /** The speed of a turn that the finger started, in radians in a second. */
  spin: number;
  camera: Camera;
  aim: Camera;
  /** The block goes down a little when a piece falls on it, in points. */
  dip: number;
  dipSpeed: number;
  waves: Wave[];
  /** The seconds before the block goes back to what waits, after the last merge. */
  returns: number;
}

const GRAVITY = 2_600;
const GHOST = 0.14;
// Red comes out the most: a large piece that can wait must not be louder than a small one that needs the person.
export const OUT: Record<Kind, number> = { needs: 0.52, ready: 0.24, progress: 0, draft: 0, merged: 0 };
/** A merge: the piece comes out, then it goes home in the building. In seconds, and in cells. */
export const MERGE = { start: -0.35, pull: 0.5, hit: 0.64, far: 0.8, apart: 0.45, all: 2, stay: 1.6 } as const;
/** The seconds that the light takes for a cell, and the ones that it stays on a piece. */
const WAVE = { cell: 0.075, stay: 0.55 } as const;
const FLASH = { merge: 1, change: 0.55, time: 1.1 } as const;
/** How much a piece waits for the person. */
const weightOf = ({ kind }: Item) => ({ needs: 5, ready: 1, progress: 0, draft: 0, merged: 0 })[kind];
const staying = (world: World) => world.bodies.filter((body) => !body.leaves);
const groundFor = (items: readonly Item[]) => groundOf(items.map(({ lines }) => cubesOf(lines)));

/** The room over the building and under it, in cells. */
const ROOMS: Record<Room, { over: number; under: number; beside: number }> = {
  none: { over: 0, under: 0, beside: 0 },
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
  veiled: false,
  shown: 1,
  lit: 0,
  merge: undefined,
  flash: 0,
  wave: 0,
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
  return {
    screen,
    plan,
    bodies,
    room: 'none',
    arrangement,
    focus: undefined,
    veiledFrom: undefined,
    zoom: 1,
    spin: 0,
    camera,
    aim: { ...camera },
    dip: 0,
    dipSpeed: 0,
    waves: [],
    returns: 0,
  };
}

/** The same block on a screen of another size, such as after a turn of the phone. */
export function resizeWorld(world: World, screen: World['screen']): void {
  world.screen = screen;
  world.zoom = 1;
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

/** The camera goes to the face where the most pieces wait for the person. It stays on what the person looks at. */
export function faceWorld(world: World): void {
  if (world.focus || world.zoom > 1) return;
  turnTo(world, bestFace(staying(world), world.plan));
}

/** Turns to the face that shows the most of the pieces that are behind and that wait for the person. */
export function turnBehind(world: World): void {
  turnTo(world, bestFace(waitingBehind(world), world.plan));
}

/** A merge is a moment to see: the block turns to it if this face does not show it. */
function faceMerges(world: World, merging: readonly Body[]): void {
  if (world.focus || world.zoom > 1) return;
  const face = faceOf(world.aim.yaw);
  if (merging.every((body) => showsFrom(body, world.plan, face))) return;
  const counts = FACES.map((at) => merging.filter((body) => showsFrom(body, world.plan, at)).length);
  turnTo(world, counts.indexOf(Math.max(...counts)));
}

/** The person did not leave the block between two faces. */
const isOnFace = ({ aim }: World) => Math.abs(aim.yaw - YAW - Math.round((aim.yaw - YAW) / QUARTER) * QUARTER) < 0.01;

/** Turns to a face by the shortest way. */
function turnTo(world: World, face: number): void {
  const yaw = YAW + face * QUARTER;
  world.spin = 0;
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
  const whole = cameraOf(world);
  const { focus } = world;
  const body = openBody(world);
  if (focus && body) world.aim = { ...world.aim, ...closeUp(body, focus, whole.size) };
  else if (world.zoom === 1) world.aim = { ...world.aim, size: whole.size, y: whole.y, middle: whole.middle };
}

/** The camera in front of one piece, with its neighbors around it. */
function closeUp({ cells }: Body, { top, bottom }: Focus, whole: number): Pick<Camera, 'size' | 'y' | 'middle'> {
  const edge = (axis: 0 | 1 | 2) => {
    const places = cells.map((cell) => cell[axis]);
    return [Math.min(...places), Math.max(...places) + 1] as const;
  };
  const [x, y, z] = [edge(0), edge(1), edge(2)];
  const piece = screenSize({ x, z, height: y[1] - y[0] });
  const size = Math.max(whole, Math.min(whole * 2.6, ((bottom - top) * 0.62) / piece.height));
  const middle: Cell = [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2];
  return { size, y: (top + bottom) / 2, middle };
}

const openBody = (world: World) => world.focus && staying(world).find(({ key }) => key === world.focus?.key);

/** Makes the pieces almost clear that hide the open piece from this side. No piece moves. */
function veil(world: World): void {
  const body = openBody(world);
  world.veiledFrom = world.focus && faceOf(world.aim.yaw);
  const covers = body && coversOf(body, staying(world), world.plan.n, faceOf(world.aim.yaw));
  for (const one of world.bodies) one.veiled = covers?.has(one) ?? false;
}

/** The part of the best face that the face of now must show, or the block turns. */
const NEARLY = 0.8;

/** The camera goes to a piece, or back to the whole block. It turns only if another face shows much more of the piece. */
export function focusWorld(world: World, focus: Focus | undefined): void {
  const isSame = world.focus?.key === focus?.key;
  world.focus = focus;
  world.zoom = 1;
  aimAtBlock(world);
  const body = openBody(world);
  if (body && !isSame) {
    const now = faceOf(world.aim.yaw);
    const shown = shownFrom(body, staying(world), world.plan.n);
    const most = Math.max(...shown);
    const face = [now, (now + 1) % 4, (now + 3) % 4, (now + 2) % 4].find((at) => shown[at]! >= most * NEARLY);
    turnTo(world, face ?? now);
  }
  veil(world);
}

const MAX_ZOOM = 4;
/** Under this zoom, the person meant to see the whole block again. */
const SMALL_ZOOM = 1.15;

type Point = readonly [x: number, y: number];

/**
 * Two fingers make the block larger around the point between them (`at`), and take it with them (`move`), in points.
 * The camera looks at another point of the block, so a turn is around what the person looks at.
 */
export function zoomWorld(world: World, factor: number, at: Point, move: Point): void {
  const zoom = Math.max(1, Math.min(MAX_ZOOM, world.zoom * factor));
  const scale = zoom / world.zoom;
  world.zoom = zoom;
  if (zoom === 1 && !world.focus) return aimAtBlock(world);
  const { camera, screen, bodies, plan } = world;
  const size = camera.size * scale;
  const height = Math.max(1, ...bodies.flatMap(({ cells }) => cells.map((cell) => cell[1] + 1)));
  // A part of the block always stays on the screen.
  const half = (height * size) / 2;
  const y = Math.max(
    screen.height * 0.4 - half,
    Math.min(screen.height * 0.6 + half, at[1] + (camera.y - at[1]) * scale + move[1]),
  );
  const beside = at[0] - screen.width / 2;
  const [right, toward] = [Math.cos(camera.yaw), -Math.sin(camera.yaw)];
  const [x, , z] = camera.middle;
  // How far the camera looks beside the heart of the block, in cells.
  const from = (x - plan.n / 2) * right + (z - plan.n / 2) * toward;
  const far = plan.n * 0.7;
  const to = Math.max(-far, Math.min(far, from + beside / camera.size - (beside + move[0]) / size));
  const middle: Cell = [x + right * (to - from), camera.middle[1], z + toward * (to - from)];
  Object.assign(camera, { size, y, middle });
  Object.assign(world.aim, { size, y, middle });
}

/** Shows the whole block again, or the piece that the person opened. */
export function resetZoom(world: World): void {
  world.zoom = 1;
  aimAtBlock(world);
}

/** The fingers leave the block: a small zoom closes. */
export function endZoom(world: World): void {
  if (world.zoom > 1 && world.zoom < SMALL_ZOOM) resetZoom(world);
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
    next.delete(body.key);
    if (item.kind === 'merged' && body.kind !== 'merged') {
      body.merge ??= MERGE.start;
      if (item.mergedAt) body.mergedAt = item.mergedAt;
      continue;
    }
    body.merge = undefined;
    if (item.kind !== body.kind && (item.kind === 'needs' || item.kind === 'ready')) body.flash = FLASH.change;
    body.kind = item.kind;
    if (item.kind !== 'merged') body.lines = item.lines;
    if (item.mergedAt) body.mergedAt = item.mergedAt;
    body.ghost = item.ghost ?? false;
    if (item.glyph) body.glyph = item.glyph;
    else delete body.glyph;
    if (item.pace) body.pace = item.pace;
    else delete body.pace;
  }
  let count = 0;
  for (const item of items) {
    if (!next.has(item.key)) continue;
    const body = bodyOf(item, placeFor(item, staying(world), world.plan, world.arrangement), world.plan);
    lift(world, body, count++ * 0.13);
    world.bodies.push(body);
  }
  tidy(world);
  // Another piece can now be in front of the open one.
  world.veiledFrom = undefined;
  aimAtBlock(world);
  const merging = staying(world).filter(({ merge }) => merge !== undefined);
  // Many merges come one after the other, in a short time.
  const step = Math.min(MERGE.apart, MERGE.all / Math.max(1, merging.length));
  merging.forEach((body, index) => {
    if (body.merge === MERGE.start) body.merge -= index * step;
  });
  // A block that the person turned stays as it is: the screen turns it back later.
  if (!isOnFace(world)) return;
  if (merging.length > 0) faceMerges(world, merging);
  else faceWorld(world);
}

function toMerged(body: Body): void {
  body.kind = 'merged';
  body.merge = undefined;
  delete body.glyph;
  delete body.pace;
}

/** Moves a piece that merges. It returns true when it hits the building. */
function stepMerge(body: Body, dt: number): boolean {
  const before = body.merge!;
  const age = before + dt;
  body.merge = age;
  body.outSpeed = 0;
  if (age <= 0) return false;
  const rest = OUT[body.kind];
  if (age < MERGE.pull) {
    const part = 1 - (1 - age / MERGE.pull) ** 3;
    body.out = Math.max(body.out, rest + (MERGE.far - rest) * part);
    return false;
  }
  const part = Math.min(1, (age - MERGE.pull) / (MERGE.hit - MERGE.pull));
  body.out = MERGE.far * (1 - part * part);
  return part === 1;
}

const meanOf = ({ cells }: Place): Cell => {
  const mean = (axis: 0 | 1 | 2) => cells.reduce((sum, cell) => sum + cell[axis], 0) / cells.length;
  return [mean(0), mean(1), mean(2)];
};

/** Moves the light of the merges. It returns true while there is some. */
function stepWaves(world: World, dt: number): boolean {
  if (world.waves.length === 0) return false;
  for (const wave of world.waves) wave.age += dt;
  let isLit = false;
  for (const body of world.bodies) {
    const at = meanOf(body);
    body.wave = 0;
    for (const { from, age } of world.waves) {
      const far = Math.hypot(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
      const part = (age - far * WAVE.cell) / WAVE.stay;
      if (part >= 1) continue;
      isLit = true;
      // The light is weaker far from the merge.
      if (part > 0) body.wave = Math.max(body.wave, Math.sin(part * Math.PI) / (1 + far * 0.12));
    }
  }
  if (!isLit) world.waves = [];
  return true;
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

function litOf({ focus }: World, { key }: Body): number {
  if (!focus) return 0;
  return focus.key === key ? 1 : -1;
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
  if (calm || dragged) world.spin = 0;
  if (world.spin !== 0) {
    camera.yaw += world.spin * dt;
    aim.yaw = camera.yaw;
    world.spin *= Math.exp(-dt * SPIN.slow);
    if (Math.abs(world.spin) < SPIN.end) world.spin = 0;
    moves = true;
  }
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

  // The person can turn the block while a piece is open.
  if (world.focus && faceOf(aim.yaw) !== world.veiledFrom) veil(world);

  let left = false;
  let hit = 0;
  let isMergeDone = false;
  for (const body of world.bodies) {
    if (body.leaves) {
      body.shown = calm ? 0 : Math.max(0, body.shown - dt * 4.5);
      left ||= body.shown === 0;
      moves = true;
      continue;
    }
    body.solid = toward(body.solid, body.ghost || body.veiled ? GHOST : 1);
    body.lit = toward(body.lit, litOf(world, body));
    if (body.merge !== undefined) {
      moves = true;
      if (calm) toMerged(body);
      // A piece that still falls merges after its fall.
      else if (body.drop === 0 && body.wait <= 0 && stepMerge(body, dt)) {
        toMerged(body);
        body.flash = FLASH.merge;
        world.waves.push({ from: meanOf(body), age: 0 });
        world.dipSpeed += 70;
        isMergeDone = true;
      }
    }
    if (body.flash > 0) {
      body.flash = calm ? 0 : Math.max(0, body.flash - dt / FLASH.time);
      moves = true;
    }
    const gap = body.merge === undefined ? OUT[body.kind] - body.out : 0;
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
  if (calm) {
    world.waves = [];
    for (const body of world.bodies) body.wave = 0;
  } else if (stepWaves(world, dt)) moves = true;
  if (isMergeDone && !world.bodies.some(({ merge }) => merge !== undefined)) world.returns = MERGE.stay;
  if (world.returns > 0) {
    world.returns -= dt;
    moves = true;
    if (world.returns <= 0 && !dragged && isOnFace(world)) faceWorld(world);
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
    world.veiledFrom = undefined;
    aimAtBlock(world);
    moves = true;
  }
  return moves;
}

/** The turn of a finger, in radians for a point. */
const TURN = 0.011;
/** How fast a turn slows down, the speed where it stops, and the highest speed. */
const SPIN = { slow: 3.6, end: 0.06, most: 9 } as const;

/** The finger leaves the block at this speed, in points in a second: the block goes on, then slows down. */
export function spinWorld(world: World, speed: number): void {
  const spin = -speed * TURN;
  world.spin = Math.abs(spin) < 0.4 ? 0 : Math.max(-SPIN.most, Math.min(SPIN.most, spin));
}

/** Turns the camera with the finger, by a move in points. */
export function turnWorld(world: World, dx: number, dy: number): void {
  const { camera, aim } = world;
  camera.yaw -= dx * TURN;
  camera.pitch = Math.max(0.1, Math.min(1.15, camera.pitch + dy * 0.009));
  aim.yaw = camera.yaw;
  aim.pitch = camera.pitch;
}
