import assert from 'node:assert/strict';
import { test } from 'node:test';
import { report } from '../pulls/report-fixture';
import { cellsOf, faceOf, fallOf, groundOf, placeOf, type Place } from './layout';
import { pieceAt, sceneOf } from './scene';
import { createWorld, itemsOf, stepWorld, syncWorld, turnWorld, type Item, type World } from './world';

const SCREEN = { width: 390, height: 320 };
const LINES = [32, 140, 2_400, 18, 410, 900, 75, 260, 55, 1_300, 180, 12, 3_600, 90, 520];
const KINDS = ['progress', 'progress', 'needs', 'merged', 'ready', 'progress', 'draft'] as const;
const item = (seed: number, patch: Partial<Item> = {}): Item => ({
  key: `acme/web#${seed}`,
  kind: KINDS[seed % KINDS.length]!,
  lines: LINES[seed % LINES.length]!,
  seed,
  ...patch,
});
const items = (count: number, from = 1) => Array.from({ length: count }, (_, index) => item(from + index));

/** Runs the world until nothing moves. */
function rest(world: World, seconds = 20): number {
  let frames = 0;
  while (stepWorld(world, 0.016)) if (++frames > seconds / 0.016) assert.fail('the block never stops');
  return frames;
}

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

const volume = (places: readonly Place[]) =>
  places.reduce((sum, { lo, hi }) => sum + (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]), 0);

test('the face of a piece grows with the lines that change', () => {
  assert.deepEqual(
    [10, 99, 100, 599, 600, 1_999, 2_000, 90_000].map((lines) => faceOf(lines, 0).join('x')),
    ['1x1', '1x1', '2x1', '2x1', '2x2', '2x2', '3x2', '3x2'],
  );
  assert.deepEqual(faceOf(300, 1), [1, 2]);
});

test('the block shows every piece, with no overlap and in the screen, for each count', () => {
  for (const count of [1, 2, 8, 36, 64, 120]) {
    const world = createWorld(items(count), SCREEN);
    assert.equal(world.bodies.length, count);
    assert.equal(cellsOf(world.bodies).size, volume(world.bodies), `${count}: overlap`);
    assert.deepEqual(hidden(world), [], `${count}: hidden`);
    for (const { points } of sceneOf(world).targets)
      for (const [x, y] of points)
        assert.ok(x > 0 && x < SCREEN.width && y > 0 && y < SCREEN.height, `${count}: ${x},${y} is out of the screen`);
  }
});

test('the pieces under a new one do not decide its size, and the high floors pass the ground', () => {
  let wider = 0;
  let overhangs = 0;
  for (const count of [12, 20, 36, 64]) {
    const { bodies, n } = createWorld(items(count), SCREEN);
    const used = cellsOf(bodies);
    for (const { lo, hi, side, lines, seed } of bodies) {
      // The place never cuts a piece.
      const [from, to] = side === 'front' ? [lo[0], hi[0]] : [lo[2], hi[2]];
      assert.deepEqual([to - from, hi[1] - lo[1]], faceOf(lines, seed + lines));
      const held = Array.from({ length: to - from }, (_, i) => from + i).filter((at) =>
        lo[1] === 0
          ? at >= 0
          : used.has(side === 'front' ? `${at},${lo[1] - 1},${n - 1}` : `${n - 1},${lo[1] - 1},${at}`),
      ).length;
      assert.ok(held * 2 >= to - from, 'half of a piece or more rests on something');
      if (held < to - from) overhangs++;
      if (from < 0) {
        wider++;
        assert.ok(lo[1] > 0, 'the first floor stays on the ground');
      }
    }
  }
  assert.ok(wider >= 8, `${wider} pieces pass the ground`);
  assert.ok(overhangs >= 12, `${overhangs} pieces have nothing under a part of them`);
});

test('a piece always finds a place, on any block', () => {
  let state = 7;
  const random = (max: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % max;
  };
  for (let round = 0; round < 400; round++) {
    const n = 4 + random(4);
    const places: Place[] = [];
    for (let count = 0; count < 45; count++) {
      const face = faceOf([20, 300, 900, 5_000][random(4)]!, random(2));
      const place = placeOf(face, random(1_000), places, n);
      const [from, to] = place.side === 'front' ? [place.lo[0], place.hi[0]] : [place.lo[2], place.hi[2]];
      assert.deepEqual([to - from, place.hi[1] - place.lo[1]], face);
      places.push(place);
      if (random(5) === 0) places.splice(random(places.length), 1);
    }
    assert.equal(cellsOf(places).size, volume(places));
  }
});

test('new pull requests fall on the block, and hide no older one', () => {
  const world = createWorld(items(8), SCREEN);
  for (const count of [9, 12, 18, 28, 40]) {
    const before = new Map(world.bodies.map(({ key, lo }) => [key, [...lo]]));
    syncWorld(world, items(count));
    assert.ok(world.bodies.some(({ drop }) => drop > 1));
    rest(world);
    for (const [key, lo] of before) assert.deepEqual(world.bodies.find((body) => body.key === key)!.lo, lo);
    assert.equal(cellsOf(world.bodies).size, volume(world.bodies));
    assert.deepEqual(hidden(world), []);
  }
});

test('when pieces leave, the pieces above them fall, and the block stops', () => {
  const world = createWorld(items(30), SCREEN);
  const kept = items(30).filter(({ kind }) => kind !== 'progress');
  syncWorld(world, kept);
  rest(world);
  assert.deepEqual(world.bodies.map(({ key }) => key).sort(), kept.map(({ key }) => key).sort());
  assert.equal(cellsOf(world.bodies).size, volume(world.bodies));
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
  assert.ok(sceneOf(world).shapes.some(({ paint }) => paint.type === 'glyph'));

  syncWorld(world, [item(1, { kind: 'needs', lines: 5_000 }), item(2, { kind: 'merged' })]);
  rest(world);
  const big = world.bodies.find(({ seed }) => seed === 1)!;
  assert.equal(big.hi[1] - big.lo[1] > 1, true);
  assert.equal(world.bodies.length, 2);
});

test('a list that was empty, or that grows a lot, gets a ground of the right size', () => {
  const world = createWorld([], SCREEN);
  syncWorld(world, items(60));
  rest(world);
  assert.equal(world.n, createWorld(items(60), SCREEN).n);
  const small = createWorld(items(2), SCREEN);
  const { n } = small;
  syncWorld(small, items(110));
  assert.ok(small.n > n);
  assert.deepEqual(new Set(small.bodies.map(({ key }) => key)).size, 110);
});

test('with less motion, the pieces are at their place at once', () => {
  const world = createWorld(items(5), SCREEN);
  syncWorld(world, items(12));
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
});

test('less motion in the middle of a fall puts the pieces at their place', () => {
  const world = createWorld(items(5), SCREEN);
  syncWorld(world, items(12));
  for (let frame = 0; frame < 15; frame++) stepWorld(world, 0.016);
  assert.ok(world.bodies.some(({ drop }) => drop > 0));
  stepWorld(world, 0.016, true);
  assert.ok(world.bodies.every(({ drop }) => drop === 0));
});

test('a turn keeps the pieces in order, and a finger finds the nearest piece', () => {
  const world = createWorld(items(20), SCREEN);
  turnWorld(world, 60, 1_000);
  assert.equal(world.camera.pitch, 1.15);
  const { targets } = sceneOf(world);
  const [x, y] = targets.at(-1)!.points[0]!;
  assert.ok(pieceAt(targets, [x, y]));
  assert.equal(pieceAt(targets, [-500, -500]), undefined);
});

test('the pieces come from the reports: a merge of an older day and a closed pull request have none', () => {
  const now = new Date(2026, 11, 31, 14, 0);
  const at = (day: number) => new Date(2026, 11, day, 10, 0).toISOString();
  const list = [
    report({ number: 7, state: 'merged', mergedAt: at(31) }),
    report({ number: 6, state: 'merged', mergedAt: at(30) }),
    report({ number: 5, state: 'closed' }),
    report({ number: 4, state: 'checks failing' }),
    report({ number: 3, state: 'draft', isDraft: true }),
    report({ number: 2, state: 'reviewing', changes: null }),
    report({ number: 1 }),
  ];
  assert.deepEqual(
    itemsOf(list, now).map(({ seed, kind, glyph, lines }) => [seed, kind, glyph, lines]),
    [
      [1, 'ready', 'check', 128],
      [2, 'progress', undefined, 0],
      [3, 'draft', undefined, 128],
      [4, 'needs', 'cross', 128],
      [7, 'merged', undefined, 128],
    ],
  );
});

test('the ground is larger for more pieces', () => {
  assert.ok(groundOf(20, SCREEN) < groundOf(200, SCREEN));
  const place = placeOf([1, 1], 1, [], 4);
  assert.equal(place.lo[1], 0);
});

/** The piece that a ray of the camera meets first at a point of the screen, with no order of drawing. */
function firstOnRay(world: World, [sx, sy]: [number, number]): string | undefined {
  const { camera, screen, dip } = world;
  const [ca, sa, cb, sb] = [Math.cos(camera.yaw), Math.sin(camera.yaw), Math.cos(camera.pitch), Math.sin(camera.pitch)];
  const [u, v] = [(sx - screen.width / 2) / camera.size, -(sy - camera.y - dip) / camera.size];
  const to = [sa * cb, sb, ca * cb];
  const from = [u * ca - v * sb * sa, v * cb, -u * sa - v * sb * ca].map((value, i) => value + camera.middle[i]!);
  let best: { key: string; depth: number } | undefined;
  for (const body of world.bodies) {
    if (body.wait > 0) continue;
    let [near, far] = [-Infinity, Infinity];
    for (const i of [0, 1, 2] as const) {
      const move = (i === 1 ? body.drop : 0) + (i === (body.side === 'front' ? 2 : 0) ? body.out : 0);
      const [a, b] = [(body.lo[i] + move - from[i]!) / to[i]!, (body.hi[i] + move - from[i]!) / to[i]!];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    if (near < far && (!best || far > best.depth)) best = { key: body.key, depth: far };
  }
  return best?.key;
}

test('the drawing is the same as the one of a ray for each point, from any side and during a fall', () => {
  const world = createWorld(items(30), SCREEN);
  const compare = (label: string, most = 0) => {
    const { targets } = sceneOf(world);
    let [checked, wrong] = [0, 0];
    for (let x = 40; x < 350; x += 7)
      for (let y = 10; y < 315; y += 7) {
        const drawn = pieceAt(targets, [x, y], 0);
        if (!drawn) continue;
        checked++;
        // Near an edge, the point can be in the gap between two pieces, and show the piece behind.
        const near = [-2.5, 0, 2.5].flatMap((dx) => [-2.5, 0, 2.5].map((dy) => firstOnRay(world, [x + dx, y + dy])));
        if (near.every((key) => key === near[0]) && drawn !== near[0]) wrong++;
      }
    assert.ok(checked > 200, `${label}: ${checked} points`);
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

test('a frame of a large block is fast to compute', () => {
  const world = createWorld(items(64), SCREEN);
  const start = performance.now();
  for (let index = 0; index < 20; index++) sceneOf(world);
  const each = (performance.now() - start) / 20;
  assert.ok(each < 15, `${each} ms`);
  console.log(`64 pieces: ${each.toFixed(1)} ms, ${sceneOf(world).shapes.length} shapes`);
});
