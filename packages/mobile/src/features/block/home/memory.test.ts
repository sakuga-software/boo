import assert from 'node:assert/strict';
import { test } from 'node:test';
import { report } from '@/features/pulls/report-fixture';
import { awayWords, parseBlock, restoreWorld, saveBlock } from './memory';
import { keptMerges, mergedOn, withMerges, withSaved } from './merged';
import {
  arrangeWorld,
  createWorld,
  faceWorld,
  itemsOf,
  resizeWorld,
  stepWorld,
  syncWorld,
  turnWorld,
  type Item,
  type World,
} from '../world/world';

const SCREEN = { width: 390, height: 320 };
const NOW = new Date(2026, 11, 31, 14, 0);
const item = (seed: number, patch: Partial<Item> = {}): Item => ({
  key: `acme/web#${seed}`,
  kind: 'progress',
  lines: (seed * 137) % 1_800,
  family: 'free',
  seed,
  ...patch,
});
const items = (count: number, from = 1) => Array.from({ length: count }, (_, index) => item(from + index));
const rest = (world: World) => {
  for (let frame = 0; frame < 3_000 && stepWorld(world, 0.016); frame++);
};
const placesOf = (world: World) => new Map(world.bodies.map(({ key, cells }) => [key, cells]));
const merge = (number: number, day: number, patch = {}) => ({
  repo: 'acme/web',
  number,
  title: 'feat: a',
  mergedAt: new Date(2026, 11, day, 9, number % 60).toISOString(),
  changes: { additions: 90, deletions: 10, files: 1 },
  ...patch,
});

test('the block comes back as the person left it, then only the changes move', () => {
  const world = createWorld(items(20), SCREEN);
  syncWorld(world, items(24));
  rest(world);
  const saved = parseBlock(JSON.stringify(saveBlock(world, NOW)))!;
  const back = restoreWorld(saved, SCREEN);
  assert.deepEqual(placesOf(back), placesOf(world));
  assert.equal(stepWorld(back, 0.016), false);

  // One is merged, one is new: the others keep their places.
  syncWorld(back, [...items(24).map((one) => (one.seed === 3 ? { ...one, kind: 'merged' as const } : one)), item(99)]);
  rest(back);
  for (const [key, cells] of placesOf(world)) assert.deepEqual(placesOf(back).get(key), cells);
  assert.equal(back.bodies.find(({ seed }) => seed === 3)!.kind, 'merged');
  assert.equal(back.bodies.length, 25);
});

test('a file that is not a block gives none', () => {
  const good = saveBlock(createWorld(items(2), SCREEN), NOW);
  assert.ok(parseBlock(JSON.stringify(good)));
  const bad = [
    { ...good, version: 2 },
    { ...good, at: 'x' },
    { ...good, n: 0 },
    { ...good, pieces: [{ ...good.pieces[0]!, cells: [[0, -2, 0]] }] },
    { ...good, pieces: [null] },
    { ...good, pieces: [{ ...good.pieces[0], kind: 'x' }] },
    { ...good, pieces: [{ ...good.pieces[0], cells: [[1, 2]] }] },
    { ...good, pieces: [{ ...good.pieces[0], cells: [[1, 2, 1e9]] }] },
    null,
  ];
  for (const block of bad) assert.equal(parseBlock(JSON.stringify(block)), undefined);
  assert.equal(parseBlock('{'), undefined);
  assert.equal(parseBlock(undefined), undefined);
});

test('the words of a visit say what changed since the last one', () => {
  const saved = saveBlock(createWorld(items(4), SCREEN), new Date(NOW.getTime() - 3_600_000));
  const mergedAt = new Date(NOW.getTime() - 60_000).toISOString();
  const next = [
    item(1, { kind: 'merged', mergedAt }),
    item(2, { kind: 'needs' }),
    ...items(4, 3),
    item(7, { kind: 'merged', mergedAt }),
    // It comes back in the block because there is room for it.
    item(8, { kind: 'merged', mergedAt: '2026-12-29T10:00:00Z' }),
  ];
  assert.equal(awayWords(saved, next, NOW), '2 merged, 2 new, 1 now needs you');
  assert.equal(awayWords(saved, items(4), NOW), undefined);
  assert.equal(awayWords({ ...saved, at: NOW.toISOString() }, next, NOW), undefined);
});

test('a merge stays in the block for days, with the first size that the app knew', () => {
  const start = withMerges(new Map(), [
    merge(1, 31),
    merge(2, 30, { changes: null }),
    merge(3, 29, { mergedAt: null }),
  ]);
  assert.deepEqual(
    [...start.values()].map(({ number, lines, family }) => [number, lines, family]),
    [
      [1, 100, 'branch'],
      [2, 150, 'branch'],
    ],
  );
  assert.equal(withMerges(start, [merge(1, 31, { changes: { additions: 9_000, deletions: 0, files: 1 } })]), start);
  assert.equal(mergedOn(start, '2026-12-31'), 1);

  const week = withMerges(new Map(), [merge(1, 31), merge(2, 25), merge(3, 24)]);
  assert.deepEqual(
    keptMerges(week, 0, NOW).map(({ number }) => number),
    [2, 1],
  );
});

test('with many pieces, the oldest merges leave first, and some always stay', () => {
  const many = withMerges(
    new Map(),
    Array.from({ length: 80 }, (_, index) => merge(index + 1, 25 + (index % 7))),
  );
  const kept = keptMerges(many, 34, NOW);
  // 80 merges and room for 30: five groups of 12 leave.
  assert.equal(kept.length, 20);
  assert.ok(
    kept.every((one, index) => index === 0 || one.mergedAt >= kept[index - 1]!.mergedAt),
    'the oldest is the first',
  );
  assert.ok(keptMerges(many, 200, NOW).length >= 12);

  // The next merges do not make the oldest one leave each time: the base does not move.
  const first = keptMerges(many, 34, NOW)[0]!.key;
  const more = withMerges(many, [merge(91, 31), merge(92, 31), merge(93, 31)]);
  assert.equal(keptMerges(more, 34, NOW)[0]!.key, first);
});

test('with no history, the merges of the saved block stay, and a piece that is in no list too', () => {
  const list = [...items(10), item(50, { kind: 'merged', mergedAt: merge(50, 30).mergedAt })];
  const world = createWorld(list, SCREEN);
  const saved = parseBlock(JSON.stringify(saveBlock(world, NOW)))!;
  const known = withSaved(new Map(), saved.pieces);
  assert.deepEqual(
    [...known.values()].map(({ repo, number, lines }) => [repo, number, lines]),
    [['acme/web', 50, item(50).lines]],
  );
  assert.equal(withSaved(known, saved.pieces), known);

  // The number 4 left the list: it is merged or closed, and the phone does not know it yet.
  const before = placesOf(world);
  const now = list.filter(({ seed }) => seed !== 4);
  syncWorld(world, now, true);
  rest(world);
  assert.deepEqual(placesOf(world), before);
  syncWorld(world, now);
  rest(world);
  assert.equal(world.bodies.length, 10);
});

test('a merge moves no piece, also when its size is not known any more', () => {
  const world = createWorld(items(12), SCREEN);
  const before = placesOf(world);
  syncWorld(
    world,
    items(12).map((one) => (one.seed === 5 ? { ...one, kind: 'merged' as const, lines: 9_000 } : one)),
  );
  rest(world);
  assert.deepEqual(placesOf(world), before);
});

test('the person arranges the block: the same pieces fall again, at other places', () => {
  const list = items(30);
  const world = createWorld(list, SCREEN);
  const before = placesOf(world);
  arrangeWorld(world, list);
  assert.ok(world.bodies.filter(({ leaves }) => !leaves).every(({ drop }) => drop > 0));
  rest(world);
  const after = placesOf(world);
  assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort());
  const moved = [...after].filter(([key, cells]) => cells.join() !== before.get(key)!.join()).length;
  assert.ok(moved > 15, `${moved} pieces have a new place`);
  for (const [key, cells] of after) assert.equal(cells.length, before.get(key)!.length);
});

test('a hidden draft is a ghost: it moves nothing, and no finger opens it', () => {
  const list = items(14).map((one) => (one.seed % 5 === 0 ? { ...one, kind: 'draft' as const } : one));
  const world = createWorld(list, SCREEN);
  const before = placesOf(world);
  syncWorld(
    world,
    list.map((one) => (one.kind === 'draft' ? { ...one, ghost: true } : one)),
  );
  rest(world);
  assert.deepEqual(placesOf(world), before);
  assert.ok(world.bodies.every(({ kind, solid }) => (kind === 'draft' ? solid < 0.2 : solid === 1)));
  syncWorld(world, list);
  rest(world);
  assert.ok(world.bodies.every(({ solid }) => solid === 1));
});

test('the block turns back to its first side by the shortest way, and follows the size of the screen', () => {
  const world = createWorld(items(10), SCREEN);
  turnWorld(world, -900, 40);
  const { yaw } = world.camera;
  faceWorld(world);
  assert.ok(Math.abs(world.aim.yaw - yaw) <= Math.PI + 0.001);
  rest(world);
  assert.ok(Math.abs(Math.sin(world.camera.yaw - 0.72)) < 0.01);
  resizeWorld(world, { width: 800, height: 300 });
  assert.equal(world.camera.size, world.aim.size);
});

test('the pace of a pull request comes from its last commit', () => {
  const list = [5, 300, 3_000, null].map((idleMinutes, index) =>
    report({ number: index + 1, state: 'reviewing', idleMinutes }),
  );
  assert.deepEqual(
    itemsOf(list).map(({ pace }) => pace),
    ['fast', undefined, 'slow', undefined],
  );
});
