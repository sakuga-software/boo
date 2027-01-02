import { noise } from '../../world/shape';
import type { Color } from '../../skins';
import type { Body, World } from '../../world/world';
import { YAW } from '../../world/city';
import { GROUND } from './island';
import { MODE } from './mode';
import { createPainter, type Mood, type Picture, type Vector } from './painter';
import type { Pen } from './pen';
import { REST, type Part } from './pool';
import type { Realm } from './realm';
import { createShapes, GROUND_ID } from './shapes';
import type { Mesh } from './vertex';
import { moodAt, type Season } from './weather';

// Puts the block in a painted world. The shapes change only when the block changes, or the season.

export interface Scene {
  hour: number;
  season: Season;
  /** In seconds. It moves the air, the water and the lamps. */
  time: number;
  pixels: { width: number; height: number };
  /** See `Frame` in `painter.ts`. */
  detail: number;
  /** The part at the top of the view that the building leaves free, in points. */
  inset: number;
  /** The color of the page under the picture, and the part of the height where the picture goes into it. */
  page: Color;
  foot: number;
  /** No piece moves, and the camera does not turn. */
  isStill: boolean;
  /** The phone asks for less motion: no dust and no lamp, because the time does not move. */
  isCalm?: boolean;
}

/** What a frame leaves for the next one: the shapes of some pieces, or only an effect such as the dust of a fall. */
export type Rest = 'shapes' | 'effect' | undefined;

/** The effects of a moment: the dust of a piece that lands, and the lamps of a merge. */
interface Spark {
  kind: 'dust' | 'lamp';
  at: Vector;
  born: number;
  phase: number;
}
const LIFE = { dust: 0.9, lamp: 9 } as const;
/** The time of a frame for new shapes, in milliseconds. */
const BUDGET = 5;

const topOf = (bodies: readonly Body[]) =>
  Math.max(1, ...bodies.flatMap((body) => body.cells.map((cell) => cell[1] + 1)));

function middleOf({ cells }: Body): Vector {
  const mean = (axis: 0 | 1 | 2) => cells.reduce((sum, cell) => sum + cell[axis] + 0.5, 0) / cells.length;
  return [mean(0), mean(1), mean(2)];
}

/** Writes the place of a piece in a part, so that a frame makes no new object. */
function place(part: Part, body: Body): void {
  const { side, out, leaves, shown, drop, from, wait, solid, fresh, lit, flash, wave } = body;
  let alpha = solid;
  if (wait > 0) alpha = 0;
  else if (leaves) alpha *= shown;
  else if (from > 0 && drop > 0) alpha = Math.min(1, Math.max(0, (from - drop) / 1.2));
  part.drop = drop;
  part.push[0] = side.axis === 0 ? out * side.end : 0;
  part.push[2] = side.axis === 2 ? out * side.end : 0;
  part.scale = leaves ? 0.6 + 0.4 * shown : 1;
  if (leaves) part.middle = middleOf(body);
  part.alpha = alpha;
  part.light = (lit < 0 ? lit * 0.42 : fresh * 0.18 + lit * 0.1) + flash * 0.7;
  part.wave = wave;
}

export function createRealmStage(gl: WebGL2RenderingContext, realm: Realm) {
  const painter = createPainter(gl);
  const shapes = createShapes(realm, painter);
  const parts = new Map<number, Part>([[GROUND_ID, REST]]);
  let high = 1;
  let mood: Mood | undefined;
  let hour = -1;
  let wasStill = false;
  let live: Mesh = realm.newPen().mesh;
  let sparks: Spark[] = [];
  const last = new Map<string, { kind: Body['kind']; drop: number }>();

  /** Finds the pieces that landed and the ones that merged since the last frame. */
  const watch = (bodies: readonly Body[], time: number) => {
    for (const body of bodies) {
      const { key, kind, drop, cells, leaves } = body;
      const was = last.get(key);
      last.set(key, { kind, drop });
      if (!was || leaves) continue;
      if (was.drop > 0.4 && drop <= 0.002) {
        const low = Math.min(...cells.map((cell) => cell[1]));
        for (const [x, y, z] of cells.filter((cell) => cell[1] === low).slice(0, 3))
          for (let index = 0; index < 3; index++) {
            const at: Vector = [x + noise(x, index, 5), y + 0.05, z + noise(z, index, 6)];
            sparks.push({ kind: 'dust', at, born: time, phase: index });
          }
      }
      if (was.kind !== 'merged' && kind === 'merged') {
        const [x, , z] = middleOf(body);
        const top = Math.max(...cells.map((cell) => cell[1])) + 1.2;
        for (const index of [0, 1, 2]) {
          const at: Vector = [x + (index - 1) * 0.5, top, z + (index - 1) * 0.4];
          sparks.push({ kind: 'lamp', at, born: time + index * 0.35, phase: index * 2 });
        }
      }
    }
  };

  const drawSparks = (pen: Pen, time: number) => {
    sparks = sparks.filter(({ kind, born }) => time - born <= LIFE[kind]);
    for (const { kind, at, born, phase } of sparks) {
      const age = time - born;
      const [x, y, z] = at;
      if (age < 0) continue;
      if (kind === 'dust') {
        const part = age / LIFE.dust;
        pen.steam([x, y + part * 0.25, z], 0.12 + part * 0.4, 0.8 * (1 - part), 0.5, 0, [1, 0.96, 0.9]);
        continue;
      }
      const { name, tint, light } = realm.lamp;
      const up: Vector = [x + Math.sin(age * 0.8 + phase) * 0.25 + age * 0.12, y + age * 0.9 + age * age * 0.05, z];
      pen.card(name, up, 0.55, { from: 'middle', tint, glow: 1.2, sway: 0.1, phase, nearer: 1 });
      pen.halo(up, 1.3, light, 1.1, phase);
    }
  };

  /** Boo is beside the building, and a second one works on a draft. */
  const drawSpirits = (pen: Pen, world: World, high: number, season: Season, night: number) => {
    const { n } = world.plan;
    const bodies = world.bodies.filter((body) => !body.leaves);
    const name = realm.spirit({ season, night, isNeeded: bodies.some(({ kind }) => kind === 'needs') });
    const look = { mode: MODE.float, upright: 0.2, phase: 1 };
    pen.card(name, [n / 2, high * 0.52, n / 2], 1.5, { ...look, beside: n * 0.72 + 1.25 });
    const draft = bodies.find(({ kind, drop, ghost }) => kind === 'draft' && drop === 0 && !ghost);
    if (!draft) return;
    const [x, y, z] = draft.cells.reduce((best, cell) => (cell[1] > best[1] ? cell : best));
    const isUnder = bodies.some(({ cells }) => cells.some((cell) => cell[0] === x && cell[2] === z && cell[1] > y));
    if (!isUnder) pen.card(realm.worker, [x + 0.5, y + 1.02, z + 0.5], 0.85, { ...look, upright: 0.5, phase: 3 });
  };

  return {
    setPictures: (pictures: Record<'atlas' | 'sky' | 'walls', Picture>) =>
      painter.setPictures({ ...pictures, size: 512, layers: 8 }),
    /** Makes the shapes of a block before it shows, for some milliseconds. It returns true when they are ready. */
    prepare(world: World, season: Season): boolean {
      shapes.watch(world, season);
      return !shapes.work(BUDGET * 2);
    },
    draw(world: World, scene: Scene): Rest {
      const { bodies, plan, camera, screen, dip } = world;
      const { season, time, pixels, detail, inset, page, foot } = scene;
      const isChanged = shapes.watch(world, season);
      const isWaiting = shapes.work(BUDGET);
      const isStill = scene.isStill && !isChanged;
      // The first frame at rest still writes the places: the last step of a motion can change them.
      if (!isStill || !wasStill) {
        watch(bodies, time);
        if (scene.isCalm) sparks = [];
        const here = new Set([GROUND_ID]);
        for (const body of bodies) {
          const id = shapes.idOf(body)!;
          here.add(id);
          let part = parts.get(id);
          if (!part) parts.set(id, (part = { ...REST, push: [0, 0, 0] }));
          place(part, body);
        }
        for (const id of parts.keys()) if (!here.has(id)) parts.delete(id);
        high = topOf(bodies.filter((body) => !body.leaves));
      }
      const isNewMood = !mood || hour !== scene.hour;
      if (!mood || isNewMood) {
        ({ hour } = scene);
        mood = moodAt(realm.day, hour);
      }
      if (!isStill || !wasStill || isNewMood || sparks.length > 0) {
        const pen = realm.newPen();
        drawSparks(pen, time);
        drawSpirits(pen, world, high, season, mood.night);
        live = pen.mesh;
      }
      wasStill = isStill;
      const { snow, air } = realm.seasons[season];
      const [width, height] = [screen.width, screen.height + inset];
      const view = { width, height, turn: (camera.yaw - YAW) / (2 * Math.PI), time };
      const sky = mood;
      painter.draw({
        behind: () => realm.behindOf(view, sky),
        inFront: realm.inFrontOf(view, mood),
        camera: { ...camera, y: camera.y + dip + inset },
        width,
        height,
        pixels,
        detail,
        mood,
        snow,
        warmth: realm.warmth,
        air,
        time,
        parts,
        live,
        reach: Math.hypot(plan.n * 0.8 + 2.6, high * 0.56 + 2),
        base: GROUND,
        page,
        foot,
        isStill,
      });
      if (isWaiting) return 'shapes';
      return sparks.length > 0 ? 'effect' : undefined;
    },
    dispose: () => painter.dispose(),
  };
}
