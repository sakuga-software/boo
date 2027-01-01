import assert from 'node:assert/strict';
import { test } from 'node:test';
import { report } from '../pulls/report-fixture';
import { fallOf, groundOf, placeOf, type Place } from './layout';
import { pieceAt, sceneOf } from './scene';
import { cubesOf, familyOf, keyOf, pieceOf, SIDES, turnsOf, type Cell, type Family } from './shape';
import { createWorld, itemsOf, stepWorld, syncWorld, turnWorld, type Item, type World } from './world';

const SCREEN = { width: 390, height: 320 };
const LINES = [32, 140, 2_700, 18, 410, 900, 75, 260, 55, 1_300, 180, 12, 6_600, 90, 520, 1_100, 300];
const KINDS = ['progress', 'progress', 'needs', 'merged', 'ready', 'progress', 'draft'] as const;
const FAMILIES: Family[] = ['branch', 'hook', 'twist', 'brick', 'slab', 'comb', 'free'];
const item = (seed: number, patch: Partial<Item> = {}): Item => ({
  key: `acme/web#${seed}`,
  kind: KINDS[seed % KINDS.length]!,
  lines: LINES[(seed * 7) % LINES.length]!,
  family: FAMILIES[(seed * 3) % FAMILIES.length]!,
  seed,
  ...patch,
});
const items = (count: number, from = 1) => Array.from({ length: count }, (_, index) => item(from + index));

/** Runs the world until nothing moves. */
function rest(world: World, seconds = 30): void {
  let frames = 0;
  while (stepWorld(world, 0.016)) if (++frames > seconds / 0.016) assert.fail('the block never stops');
}

const cellsOf = (places: readonly Place[]) => places.flatMap(({ cells }) => cells.map((cell) => keyOf(...cell)));
const assertNoOverlap = (places: readonly Place[]) => {
  const cells = cellsOf(places);
  assert.equal(new Set(cells).size, cells.length, 'two pieces have the same cell');
};

/** The pieces that no finger can reach: another piece hides all of their faces. */
function hidden(world: World): string[] {
  const { targets } = sceneOf(world);
  const seen = new Set<string>();
  for (const { points } of targets)
    for (let u = 1; u < 6; u++)
      for (let v = 1; v < 6; v++) {
        const mix = (i: 0 | 1) =>
          ((6 - u) * (6 - v) * points[0]![i] +
            u * (6 - v) * points[1]![i] +
            u * v * points[2]![i] +
            (6 - u) * v * points[3]![i]) /
          36;
        const key = pieceAt(targets, [mix(0), mix(1)], 0);
        if (key) seen.add(key);
      }
  return world.bodies.filter(({ key }) => !seen.has(key)).map(({ key }) => key);
}

test('the title of a pull request gives the family of its shape', () => {
  const families = [
    'feat(app): a',
    'fix: b',
    'refactor!: c',
    'chore(deps): d',
    'docs: e',
    'Test (api): f',
    'Add a page',
  ];
  assert.deepEqual(families.map(familyOf), ['branch', 'hook', 'twist', 'brick', 'slab', 'comb', 'free']);
  assert.equal(familyOf('constructor: x'), 'free');
});

test('a piece has the cubes of its size, they touch by a side, and its shape never changes', () => {
  assert.deepEqual([0, 30, 100, 250, 500, 1_000, 2_500, 90_000].map(cubesOf), [1, 2, 3, 4, 5, 6, 8, 10]);
  for (const family of FAMILIES)
    for (const count of [1, 2, 3, 4, 5, 6, 8, 10])
      for (let seed = 0; seed < 25; seed++) {
        const cells = pieceOf(family, count, seed);
        assert.equal(new Set(cells.map((cell) => keyOf(...cell))).size, count);
        assert.deepEqual(pieceOf(family, count, seed), cells);
        const all = new Set(cells.map((cell) => keyOf(...cell)));
        const next: Cell[] = [cells[0]!];
        all.delete(keyOf(...cells[0]!));
        for (let at = next.pop(); at; at = next.pop())
          for (const [x, y, z] of SIDES) {
            const cell: Cell = [at[0] + x, at[1] + y, at[2] + z];
            if (all.delete(keyOf(...cell))) next.push(cell);
          }
        assert.equal(all.size, 0, `${family} ${count} ${seed} is in two parts`);
      }
});

test('the shapes are varied: the turns of a piece count for one', () => {
  const kinds = new Set<string>();
  for (const family of FAMILIES)
    for (let seed = 0; seed < 60; seed++)
      kinds.add(
        turnsOf(pieceOf(family, 5, seed))
          .map((turn) => turn.join(' '))
          .sort()[0]!,
      );
  assert.ok(kinds.size >= 20, `${kinds.size} shapes of 5 cubes`);
  assert.equal(turnsOf([[0, 0, 0]]).length, 1);
  assert.equal(turnsOf(pieceOf('brick', 2, 1)).length, 3);
  assert.ok(turnsOf(pieceOf('twist', 6, 3)).length <= 24);
});

test('the block shows every piece, with no overlap and in the screen, for each count', () => {
  for (const count of [1, 2, 8, 20, 36, 64, 120]) {
    const world = createWorld(items(count), SCREEN);
    assert.equal(world.bodies.length, count);
    assertNoOverlap(world.bodies);
    assert.deepEqual(hidden(world), [], `${count}: hidden`);
    for (const { points } of sceneOf(world).targets)
      for (const [x, y] of points)
        assert.ok(x > 0 && x < SCREEN.width && y > 0 && y < SCREEN.height, `${count}: ${x},${y} is out of the screen`);
  }
});

test('the block is full, it is not a pyramid, and no side is made of equal pieces', () => {
  for (const count of [36, 64]) {
    const { bodies, n } = createWorld(items(count), SCREEN);
    const cells = bodies.flatMap((body) => body.cells);
    const tops = new Map<string, number>();
    for (const [x, y, z] of cells) tops.set(`${x},${z}`, Math.max(tops.get(`${x},${z}`) ?? 0, y + 1));
    const space = [...tops.values()].reduce((sum, height) => sum + height, 0);
    assert.ok(cells.length / space > 0.62, `${count}: ${(cells.length / space).toFixed(2)} of the space is full`);
    const height = Math.max(...tops.values());
    const wide = (from: number, to: number) =>
      new Set(cells.filter(([, y]) => y >= from && y < to).map(([x, , z]) => `${x},${z}`)).size;
    assert.ok(wide(height / 3, (height * 2) / 3) > wide(0, 1), `${count}: the middle is wider than the ground`);
    assert.ok(cells.some(([x, , z]) => x < 0 || z < 0));
    const sizes = new Set(
      bodies.map(
        (body) =>
          new Set(body.cells.map((cell) => cell[0])).size * 10 + new Set(body.cells.map((cell) => cell[2])).size,
      ),
    );
    assert.ok(sizes.size >= 7, `${count}: ${sizes.size} sizes seen from the top`);
    assert.ok(
      bodies.every((body) => body.cells.some(([x, , z]) => x === n - 1 || z === n - 1)),
      'each piece is on a wall',
    );
  }
});

test('a piece always finds a place where something holds it, on any block', () => {
  let state = 7;
  const random = (max: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % max;
  };
  for (let round = 0; round < 40; round++) {
    const n = 4 + random(4);
    const places: Place[] = [];
    for (let count = 0; count < 45; count++) {
      const cells = pieceOf(FAMILIES[random(7)]!, [1, 2, 3, 4, 5, 6, 8, 10][random(8)]!, random(1_000));
      const place = placeOf(cells, random(1_000), places, n);
      assert.equal(place.cells.length, cells.length);
      assert.equal(fallOf(place, places), 0);
      places.push(place);
      if (random(5) === 0) places.splice(random(places.length), 1);
    }
    assertNoOverlap(places);
  }
});

test('new pull requests fall on the block, and hide or move no older one', () => {
  const world = createWorld(items(12), SCREEN);
  for (const count of [13, 16, 22, 30, 38]) {
    const before = new Map(world.bodies.map(({ key, cells }) => [key, cells]));
    syncWorld(world, items(count));
    assert.ok(world.bodies.some(({ drop }) => drop > 1));
    rest(world);
    for (const [key, cells] of before) assert.deepEqual(world.bodies.find((body) => body.key === key)!.cells, cells);
    assertNoOverlap(world.bodies);
    assert.deepEqual(hidden(world), []);
  }
});

test('when pieces leave, the pieces above them fall, every piece still shows, and the block stops', () => {
  const world = createWorld(items(40), SCREEN);
  const kept = items(40).filter(({ kind }) => kind !== 'progress');
  syncWorld(world, kept);
  rest(world);
  assert.deepEqual(world.bodies.map(({ key }) => key).sort(), kept.map(({ key }) => key).sort());
  assertNoOverlap(world.bodies);
  assert.deepEqual(hidden(world), []);
  for (const body of world.bodies)
    assert.equal(
      fallOf(
        body,
        world.bodies.filter((other) => other !== body),
      ),
      0,
    );
  syncWorld(world, []);
  rest(world);
  assert.equal(world.bodies.length, 0);
  syncWorld(world, items(3));
  rest(world);
  assert.equal(world.bodies.length, 3);
});

test('a pull request that changes its state goes out or in, and one that grows falls again', () => {
  const world = createWorld([item(1, { kind: 'progress', lines: 20 }), item(2, { kind: 'needs' })], SCREEN);
  syncWorld(world, [item(1, { kind: 'needs', glyph: 'cross', lines: 21 }), item(2, { kind: 'merged' })]);
  assert.ok(world.bodies.every(({ leaves }) => !leaves));
  rest(world);
  assert.ok(world.bodies[0]!.out > 0.6);
  assert.equal(world.bodies[1]!.out, 0);
  assert.equal(sceneOf(world).shapes.filter(({ paint }) => paint.type === 'glyph').length, 1);

  syncWorld(world, [item(1, { kind: 'needs', lines: 5_000 }), item(2, { kind: 'merged' })]);
  rest(world);
  assert.equal(world.bodies.find(({ seed }) => seed === 1)!.cells.length, 8);
  assert.equal(world.bodies.length, 2);
});

test('each piece that needs the person or can merge has its mark', () => {
  const world = createWorld(
    items(50).map((one) => ({
      ...one,
      ...(one.kind === 'needs' && { glyph: 'warn' as const }),
      ...(one.kind === 'ready' && { glyph: 'check' as const }),
    })),
    SCREEN,
  );
  const marks = sceneOf(world)
    .shapes.filter(({ paint }) => paint.type === 'glyph')
    .map(({ key }) => key);
  const waiting = world.bodies.filter(({ glyph }) => glyph).map(({ key }) => key);
  assert.deepEqual(marks.sort(), waiting.sort());
});

test('a list that was empty, or that grows a lot, gets a ground of the right size', () => {
  const world = createWorld([], SCREEN);
  syncWorld(world, items(60));
  rest(world);
  assert.equal(world.n, createWorld(items(60), SCREEN).n);
  const small = createWorld(items(2), SCREEN);
  const { n } = small;
  syncWorld(small, items(200));
  assert.ok(small.n > n);
  assert.equal(new Set(small.bodies.map(({ key }) => key)).size, 200);
});

test('with less motion, the pieces are at their place at once, also in the middle of a fall', () => {
  const world = createWorld(items(5), SCREEN);
  syncWorld(world, items(12));
  for (let frame = 0; frame < 15; frame++) stepWorld(world, 0.016);
  assert.ok(world.bodies.some(({ drop }) => drop > 0));
  stepWorld(world, 0.016, true);
  assert.ok(world.bodies.every(({ drop, wait, fresh }) => drop === 0 && wait <= 0 && fresh === 0));
  while (stepWorld(world, 0.016, true));
});

test('a turn stays where the finger leaves it, also while the block changes its size', () => {
  const world = createWorld(items(8), SCREEN);
  syncWorld(world, items(30));
  for (let frame = 0; frame < 10; frame++) {
    turnWorld(world, 8, 1);
    stepWorld(world, 0.016, false, true);
  }
  const { yaw, pitch } = world.camera;
  rest(world);
  assert.deepEqual([world.camera.yaw, world.camera.pitch], [yaw, pitch]);
  assert.equal(world.camera.size, world.aim.size);
  turnWorld(world, 60, 1_000);
  assert.equal(world.camera.pitch, 1.15);
  const { targets } = sceneOf(world);
  const [x, y] = targets.at(-1)!.points[0]!;
  assert.ok(pieceAt(targets, [x, y]));
  assert.equal(pieceAt(targets, [-500, -500]), undefined);
});

test('the pieces come from the reports that are open', () => {
  const list = [
    report({ number: 7, state: 'merged', mergedAt: '2026-12-31T10:00:00Z' }),
    report({ number: 5, state: 'closed' }),
    report({ number: 4, state: 'checks failing', title: 'fix: stop' }),
    report({ number: 3, state: 'draft', isDraft: true }),
    report({ number: 2, state: 'reviewing', changes: null, idleMinutes: 90 }),
    report({ number: 1 }),
  ];
  assert.deepEqual(
    itemsOf(list).map(({ seed, kind, glyph, lines, family }) => [seed, kind, glyph, lines, family]),
    [
      [1, 'ready', 'check', 128, 'free'],
      [2, 'progress', undefined, 0, 'free'],
      [3, 'draft', undefined, 128, 'free'],
      [4, 'needs', 'cross', 128, 'hook'],
    ],
  );
});

test('a finger near a piece that waits for the person opens this piece', () => {
  const square = (key: string, x: number, waits: boolean) => ({
    key,
    waits,
    points: [
      [x, 0],
      [x + 12, 0],
      [x + 12, 12],
      [x, 12],
    ] as [number, number][],
  });
  const targets = [square('blue', 0, false), square('red', 12, true), square('far', 60, false)];
  assert.equal(pieceAt(targets, [8, 6]), 'red');
  assert.equal(pieceAt(targets, [2, 6]), 'blue');
  assert.equal(pieceAt(targets, [80, 6]), 'far');
  assert.equal(pieceAt(targets, [8, 6], 0), 'blue');
});

test('the ground is larger for more pieces', () => {
  assert.ok(groundOf([3, 4], SCREEN) < groundOf(Array<number>(80).fill(5), SCREEN));
});

/** The piece that a ray of the camera meets first at a point of the screen, with no order of drawing. */
function firstOnRay(world: World, [sx, sy]: [number, number]): string | undefined {
  const { camera, screen, dip } = world;
  const [ca, sa, cb, sb] = [Math.cos(camera.yaw), Math.sin(camera.yaw), Math.cos(camera.pitch), Math.sin(camera.pitch)];
  const [u, v] = [(sx - screen.width / 2) / camera.size, -(sy - camera.y - dip) / camera.size];
  const to = [sa * cb, sb, ca * cb];
  const from = [u * ca - v * sb * sa, v * cb, -u * sa - v * sb * ca].map((value, i) => value + camera.middle[i]!);
  let best = undefined as { key: string; depth: number } | undefined;
  for (const body of world.bodies) {
    if (body.wait > 0) continue;
    const boxes = body.cells.map((cell) => ({ cell, long: [1, 1, 1] }));
    if (body.out > 0 && body.drop === 0)
      for (const cell of body.exits) boxes.push({ cell, long: [0, 1, 2].map((i) => (i === body.axis ? body.out : 1)) });
    for (const { cell, long } of boxes) {
      let [near, far] = [-Infinity, Infinity];
      for (const i of [0, 1, 2] as const) {
        const start = cell[i] + (i === 1 ? body.drop : 0) - from[i]!;
        const [a, b] = [start / to[i]!, (start + long[i]!) / to[i]!];
        near = Math.max(near, Math.min(a, b));
        far = Math.min(far, Math.max(a, b));
      }
      if (near < far && (!best || far > best.depth)) best = { key: body.key, depth: far };
    }
  }
  return best?.key;
}

test('the drawing is the same as the one of a ray for each point, from any side and during a fall', () => {
  const world = createWorld(items(30), SCREEN);
  const compare = (label: string, most = 0) => {
    const { targets } = sceneOf(world);
    let [checked, wrong] = [0, 0];
    for (let x = 40; x < 350; x += 9)
      for (let y = 10; y < 315; y += 9) {
        const drawn = pieceAt(targets, [x, y], 0);
        if (!drawn) continue;
        checked++;
        // Near an edge, the point can be in the gap between two pieces, and show the piece behind.
        const near = [-2.5, 0, 2.5].flatMap((dx) => [-2.5, 0, 2.5].map((dy) => firstOnRay(world, [x + dx, y + dy])));
        if (near.every((key) => key === near[0]) && drawn !== near[0]) wrong++;
      }
    assert.ok(checked > 150, `${label}: ${checked} points`);
    // A piece that falls can cross two others in a way that no order draws, for one frame.
    assert.ok(wrong <= checked * most, `${label}: ${wrong} of ${checked} points are wrong`);
  };
  for (const yaw of [0.3, 0.72, 1.3, 2.4, 3.9, 5.2])
    for (const pitch of [0.15, 0.5, 1.1]) {
      Object.assign(world.camera, { yaw, pitch });
      Object.assign(world.aim, { yaw, pitch });
      compare(`yaw ${yaw}, pitch ${pitch}`);
    }
  Object.assign(world.camera, { yaw: 0.72, pitch: 0.5 });
  Object.assign(world.aim, { yaw: 0.72, pitch: 0.5 });
  syncWorld(world, items(44));
  for (let frame = 0; frame < 90; frame++) {
    stepWorld(world, 0.016);
    if (frame % 6 === 0) compare(`frame ${frame}`, 0.05);
  }
});

test('a large block is fast to build and to draw', () => {
  const start = performance.now();
  const world = createWorld(items(64), SCREEN);
  const built = performance.now() - start;
  const first = performance.now();
  for (let index = 0; index < 20; index++) sceneOf(world);
  const each = (performance.now() - first) / 20;
  console.log(
    `64 pieces: built in ${built.toFixed(0)} ms, ${each.toFixed(1)} ms for a frame, ${sceneOf(world).shapes.length} shapes`,
  );
  assert.ok(built < 1_500 && each < 15);
});
