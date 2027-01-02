import assert from 'node:assert/strict';
import { test } from 'node:test';
import { YAW } from './city';
import { createWorld, MERGE, OUT, stepWorld, syncWorld, turnWorld, type Item, type World } from './world';

const SCREEN = { width: 390, height: 420 };
const FRAME = 1 / 60;
const items = (count: number): Item[] =>
  Array.from({ length: count }, (_, index) => ({
    key: `acme/web#${index}`,
    kind: index % 4 === 0 ? 'ready' : 'progress',
    ...(index % 4 === 0 && { glyph: 'check' as const }),
    lines: 60 + index * 40,
    family: 'free',
    seed: index,
  }));
const merged = (list: readonly Item[], ...keys: string[]): Item[] =>
  list.map(({ glyph, ...item }) =>
    keys.includes(item.key) ? { ...item, kind: 'merged' } : { ...item, ...(glyph && { glyph }) },
  );
const bodyOf = (world: World, key: string) => world.bodies.find((body) => body.key === key)!;

/** A piece that the block does not show from its side of now. */
function behindOf({ bodies, plan, aim }: World) {
  const face = ((Math.round((aim.yaw - YAW) / (Math.PI / 2)) % 4) + 4) % 4;
  const behind = bodies.find(({ cells }) => !cells.some((cell) => plan.isSeen(...cell, face)));
  assert.ok(behind, 'a large block has a piece behind');
  return behind;
}

/** Runs the world until nothing moves, and returns the seconds that it takes. */
function rest(world: World, each: () => void = () => {}): number {
  let frames = 0;
  while (stepWorld(world, FRAME)) {
    each();
    if (++frames > 20 / FRAME) assert.fail('the block never stops');
  }
  return frames * FRAME;
}

test('a piece that merges comes out, goes home, and only then takes the color of a merge', () => {
  const list = items(24);
  const world = createWorld(list, SCREEN);
  const places = world.bodies.map(({ cells }) => cells);
  const { key } = list[0]!;
  syncWorld(world, merged(list, key));
  const body = bodyOf(world, key);
  assert.equal(body.kind, 'ready', 'the color waits for the hit');
  let far = 0;
  let outAtHit: number | undefined;
  let lit = 0;
  rest(world, () => {
    if (body.kind === 'ready') far = Math.max(far, body.out);
    else outAtHit ??= body.out;
    lit = Math.max(lit, ...world.bodies.filter((other) => other !== body).map(({ wave }) => wave));
  });
  assert.ok(far > OUT.needs, `it comes out ${far} cells, more than a piece that waits`);
  assert.equal(outAtHit, 0);
  assert.ok(lit > 0.4, 'its light goes through the others');
  assert.equal(body.kind, 'merged');
  assert.equal(body.glyph, undefined);
  assert.deepEqual(
    world.bodies.map(({ cells }) => cells),
    places,
    'a merge moves no piece to another place',
  );
  assert.ok(world.bodies.every(({ wave, flash, merge }) => wave === 0 && flash === 0 && merge === undefined));
});

test('a new list during a merge does not start it again', () => {
  const list = items(12);
  const world = createWorld(list, SCREEN);
  const next = merged(list, list[0]!.key);
  syncWorld(world, next);
  for (let time = 0; time < 0.5; time += FRAME) stepWorld(world, FRAME);
  const { merge } = bodyOf(world, list[0]!.key);
  syncWorld(world, [...next]);
  assert.equal(bodyOf(world, list[0]!.key).merge, merge);
});

test('many merges come one after the other, in a short time', () => {
  const list = items(64);
  const world = createWorld(list, SCREEN);
  const keys = list.filter(({ kind }) => kind === 'ready').map(({ key }) => key);
  syncWorld(world, merged(list, ...keys));
  const hits: number[] = [];
  let time = 0;
  let count = 0;
  rest(world, () => {
    time += FRAME;
    const now = world.bodies.filter(({ kind }) => kind === 'merged').length;
    if (now > count) hits.push(time);
    count = now;
  });
  assert.equal(count, keys.length);
  assert.ok(hits.length > keys.length / 2, `${hits.length} moments for ${keys.length} merges`);
  assert.ok(hits.at(-1)! < MERGE.all + 1.5, `the last one is at ${hits.at(-1)} s`);
});

test('the block turns to a merge that is behind, then comes back to what waits', () => {
  const list = items(64);
  const world = createWorld(list, SCREEN);
  const behind = behindOf(world);
  const { yaw } = world.aim;
  syncWorld(world, merged(list, behind.key));
  assert.notEqual(world.aim.yaw, yaw);
  rest(world);
  assert.ok(Math.abs(Math.cos(world.aim.yaw) - Math.cos(yaw)) < 1e-6);
});

test('a merge does not turn a block that the person turned', () => {
  const list = items(64);
  const world = createWorld(list, SCREEN);
  turnWorld(world, 30, 0);
  const { yaw } = world.aim;
  syncWorld(world, merged(list, behindOf(world).key));
  rest(world);
  assert.equal(world.aim.yaw, yaw);
});

test('with less motion, a merge is only its new color', () => {
  const list = items(12);
  const world = createWorld(list, SCREEN);
  syncWorld(world, merged(list, list[0]!.key));
  stepWorld(world, FRAME, true);
  const { kind, out, flash, merge } = bodyOf(world, list[0]!.key);
  assert.deepEqual({ kind, out, flash, merge }, { kind: 'merged', out: 0, flash: 0, merge: undefined });
  assert.equal(world.waves.length, 0);
});
