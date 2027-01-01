import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Plan } from '../world/city';
import { FAMILIES, keyOf, type Cell } from '../world/shape';
import { arrangeWorld, createWorld, OUT, type Item, type World } from '../world/world';
import { GROUND, islandOf } from './engine/island';
import { japan } from './japan';
import { atlas } from './japan/look';
import { MODE } from './engine/mode';
import { AT, STRIDE, type Mesh } from './engine/painter';
import { LAYER } from './engine/pen';
import { sightOf } from './engine/walls';
import { hourOf, moodAt, seasonOf, SEASONS } from './engine/weather';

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
const meshesOf = (world: World, season: (typeof SEASONS)[number] = 'spring') =>
  japan.meshes(world.bodies, world.plan, usedIn(world), season, ({ kind }) => OUT[kind]);

function assertGood(mesh: Mesh, label: string): void {
  for (const list of [mesh.solid, mesh.decal, mesh.glow]) {
    assert.equal(list.length % (3 * STRIDE), 0, label);
    assert.ok(list.every(Number.isFinite), `${label}: a wrong number`);
    for (let at = 0; at < list.length; at += STRIDE) {
      if (list[at + AT.layer] !== LAYER.picture) continue;
      for (const part of [list[at + AT.texture]!, list[at + AT.texture + 1]!])
        assert.ok(part >= 0 && part <= 1, `${label}: out of the picture`);
    }
  }
}

test('each piece and each garden has a good shape, in each season', () => {
  const world = createWorld(items(50), { width: 390, height: 420 });
  for (const season of SEASONS) {
    const meshes = meshesOf(world, season);
    assert.equal(meshes.length, world.bodies.length + 1);
    meshes.forEach((mesh, index) => assertGood(mesh, `${season} ${world.bodies[index]?.key ?? 'garden'}`));
  }
});

test('the pictures of an atlas are in it, and they do not overlap', () => {
  for (const pictures of [atlas.pictures, atlas.sky]) {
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

/** Does a line meet a triangle of this mesh, after its start? */
function meets(mesh: readonly number[], from: readonly number[], way: readonly number[]): boolean {
  const minus = (a: readonly number[], b: readonly number[]) => a.map((value, axis) => value - b[axis]!);
  const cross = (a: readonly number[], b: readonly number[]) => [
    a[1]! * b[2]! - a[2]! * b[1]!,
    a[2]! * b[0]! - a[0]! * b[2]!,
    a[0]! * b[1]! - a[1]! * b[0]!,
  ];
  const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  for (let at = 0; at < mesh.length; at += 3 * STRIDE) {
    if (mesh[at + AT.mode] !== MODE.solid) continue;
    const [a, b, c] = [0, 1, 2].map((corner) => mesh.slice(at + corner * STRIDE, at + corner * STRIDE + 3));
    const [ab, ac] = [minus(b!, a!), minus(c!, a!)];
    const side = cross(way, ac);
    const size = dot(ab, side);
    if (Math.abs(size) < 1e-9) continue;
    const start = minus(from, a!);
    const u = dot(start, side) / size;
    const turned = cross(start, ab);
    const v = dot(way, turned) / size;
    if (u >= 0 && v >= 0 && u + v <= 1 && dot(ac, turned) / size > 0.03) return true;
  }
  return false;
}

test('no roof and no wall hides a mark that the cubes alone show', () => {
  let count = 0;
  const lost: string[] = [];
  for (const size of [8, 20, 36, 64])
    for (let arrangement = 0; arrangement < 3; arrangement++) {
      const world = createWorld(items(size), { width: 390, height: 420 });
      for (let index = 0; index < arrangement; index++) arrangeWorld(world, items(size));
      world.bodies = world.bodies.filter((body) => !body.leaves);
      const used = usedIn(world);
      const isInCube = (from: readonly number[], way: readonly number[]) => {
        for (let far = 0.05; far < 40; far += 0.04) {
          const [x, y, z] = from.map((value, axis) => Math.floor(value + way[axis]! * far)) as [number, number, number];
          if (used(x, y, z)) return true;
        }
        return false;
      };
      const shapes = meshesOf(world).map(({ solid }, index) => {
        const body = world.bodies[index];
        if (!body) return solid;
        const moved = [...solid];
        const push = OUT[body.kind] * body.side.end;
        for (let at = 0; at < moved.length; at += STRIDE) moved[at + body.side.axis]! += moved[at + AT.push]! * push;
        return moved;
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

test('everything in the garden stands on the island, for each size of the building', () => {
  let count = 0;
  for (let n = 2; n <= 6; n++)
    for (let seed = 0; seed < 8; seed++) {
      const plan = new Plan(n, seed);
      const island = islandOf(plan);
      const empty: World['bodies'] = [];
      const [garden] = japan.meshes(
        empty,
        plan,
        () => false,
        'spring',
        () => 0,
      );
      const { solid } = garden!;
      for (let at = 0; at < solid.length; at += 6 * STRIDE) {
        const [x, y, z] = [solid[at]!, solid[at + 1]!, solid[at + 2]!];
        if (solid[at + AT.mode] !== MODE.card || Math.abs(y - GROUND) > 1e-6) continue;
        count++;
        const [dx, dz] = [x - island.middle, z - island.middle];
        const edge = island.radius(Math.atan2(dz, dx));
        assert.ok(Math.hypot(dx, dz) < edge * 0.93, `n ${n}, seed ${seed}: an object at ${x}, ${z} is in the air`);
      }
    }
  assert.ok(count > 500, `${count} objects`);
});

test('the sky changes with no jump in a day, and the sun and the moon are never there together', () => {
  let before = moodAt(japan.day, 0);
  for (let minute = 2; minute < 24 * 60; minute += 2) {
    const now = moodAt(japan.day, minute / 60);
    for (const name of ['top', 'mid', 'low', 'sun', 'sky', 'fog'] as const)
      now[name].forEach((value, index) =>
        assert.ok(Math.abs(value - before[name][index]!) < 0.03, `${name} jumps at ${minute / 60} h`),
      );
    // The disc changes only while it is off the sky, behind the hills or over the top.
    if (now.disc.join() !== before.disc.join())
      assert.ok(
        [now, before].every(({ at }) => at[1] > 0.95 || at[1] < -0.1),
        `the disc changes at ${minute / 60} h`,
      );
    before = now;
  }
  assert.deepEqual(moodAt(japan.day, 0), moodAt(japan.day, 23.999));
});

test('the hour and the season come from the date of the phone', () => {
  assert.equal(hourOf(new Date(2_027, 0, 1, 18, 30)), 18.5);
  const seasons = [0, 3, 6, 9, 11].map((month) => seasonOf(new Date(2_027, month, 15)));
  assert.deepEqual(seasons, ['winter', 'spring', 'summer', 'autumn', 'winter']);
});

test('the files of a world have the sizes that the chip expects', () => {
  const file = (name: string) => readFileSync(new URL(`../../../../assets/realms/japan/${name}`, import.meta.url));
  for (const name of ['atlas.png', 'sky.png']) {
    const png = file(name);
    assert.equal(png.readUInt32BE(16), 2_048, `${name}: the width`);
    assert.ok(png.length < 1_500_000, `${name}: ${png.length} bytes`);
  }
});
