import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Plan } from '../world/city';
import { FAMILIES, keyOf, type Cell } from '../world/shape';
import { arrangeWorld, createWorld, OUT, type Item, type World } from '../world/world';
import { GROUND, islandOf } from './engine/island';
import { cyberpunk } from './cyberpunk';
import { atlas as cyberpunkAtlas } from './cyberpunk/look';
import { haunted } from './haunted';
import { atlas as hauntedAtlas } from './haunted/look';
import { japan } from './japan';
import { atlas as japanAtlas } from './japan/look';
import { medieval } from './medieval';
import { atlas as medievalAtlas } from './medieval/look';
import { MODE } from './engine/mode';
import { createPace } from './engine/pace';
import { LAYER } from './engine/pen';
import type { Realm, Surroundings } from './engine/realm';
import { createShapes, GROUND_ID } from './engine/shapes';
import { PASSES, SCALE, STRIDE, type Batch, type Mesh } from './engine/vertex';
import { hides, sightOf } from './engine/walls';
import { hourOf, moodAt, seasonOf, SEASONS } from './engine/weather';

const WORLDS = [
  { name: 'japan', realm: japan, atlas: japanAtlas },
  { name: 'haunted', realm: haunted, atlas: hauntedAtlas },
  { name: 'medieval', realm: medieval, atlas: medievalAtlas },
  { name: 'cyberpunk', realm: cyberpunk, atlas: cyberpunkAtlas },
] as const;

const LINES = [32, 140, 2_700, 18, 410, 900, 75, 260, 55, 1_300, 180, 12, 6_600, 90, 520, 1_100, 300];
const KINDS = ['progress', 'progress', 'needs', 'merged', 'ready', 'progress', 'draft'] as const;
const items = (count: number): Item[] =>
  Array.from({ length: count }, (_, index) => {
    const seed = index + 1;
    const kind = KINDS[seed % KINDS.length]!;
    return {
      key: `acme/web#${seed}`,
      kind,
      lines: LINES[(seed * 7) % LINES.length]!,
      family: FAMILIES[(seed * 3) % FAMILIES.length]!,
      seed,
      ...(kind === 'needs' && { glyph: 'cross' as const }),
      ...(kind === 'ready' && { glyph: 'check' as const }),
    };
  });

const usedIn = ({ bodies }: World) => {
  const used = new Set(bodies.flatMap(({ cells }) => cells.map((cell) => keyOf(...cell))));
  return (...cell: Cell) => used.has(keyOf(...cell));
};
const aroundOf = (world: World): Surroundings => {
  const sights = world.bodies.flatMap((body) => sightOf(body, world.plan, OUT[body.kind]) ?? []);
  const names = new Set<string>();
  return {
    used: usedIn(world),
    hides: (box, height) => hides(sights, box, height),
    isFirst: (name) => !names.has(name) && names.add(name) !== undefined,
  };
};
/** The pieces, then the garden. */
const meshesOf = (realm: Realm, world: World, season: (typeof SEASONS)[number] = 'spring') => {
  const around = aroundOf(world);
  return [
    ...world.bodies.map((body) => realm.pieceMesh(body, around, world.plan, season)),
    realm.groundMesh(world.plan, season),
  ];
};

/** The vertices as the chip reads them. */
function verticesOf(batch: Batch) {
  const { data } = batch;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return Array.from({ length: batch.vertices }, (_, index) => {
    const at = index * STRIDE;
    const float = (place: number) => view.getFloat32(at + place * 4, true);
    return {
      at: [float(0), float(1), float(2)],
      texture: [float(3), float(4)],
      normal: [20, 21, 22].map((place) => view.getInt8(at + place) / 127),
      layer: view.getInt8(at + 23),
      color: [24, 25, 26].map((place) => (view.getUint8(at + place) / 255) * SCALE.color),
      mode: view.getUint8(at + 28),
      push: view.getUint8(at + 29) / 255,
    };
  });
}

function assertGood(mesh: Mesh, label: string): void {
  for (const pass of PASSES) {
    const vertices = verticesOf(mesh[pass]);
    const order = mesh[pass].indices();
    assert.equal(order.length % 3, 0, label);
    assert.ok(
      order.every((index) => index < vertices.length),
      `${label}: a corner that is not there`,
    );
    for (const { at, texture, layer, mode } of vertices) {
      assert.ok([...at, ...texture].every(Number.isFinite), `${label}: a wrong number`);
      if (pass === 'still') assert.equal(mode, MODE.solid, `${label}: a part that moves is with the walls`);
      if (layer === LAYER.picture)
        assert.ok(
          texture.every((part) => part >= 0 && part <= 1),
          `${label}: out of the picture`,
        );
    }
  }
}

for (const { name, realm } of WORLDS)
  test(`${name}: each piece and each garden has a good shape, in each season`, () => {
    const world = createWorld(items(50), { width: 390, height: 420 });
    for (const season of SEASONS) {
      const meshes = meshesOf(realm, world, season);
      assert.equal(meshes.length, world.bodies.length + 1);
      meshes.forEach((mesh, index) => assertGood(mesh, `${season} ${world.bodies[index]?.key ?? 'garden'}`));
    }
  });

for (const { name, realm } of WORLDS)
  test(`${name}: a floor that hangs stands on the walls beside it, and no post goes down to the roofs`, () => {
    let count = 0;
    for (const size of [20, 36, 64])
      for (let arrangement = 0; arrangement < 3; arrangement++) {
        const world = createWorld(items(size), { width: 390, height: 420 });
        for (let index = 0; index < arrangement; index++) arrangeWorld(world, items(size));
        world.bodies = world.bodies.filter((body) => !body.leaves);
        const used = usedIn(world);
        const meshes = meshesOf(realm, world);
        world.bodies.forEach((body, index) => {
          const low = Math.min(...body.cells.map((cell) => cell[1]));
          count += body.cells.filter(([x, y, z]) => y > 1 && !used(x, y - 1, z) && !used(x, y - 2, z)).length;
          const foot = Math.min(...verticesOf(meshes[index]!.still).map(({ at }) => at[1]!));
          assert.ok(foot >= low - 1.01, `${size} pieces, ${body.key}: a part ${low - foot} floors under it`);
        });
      }
    assert.ok(count > 20, `${count} floors with more than one free floor under them`);
  });

test('the pictures of an atlas are in it, and they do not overlap', () => {
  for (const pictures of WORLDS.flatMap(({ atlas }) => [atlas.pictures, atlas.sky])) {
    const parts = Object.entries(pictures).map(([name, [u, v, width, height]]) => ({
      name,
      left: u!,
      top: v!,
      right: u! + width!,
      bottom: v! + height!,
    }));
    for (const a of parts) {
      assert.ok(a.left >= 0 && a.top >= 0 && a.right <= 1 && a.bottom <= 1, `${a.name} is out of the picture`);
      for (const b of parts)
        assert.ok(
          a === b || a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
          `${a.name} is on ${b.name}`,
        );
    }
  }
});

type Triangle = readonly (readonly number[])[];
/** The triangles of the walls and the roofs, with the piece at its place. */
function trianglesOf({ still }: Mesh, axis: 0 | 1 | 2 = 0, push = 0): Triangle[] {
  const corners = verticesOf(still).map((vertex) =>
    vertex.at.map((value, side) => (side === axis ? value + vertex.push * push : value)),
  );
  const order = still.indices();
  return Array.from({ length: order.length / 3 }, (_, index) =>
    [0, 1, 2].map((corner) => corners[order[index * 3 + corner]!]!),
  );
}

const boxes = new WeakMap<readonly Triangle[], readonly [number[], number[]]>();
function boxOf(triangles: readonly Triangle[]): readonly [number[], number[]] {
  let box = boxes.get(triangles);
  if (!box) {
    const [low, high] = [
      [Infinity, Infinity, Infinity],
      [-Infinity, -Infinity, -Infinity],
    ];
    for (const point of triangles.flat())
      point.forEach((value, axis) => {
        low![axis] = Math.min(low![axis]!, value);
        high![axis] = Math.max(high![axis]!, value);
      });
    boxes.set(triangles, (box = [low!, high!]));
  }
  return box;
}

/** Does a line meet one of these triangles, after its start? */
function meets(triangles: readonly Triangle[], from: readonly number[], way: readonly number[]): boolean {
  const minus = (a: readonly number[], b: readonly number[]) => a.map((value, axis) => value - b[axis]!);
  const cross = (a: readonly number[], b: readonly number[]) => [
    a[1]! * b[2]! - a[2]! * b[1]!,
    a[2]! * b[0]! - a[0]! * b[2]!,
    a[0]! * b[1]! - a[1]! * b[0]!,
  ];
  const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  // A line that does not meet the box of the piece meets none of its triangles.
  const [low, high] = boxOf(triangles);
  let [near, far] = [0, Infinity];
  for (const axis of [0, 1, 2]) {
    const [one, two] = [(low[axis]! - from[axis]!) / way[axis]!, (high[axis]! - from[axis]!) / way[axis]!];
    near = Math.max(near, Math.min(one, two));
    far = Math.min(far, Math.max(one, two));
  }
  if (near > far) return false;
  return triangles.some(([a, b, c]) => {
    const [ab, ac] = [minus(b!, a!), minus(c!, a!)];
    const side = cross(way, ac);
    const size = dot(ab, side);
    if (Math.abs(size) < 1e-9) return false;
    const start = minus(from, a!);
    const u = dot(start, side) / size;
    const turned = cross(start, ab);
    const v = dot(way, turned) / size;
    return u >= 0 && v >= 0 && u + v <= 1 && dot(ac, turned) / size > 0.03;
  });
}

for (const { name, realm } of WORLDS)
  test(`${name}: no roof and no wall hides a mark that the cubes alone show`, () => {
    let count = 0;
    const lost: string[] = [];
    for (const size of [8, 20, 36, 64])
      for (let arrangement = 0; arrangement < 3; arrangement++) {
        const world = createWorld(items(size), { width: 390, height: 420 });
        for (let index = 0; index < arrangement; index++) arrangeWorld(world, items(size));
        world.bodies = world.bodies.filter((body) => !body.leaves);
        const used = usedIn(world);
        const ends = new Map(world.bodies.flatMap((body) => body.exits.map((cell) => [keyOf(...cell), body] as const)));
        const isInCube = (from: readonly number[], way: readonly number[]) => {
          for (let far = 0.05; far < 40; far += 0.04) {
            const [x, y, z] = from.map((value, axis) => Math.floor(value + way[axis]! * far)) as [
              number,
              number,
              number,
            ];
            if (used(x, y, z)) return true;
            // A piece that waits for the person is also in a part of the next cell.
            const piece = ends.get(keyOf(x, y, z));
            if (piece) {
              const { side, kind } = piece;
              const at = from[side.axis]! + way[side.axis]! * far;
              if ((side.end > 0 ? at - Math.floor(at) : Math.ceil(at) - at) < OUT[kind]) return true;
            }
          }
          return false;
        };
        const shapes = meshesOf(realm, world).map((mesh, index) => {
          const body = world.bodies[index];
          return body ? trianglesOf(mesh, body.side.axis, OUT[body.kind] * body.side.end) : trianglesOf(mesh);
        });
        for (const body of world.bodies) {
          const sight = sightOf(body, world.plan, OUT[body.kind]);
          if (!sight) continue;
          for (const way of sight.to) {
            if (sight.from.filter((from) => isInCube(from, way)).length > 1) continue;
            count++;
            const hidden = sight.from.filter((from) => shapes.some((shape) => meets(shape, from, way)));
            if (hidden.length >= 4) lost.push(`${size} pieces, arrangement ${arrangement}, ${body.key}`);
          }
        }
      }
    assert.ok(count > 50, `${count} views of a mark`);
    assert.deepEqual(lost, []);
  });

for (const { name, realm } of WORLDS)
  test(`${name}: everything in the garden stands on the island, for each size of the building`, () => {
    let count = 0;
    for (let n = 2; n <= 6; n++)
      for (let seed = 0; seed < 8; seed++) {
        const plan = new Plan(n, seed);
        const island = islandOf(plan);
        const feet = verticesOf(realm.groundMesh(plan, 'spring').moving);
        // A card has 4 corners, which have the same place: its foot.
        for (let index = 0; index < feet.length; index += 4) {
          const { at, mode } = feet[index]!;
          const [x, y, z] = at as [number, number, number];
          if (mode !== MODE.card || Math.abs(y - GROUND) > 1e-6) continue;
          count++;
          const [dx, dz] = [x - island.middle, z - island.middle];
          const edge = island.radius(Math.atan2(dz, dx));
          assert.ok(Math.hypot(dx, dz) < edge * 0.93, `n ${n}, seed ${seed}: an object at ${x}, ${z} is in the air`);
        }
      }
    assert.ok(count > 500, `${count} objects`);
  });

for (const { name: world, realm } of WORLDS)
  test(`${world}: the sky changes with no jump in a day, and the sun and the moon are never there together`, () => {
    let before = moodAt(realm.day, 0);
    for (let minute = 2; minute < 24 * 60; minute += 2) {
      const now = moodAt(realm.day, minute / 60);
      for (const name of ['top', 'mid', 'low', 'sun', 'sky', 'fog'] as const)
        now[name].forEach((value, index) =>
          assert.ok(Math.abs(value - before[name][index]!) < 0.03, `${name} jumps at ${minute / 60} h`),
        );
      // The disc changes only while it is off the sky, behind the hills or beside the screen.
      if (now.disc.join() !== before.disc.join())
        assert.ok(
          [now, before].every(({ at }) => at[1] > 0.95 || at[0] > 1.15),
          `the disc changes at ${minute / 60} h`,
        );
      before = now;
    }
    assert.deepEqual(moodAt(realm.day, 0), moodAt(realm.day, 23.999));
  });

test('the hour and the season come from the date of the phone', () => {
  assert.equal(hourOf(new Date(2_027, 0, 1, 18, 30)), 18.5);
  const seasons = [0, 3, 6, 9, 11].map((month) => seasonOf(new Date(2_027, month, 15)));
  assert.deepEqual(seasons, ['winter', 'spring', 'summer', 'autumn', 'winter']);
});

test('the files of a world have the sizes that the chip expects', () => {
  for (const { name } of WORLDS)
    for (const picture of ['atlas.png', 'sky.png']) {
      const png = readFileSync(new URL(`../../../../assets/realms/${name}/${picture}`, import.meta.url));
      assert.equal(png.readUInt32BE(16), 2_048, `${name}, ${picture}: the width`);
      assert.ok(png.length < 1_500_000, `${name}, ${picture}: ${png.length} bytes`);
    }
});

/** The numbers of the pieces that got a shape since the last call. */
function recorder() {
  let made: number[] = [];
  let gone: number[] = [];
  const shapes = createShapes(japan, { setPiece: (id, mesh) => (mesh ? made : gone).push(id) });
  return (world: World) => {
    [made, gone] = [[], []];
    const isChanged = shapes.watch(world, 'spring');
    while (shapes.work(1_000));
    return { isChanged, made, gone, idOf: shapes.idOf };
  };
}

test('a change of one piece makes only the shapes that it touches', () => {
  const world = createWorld(items(50), { width: 390, height: 420 });
  const update = recorder();
  const first = update(world);
  assert.equal(first.made.length, world.bodies.length + 1);
  assert.ok(first.made.includes(GROUND_ID));
  assert.deepEqual(update(world).made, [], 'nothing changed');
  const body = world.bodies.find(({ kind }) => kind === 'progress')!;
  body.kind = 'merged';
  const second = update(world);
  assert.ok(second.made.includes(second.idOf(body)!));
  assert.ok(second.made.length < 6, `${second.made.length} shapes for one piece`);
});

for (const { name, realm } of WORLDS)
  test(`${name}: a shape that was not made again is the shape that the block needs now`, () => {
    const world = createWorld(items(40), { width: 390, height: 420 });
    const kept = new Map<number, Mesh>();
    const shapes = createShapes(realm, { setPiece: (id, mesh) => (mesh ? kept.set(id, mesh) : kept.delete(id)) });
    const finish = (of: typeof shapes, now: World) => {
      of.watch(now, 'spring');
      while (of.work(1_000));
    };
    finish(shapes, world);
    // A piece on the top leaves: its neighbors get a roof or a wall where it was.
    const top = world.bodies.reduce((best, body) =>
      Math.max(...body.cells.map((cell) => cell[1])) > Math.max(...best.cells.map((cell) => cell[1])) ? body : best,
    );
    world.bodies = world.bodies.filter((body) => body !== top);
    finish(shapes, world);
    const fresh = new Map<number, Mesh>();
    const again = createShapes(realm, { setPiece: (id, mesh) => mesh && fresh.set(id, mesh) });
    finish(again, world);
    assert.equal(kept.size, world.bodies.length + 1);
    for (const body of world.bodies) {
      const [old, now] = [kept.get(shapes.idOf(body)!)!, fresh.get(again.idOf(body)!)!];
      for (const pass of PASSES) assert.deepEqual(old[pass].data, now[pass].data, `${body.key}: ${pass}`);
    }
  });

for (const { name, realm } of WORLDS)
  test(`${name}: the corners of a full shape turn to the left of its normal, because the chip does not draw the back`, () => {
    const world = createWorld(items(30), { width: 390, height: 420 });
    for (const mesh of meshesOf(realm, world)) {
      const vertices = verticesOf(mesh.still);
      const order = mesh.still.indices();
      const turns = new Set(
        Array.from({ length: order.length / 3 }, (_, at) => order.slice(at * 3, at * 3 + 3).join()),
      );
      for (let index = 0; index < order.length; index += 3) {
        // The rock has the two sides.
        if (turns.has([order[index], order[index + 2], order[index + 1]].join())) continue;
        const [a, b, c] = [0, 1, 2].map((corner) => vertices[order[index + corner]!]!);
        const [ab, ac] = [b!, c!].map((corner) => corner.at.map((value, axis) => value - a!.at[axis]!));
        const normal = [
          ab![1]! * ac![2]! - ab![2]! * ac![1]!,
          ab![2]! * ac![0]! - ab![0]! * ac![2]!,
          ab![0]! * ac![1]! - ab![1]! * ac![0]!,
        ];
        const facing = normal.reduce((sum, value, axis) => sum + value * a!.normal[axis]!, 0);
        assert.ok(facing > -1e-4, `a wall that is not drawn: ${facing}`);
      }
    }
  });

test('a phone that is too slow for a motion gets a smaller picture, and a fast one keeps it', () => {
  const fast = createPace();
  for (let frame = 0; frame < 200; frame++) fast.note(frame % 30 === 0 ? 500 : 17);
  assert.equal(fast.detail, 1);
  const slow = createPace();
  for (let frame = 0; frame < 20; frame++) slow.note(33);
  assert.equal(slow.detail, 0.8);
  for (let frame = 0; frame < 200; frame++) slow.note(33);
  assert.equal(slow.detail, 0.65);
});
