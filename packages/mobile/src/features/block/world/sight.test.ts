import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pieceAt, targetsOf } from './pick';
import { FAMILIES } from './shape';
import { arrangeWorld, createWorld, focusWorld, stepWorld, syncWorld, turnWorld, type Item, type World } from './world';

const SCREEN = { width: 402, height: 454 };
/** The part of the screen over the sheet: it goes up behind the title. */
const FREE = { top: -110, bottom: 200 };
const LINES = [32, 140, 2_700, 18, 410, 900, 75, 260, 55, 1_300, 180, 12, 6_600, 90, 520, 1_100, 300];
const KINDS = ['merged', 'progress', 'needs', 'progress', 'ready', 'progress', 'draft', 'merged'] as const;
const items = (count: number): Item[] =>
  Array.from({ length: count }, (_, index) => ({
    key: `acme/web#${index}`,
    kind: KINDS[index % KINDS.length]!,
    lines: LINES[(index * 7) % LINES.length]!,
    family: FAMILIES[(index * 3) % FAMILIES.length]!,
    seed: index + 1,
    // The merges are the base of the block.
  })).sort((a, b) => Number(b.kind === 'merged') - Number(a.kind === 'merged'));

const rest = (world: World) => {
  for (let frame = 0; frame < 3_000 && stepWorld(world, 0.05, true); frame++);
};
const blockOf = (count: number, arrangement: number) => {
  const world = createWorld(items(count), SCREEN);
  for (let index = 0; index < arrangement; index++) arrangeWorld(world, items(count));
  rest(world);
  return world;
};

/** How much of a piece a finger can touch over the sheet, in cells on the screen. */
function seen(world: World, key: string): number {
  const targets = targetsOf(world);
  const step = 6;
  let count = 0;
  for (let x = 0; x < SCREEN.width; x += step)
    for (let y = FREE.top; y < FREE.bottom; y += step) if (pieceAt(targets, [x, y], 0, 0) === key) count++;
  return (count * step ** 2) / world.camera.size ** 2;
}

for (const count of [20, 36, 64])
  test(`the camera shows enough of each of ${count} pieces over the sheet, with few others almost clear`, () => {
    for (let arrangement = 0; arrangement < 3; arrangement++) {
      const world = blockOf(count, arrangement);
      const places = world.bodies.map(({ cells }) => cells);
      let veiled = 0;
      for (const { key, kind } of [...world.bodies]) {
        focusWorld(world, { key, ...FREE });
        rest(world);
        const size = seen(world, key);
        assert.ok(size > 1, `arrangement ${arrangement}, ${key} (${kind}): ${size.toFixed(2)} cells`);
        veiled += world.bodies.filter((body) => body.veiled).length;
      }
      assert.ok(veiled / count < 1.5, `${veiled} pieces are almost clear for ${count} ones`);
      focusWorld(world, undefined);
      rest(world);
      assert.ok(world.bodies.every((body) => !body.veiled && body.solid === 1));
      assert.deepEqual(
        world.bodies.map(({ cells }) => cells),
        places,
      );
    }
  });

test('a turn and a new list keep the open piece in sight', () => {
  const world = blockOf(64, 0);
  const key = world.bodies.find((body) => {
    focusWorld(world, { key: body.key, ...FREE });
    return world.bodies.some(({ veiled }) => veiled);
  })!.key;
  rest(world);
  for (let quarter = 0; quarter < 4; quarter++) {
    turnWorld(world, Math.PI / 2 / 0.011, 0);
    rest(world);
    assert.ok(seen(world, key) > 1, `after ${quarter + 1} quarters`);
  }
  syncWorld(world, [...items(64), { key: 'acme/web#900', kind: 'progress', lines: 900, family: 'slab', seed: 900 }]);
  rest(world);
  assert.ok(seen(world, key) > 1, 'after a new piece');
});
