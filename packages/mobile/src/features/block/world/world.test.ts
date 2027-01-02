import assert from 'node:assert/strict';
import { test } from 'node:test';
import { report } from '@/features/pulls/report-fixture';
import { Plan } from './city';
import { fallOf, fullnessOf, groundOf, placeOf, sidesOf, type Place } from './layout';
import { STRIDE } from '../cubes/gl';
import { countOf, meshOf } from '../cubes/mesh';
import { pieceAt, targetsOf } from './pick';
import { cubesOf, FAMILIES, familyOf, keyOf, SIDES, type Cell } from './shape';
import { mergedTone } from '../skins';
import { markFace } from './mark';
import {
  arrangeWorld,
  createWorld,
  endZoom,
  focusWorld,
  itemsOf,
  resetZoom,
  spinWorld,
  stepWorld,
  syncWorld,
  turnBehind,
  zoomWorld,
  turnWorld,
  waitingBehind,
  type Item,
  type World,
} from './world';

const SCREEN = { width: 390, height: 320 };
const LINES = [32, 140, 2_700, 18, 410, 900, 75, 260, 55, 1_300, 180, 12, 6_600, 90, 520, 1_100, 300];
const KINDS = ['progress', 'progress', 'needs', 'merged', 'ready', 'progress', 'draft'] as const;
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

const QUARTERS = [0, 1, 2, 3].map((quarter) => 0.72 + (quarter * Math.PI) / 2);

/** The pieces that no finger can reach, from any of these points of view. */
function hidden(world: World, yaws = QUARTERS): string[] {
  const seen = new Set<string>();
  const { yaw } = world.camera;
  for (const from of yaws) {
    world.camera.yaw = from;
    const targets = targetsOf(world);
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
  }
  world.camera.yaw = yaw;
  return world.bodies.filter(({ key }) => !seen.has(key)).map(({ key }) => key);
}

/** The height of each column, on the sides of the block and in its heart. */
function heightsOf({ bodies, plan: { n } }: World): { sides: number[]; heart: number[] } {
  const tops = Array<number>(n * n).fill(0);
  for (const { cells } of bodies) for (const [x, y, z] of cells) tops[x * n + z] = Math.max(tops[x * n + z]!, y + 1);
  const isSide = (_: number, at: number) => [0, n - 1].includes(Math.floor(at / n)) || [0, n - 1].includes(at % n);
  return { sides: tops.filter(isSide), heart: tops.filter((top, at) => !isSide(top, at)) };
}
const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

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

test('a piece has the cubes of its size, and they touch by a side', () => {
  assert.deepEqual([0, 29, 30, 100, 250, 500, 1_000, 2_500, 90_000].map(cubesOf), [2, 2, 3, 4, 5, 6, 7, 9, 12]);
  for (const { cells, lines } of createWorld(items(40), SCREEN).bodies) {
    assert.equal(cells.length, cubesOf(lines));
    const left = new Set(cells.map((cell) => keyOf(...cell)));
    const next: Cell[] = [cells[0]!];
    left.delete(keyOf(...cells[0]!));
    for (let cell = next.pop(); cell; cell = next.pop())
      for (const [a, b, c] of SIDES) {
        const near: Cell = [cell[0] + a, cell[1] + b, cell[2] + c];
        if (left.delete(keyOf(...near))) next.push(near);
      }
    assert.equal(left.size, 0, 'the piece is in two parts');
  }
});

test('the same list gives the same block, and the shapes are varied', () => {
  const [one, two] = [createWorld(items(64), SCREEN), createWorld(items(64), SCREEN)];
  assert.deepEqual(
    one.bodies.map(({ cells }) => cells),
    two.bodies.map(({ cells }) => cells),
  );
  const shapes = new Set(
    one.bodies.map(({ cells }) => {
      const low = [0, 1, 2].map((i) => Math.min(...cells.map((cell) => cell[i]!)));
      return cells
        .map((cell) => cell.map((at, i) => at - low[i]!).join())
        .sort()
        .join(' ');
    }),
  );
  assert.ok(shapes.size > 45, `${shapes.size} shapes for 64 pieces`);
  const flat = one.bodies.filter(({ cells }) => new Set(cells.map((cell) => cell[1])).size === 1);
  assert.ok(flat.length < 32, `${flat.length} pieces on one floor: the block looks like a wall of bricks`);
});

test('a turn of the block shows every piece, with no overlap and in the screen, for each count', () => {
  for (const count of [1, 2, 8, 20, 36, 64, 120]) {
    const world = createWorld(items(count), SCREEN);
    assert.equal(world.bodies.length, count);
    assertNoOverlap(world.bodies);
    assert.deepEqual(hidden(world), [], `${count}: hidden`);
    for (const yaw of QUARTERS) {
      world.camera.yaw = yaw;
      for (const { points } of targetsOf(world))
        for (const [x, y] of points)
          assert.ok(
            x > 0 && x < SCREEN.width && y > 0 && y < SCREEN.height,
            `${count}: ${x},${y} is out of the screen`,
          );
    }
  }
});

test('the building has no hole to see, a roofline with steps, floors that hang, and pieces on its four sides', () => {
  let hanging = 0;
  for (const count of [20, 36, 64, 100])
    for (let arrangement = 0; arrangement < 8; arrangement++) {
      const world = createWorld(items(count), SCREEN);
      for (let index = 0; index < arrangement; index++) arrangeWorld(world, items(count));
      world.bodies = world.bodies.filter(({ leaves }) => !leaves);
      const { bodies, plan } = world;
      const label = `${count} pieces, arrangement ${arrangement}, ground ${plan.n}`;
      assertNoOverlap(bodies);
      assert.equal(fullnessOf(bodies, plan), 1, `${label}: a hole on a side`);
      const { sides } = heightsOf(world);
      assert.ok(Math.max(...sides) - Math.min(...sides) >= 2, `${label}: the top is flat`);
      const used = new Set(cellsOf(bodies));
      const hangs = bodies.flatMap(({ cells }) => cells).filter(([x, y, z]) => y > 0 && !used.has(keyOf(x, y - 1, z)));
      hanging += hangs.length > 0 ? 1 : 0;
      for (const axis of [0, 2])
        for (const end of [1, -1])
          assert.ok(
            bodies.filter((body) => sidesOf(body, plan).some((side) => side.axis === axis && side.end === end)).length >
              count / 10,
            label,
          );
    }
  assert.ok(hanging > 24, `${hanging} buildings of 32 have a floor that hangs`);
});

test('a turn shows every piece of any arrangement', () => {
  const world = createWorld(items(50), SCREEN);
  for (let index = 0; index < 12; index++) {
    arrangeWorld(world, items(50));
    rest(world);
    assert.deepEqual(hidden(world), [], `arrangement ${world.arrangement}`);
  }
});

test('the plan is the same for the same arrangement, and no floor of it is empty', () => {
  for (let seed = 0; seed < 30; seed++)
    for (const n of [2, 3, 4, 5, 6]) {
      const [low, high] = [new Plan(n, seed), new Plan(n, seed)];
      high.has(0, 60, 0);
      for (let y = 0; y < 40; y++) {
        let count = 0;
        for (let x = 0; x < n; x++)
          for (let z = 0; z < n; z++) {
            assert.equal(low.has(x, y, z), high.has(x, y, z));
            if (low.has(x, y, z)) count++;
          }
        assert.ok(count >= n * n * 0.25, `${n}, seed ${seed}, floor ${y}: ${count} cells`);
        if (y < 2) assert.equal(count, n * n, `${n}, seed ${seed}: the foot of the block is not full`);
      }
    }
});

const TINT = [0.5, 0.6, 0.7] as const;
const usedIn = (world: World) => {
  const used = new Set(cellsOf(world.bodies));
  return (x: number, y: number, z: number) => used.has(keyOf(x, y, z));
};

test('the cubes of each piece have a good shape', () => {
  const world = createWorld(items(50), SCREEN);
  for (const body of world.bodies) {
    const mesh = meshOf(body, TINT, { used: usedIn(world), plan: world.plan });
    assert.ok(mesh.length > 0 && mesh.length % (3 * STRIDE) === 0, body.key);
    assert.ok(mesh.every(Number.isFinite), `${body.key}: a wrong number`);
  }
});

test('a block that grows one by one stays a tower, or grows again as one', () => {
  const world = createWorld(items(10), SCREEN);
  for (let count = 11; count <= 60; count++) {
    syncWorld(world, items(count));
    rest(world);
    const { sides } = heightsOf(world);
    assert.equal(fullnessOf(world.bodies, world.plan), 1);
    assert.ok(mean(sides) <= world.plan.n * 4, `${count}: ${mean(sides)} floors on a ground of ${world.plan.n}`);
  }
  assert.equal(world.bodies.length, 60);
});

test('a piece always finds a place where something holds it, on any block', () => {
  let state = 7;
  const random = (max: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % max;
  };
  for (let round = 0; round < 40; round++) {
    const plan = new Plan(2 + random(7), random(100));
    const places: Place[] = [];
    for (let index = 0; index < 45; index++) {
      const count = 1 + random(12);
      const inFront = random(3) === 0;
      const place = placeOf({ family: FAMILIES[random(7)]!, count, seed: random(1_000), inFront }, places, plan);
      assert.equal(place.cells.length, count);
      assert.equal(fallOf(place, places, plan), 0);
      places.push(place);
      if (random(5) === 0) places.splice(random(places.length), 1);
    }
    assertNoOverlap(places);
  }
});

test('a piece under the ground does not fall for ever', () => {
  assert.ok(fallOf({ cells: [[0, -2, 0]] }, [], new Plan(4, 0)) <= 0);
  assert.equal(fallOf({ cells: [[0, 3, 0]] }, [], new Plan(4, 0)), 3);
});

test('the pieces that wait for the person show first, and the block turns to them', () => {
  const world = createWorld(items(50), SCREEN);
  assert.deepEqual(waitingBehind(world), []);
  const waiting = world.bodies.filter(({ kind }) => kind === 'needs' || kind === 'ready').map(({ key }) => key);
  const unseen = new Set(hidden(world, [world.camera.yaw]));
  assert.deepEqual(
    waiting.filter((key) => unseen.has(key)),
    [],
  );

  // A piece that is only behind now needs the person.
  const calm = items(50).map((one) => ({ ...one, kind: 'progress' as const }));
  const quiet = createWorld(calm, SCREEN);
  const front = new Set(hidden(quiet, [0.72]));
  const behind = quiet.bodies.find(
    ({ key, cells }) => front.has(key) && !cells.some((cell) => quiet.plan.isSeen(...cell, 0)),
  )!;
  assert.ok(hidden(quiet, [0.72]).includes(behind.key));
  syncWorld(
    quiet,
    calm.map((one) => (one.key === behind.key ? { ...one, kind: 'needs' as const } : one)),
  );
  rest(quiet);
  assert.ok(!hidden(quiet, [quiet.camera.yaw]).includes(behind.key));
  assert.deepEqual(waitingBehind(quiet), []);

  // From the front it does not show: the button turns the block to it.
  quiet.aim.yaw = 0.72;
  rest(quiet);
  assert.deepEqual(
    waitingBehind(quiet).map(({ key }) => key),
    [behind.key],
  );
  turnBehind(quiet);
  rest(quiet);
  assert.deepEqual(waitingBehind(quiet), []);
});

test('new pull requests fall on the block, and hide or move no older one', () => {
  const world = createWorld(items(24), SCREEN);
  const { n } = world.plan;
  for (const count of [25, 28, 31]) {
    const before = new Map(world.bodies.map(({ key, cells }) => [key, cells]));
    syncWorld(world, items(count));
    assert.ok(world.bodies.some(({ drop }) => drop > 1));
    rest(world);
    for (const [key, cells] of before) assert.deepEqual(world.bodies.find((body) => body.key === key)!.cells, cells);
    assertNoOverlap(world.bodies);
    assert.deepEqual(hidden(world), []);
    assert.equal(world.plan.n, n);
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
        world.plan,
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
  assert.ok(world.bodies[0]!.out > 0.4);
  assert.equal(world.bodies[1]!.out, 0);
  assert.equal(world.bodies.filter(({ glyph }) => glyph).length, 1);

  syncWorld(world, [item(1, { kind: 'needs', lines: 5_000 }), item(2, { kind: 'merged' })]);
  rest(world);
  assert.equal(world.bodies.find(({ seed }) => seed === 1)!.cells.length, 9);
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
  // The first point of view shows each mark: it is on a wall in front that nothing hides.
  for (const body of world.bodies) {
    if (!body.glyph) continue;
    const face = markFace(body, world.plan)!;
    assert.equal(face.end, 1, `${body.key}: the mark is behind`);
    assert.ok(world.plan.isSeen(...face.cell, 0), `${body.key}: something hides the mark`);
  }
});

test('a list that was empty, or that grows a lot, gets a ground of the right size', () => {
  const world = createWorld([], SCREEN);
  syncWorld(world, items(60));
  rest(world);
  assert.equal(world.plan.n, createWorld(items(60), SCREEN).plan.n);
  const small = createWorld(items(2), SCREEN);
  const { n } = small.plan;
  syncWorld(small, items(200));
  assert.ok(small.plan.n > n);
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
  const targets = targetsOf(world);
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

test('the ground is larger for more pieces, up to 6 cells on a side, then the block only grows up', () => {
  const grounds = [2, 8, 20, 36, 64, 120, 400].map((count) => groundOf(Array<number>(count).fill(5)));
  assert.deepEqual(grounds, [2, 3, 5, 5, 6, 6, 6]);
  const [some, many] = [createWorld(items(70), SCREEN), createWorld(items(120), SCREEN)];
  assert.deepEqual([some.plan.n, many.plan.n], [6, 6]);
  assert.ok(mean(heightsOf(many).sides) > mean(heightsOf(some).sides) * 1.4);
});

test('a block that lost many pieces takes a smaller ground, and stays a tower', () => {
  const world = createWorld(items(70), SCREEN);
  for (const count of [55, 40, 25, 12]) {
    syncWorld(world, items(count));
    rest(world);
    const { sides } = heightsOf(world);
    assert.ok(mean(sides) >= world.plan.n * 0.7, `${count}: ${mean(sides)} floors on a ground of ${world.plan.n}`);
  }
  assert.ok(world.plan.n < 5);
});

test('a block with a ground of more than 6 cells grows again as a tower', () => {
  const world = createWorld(items(70), SCREEN);
  world.plan = new Plan(8, 0);
  syncWorld(world, items(70));
  rest(world);
  assert.equal(world.plan.n, 6);
  assert.equal(fullnessOf(world.bodies, world.plan), 1);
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
      for (const exit of body.exits) {
        const { axis, end } = body.side;
        const cell = exit.map((at, i) => (i === axis && end < 0 ? at + 1 - body.out : at)) as unknown as Cell;
        boxes.push({ cell, long: [0, 1, 2].map((i) => (i === axis ? body.out : 1)) });
      }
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
    const targets = targetsOf(world);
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
  syncWorld(world, items(36));
  rest(world);
  compare('after the fall', 0.05);
});

test('a large block is fast to build and to draw', () => {
  const start = performance.now();
  const world = createWorld(items(64), SCREEN);
  const built = performance.now() - start;
  const first = performance.now();
  const setting = { used: usedIn(world), plan: world.plan };
  const count = world.bodies.reduce((sum, body) => sum + countOf(meshOf(body, TINT, setting)), 0);
  const dressed = performance.now() - first;
  console.log(
    `64 pieces: built in ${built.toFixed(0)} ms, dressed in ${dressed.toFixed(0)} ms, ${Math.round(count / 3)} triangles`,
  );
  assert.ok(built < 1_500 && dressed < 500);
});

test('the houses of a block have different heights, and its walls do not go back on the same floors', () => {
  let [steps, lines] = [0, 0];
  for (let seed = 0; seed < 20; seed++) {
    const plan = new Plan(6, seed);
    const lifts = Array.from({ length: 36 }, (_, at) => plan.lift(Math.floor(at / 6), at % 6));
    if (Math.max(...lifts) - Math.min(...lifts) >= 3) steps++;
    // A line around the block: two floors where each cell of the four sides changes at the same time.
    for (let y = 3; y < 20; y++) {
      let changes = 0;
      for (let at = 0; at < 6; at++)
        for (const [x, z] of [
          [0, at],
          [5, at],
          [at, 0],
          [at, 5],
        ] as const)
          if (plan.has(x, y, z) !== plan.has(x, y - 1, z)) changes++;
      if (changes > 18) lines++;
    }
  }
  assert.ok(steps >= 18, `${steps} blocks of 20 have houses of different heights`);
  assert.equal(lines, 0);
});

test('the camera goes to the piece that the person opens, in the free part of the screen, and comes back', () => {
  const world = createWorld(items(50), SCREEN);
  rest(world);
  const before = { ...world.camera };
  let larger = 0;
  for (const { key } of [...world.bodies]) {
    focusWorld(world, { key, top: 20, bottom: 180 });
    rest(world);
    const seen = targetsOf(world).filter((target) => target.key === key);
    assert.ok(seen.length > 0, `${key} is behind the block`);
    assert.ok(world.camera.size >= before.size, `${key}: the block is smaller`);
    if (world.camera.size > before.size * 1.3) larger++;
    const body = world.bodies.find((one) => one.key === key)!;
    assert.equal(body.lit, 1);
    assert.ok(world.bodies.every((one) => one === body || one.lit === -1));
    const heights = seen.flatMap(({ points }) => points.map(([, y]) => y));
    assert.ok(Math.max(...heights) < 200 && Math.min(...heights) > 0, `${key} is out of the free part`);
  }
  assert.ok(larger > 35, `${larger} pieces of 50 are larger`);
  focusWorld(world, undefined);
  rest(world);
  assert.ok(Math.abs(world.camera.size - before.size) < 0.01);
  assert.ok(world.bodies.every(({ lit }) => lit === 0));
});

test('two fingers make the block larger around their place, in limits, and the whole block comes back', () => {
  const world = createWorld(items(40), SCREEN);
  rest(world);
  const { size, y } = world.camera;
  const middle: [number, number] = [SCREEN.width / 2, y];
  zoomWorld(world, 2, middle, [0, 0]);
  assert.ok(Math.abs(world.camera.size - size * 2) < 1e-6 && Math.abs(world.camera.y - y) < 1e-6);
  zoomWorld(world, 100, middle, [0, 0]);
  assert.ok(Math.abs(world.camera.size - size * 4) < 1e-6);
  zoomWorld(world, 1, middle, [10_000, 10_000]);
  const low = Math.min(...targetsOf(world).flatMap(({ points }) => points.map((point) => point[1])));
  const left = Math.min(...targetsOf(world).flatMap(({ points }) => points.map((point) => point[0])));
  assert.ok(low < SCREEN.height && left < SCREEN.width, 'the block is out of the screen');
  // A new list does not take the person away from what they look at.
  syncWorld(world, items(41));
  assert.equal(world.aim.size, size * 4);
  zoomWorld(world, 0.001, middle, [0, 0]);
  rest(world);
  assert.equal(world.zoom, 1);
});

test('the point between two fingers stays between them, from any side', () => {
  for (const turn of [0, 40, 200]) {
    const world = createWorld(items(40), SCREEN);
    rest(world);
    turnWorld(world, turn, 0);
    /** The place on the screen of a corner of a wall: always the same one. */
    const corner = () => {
      const { points } = targetsOf(world).at(-1)!;
      return points[0]!;
    };
    const at = [...corner()] as const;
    zoomWorld(world, 1.6, at, [12, -9]);
    const [x, y] = corner();
    assert.ok(Math.hypot(x - at[0] - 12, y - at[1] + 9) < 0.01, `turn ${turn}: ${x - at[0]}, ${y - at[1]}`);
  }
});

test('a zoom that is almost closed closes, and a larger one stays', () => {
  const world = createWorld(items(40), SCREEN);
  rest(world);
  const { size, middle } = world.camera;
  zoomWorld(world, 1.1, [60, 100], [0, 0]);
  endZoom(world);
  rest(world);
  assert.equal(world.zoom, 1);
  assert.ok(Math.abs(world.camera.size - size) < 0.01);
  assert.deepEqual(world.aim.middle, middle);
  zoomWorld(world, 2, [60, 100], [0, 0]);
  endZoom(world);
  assert.equal(world.zoom, 2);
  resetZoom(world);
  rest(world);
  assert.ok(Math.abs(world.camera.size - size) < 0.01);
});

test('a turn goes on after the finger, slows down, and stops', () => {
  const world = createWorld(items(20), SCREEN);
  rest(world);
  turnWorld(world, 20, 0);
  const { yaw } = world.camera;
  spinWorld(world, 600);
  const speeds: number[] = [];
  let before = yaw;
  for (let frame = 0; stepWorld(world, 0.016); frame++) {
    assert.ok(frame < 300, 'the block turns for ever');
    speeds.push(Math.abs(world.camera.yaw - before));
    before = world.camera.yaw;
  }
  assert.ok(world.camera.yaw < yaw - 0.8, 'it goes on in the direction of the finger');
  assert.ok(speeds.every((speed, index) => index === 0 || speed <= speeds[index - 1]! + 1e-9));
  assert.equal(world.aim.yaw, world.camera.yaw);
});

test('a slow finger, less motion, or a turn to a face leaves no speed', () => {
  const world = createWorld(items(20), SCREEN);
  rest(world);
  spinWorld(world, 20);
  assert.equal(world.spin, 0);
  spinWorld(world, 600);
  const { yaw } = world.camera;
  stepWorld(world, 0.016, true);
  assert.equal(world.camera.yaw, yaw);
  spinWorld(world, 600);
  turnBehind(world);
  assert.equal(world.spin, 0);
});

test('merged pieces have tones that differ, all of them violet', () => {
  const tones = new Set<string>();
  for (let seed = 1; seed < 60; seed++) {
    const [r, g, b] = mergedTone([0.37, 0.25, 0.66], seed);
    tones.add([r, g, b].map((part) => part.toFixed(3)).join());
    assert.ok(b > r && r > g, `${seed} is not violet`);
  }
  assert.ok(tones.size >= 5);
});
