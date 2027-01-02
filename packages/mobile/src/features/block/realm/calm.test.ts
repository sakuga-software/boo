import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld, stepWorld, syncWorld, type Item } from '../world/world';
import { createRealmStage, type Scene } from './engine/stage';
import { japan } from './japan';

/** A chip that draws nothing. */
const gl = new Proxy({} as WebGL2RenderingContext, {
  get(_, name: string) {
    if (/^[A-Z0-9_]+$/.test(name)) return name;
    if (name === 'getExtension') return () => null;
    return () => ({});
  },
});

const ready: Item = { key: 'acme/web#1', kind: 'ready', glyph: 'check', lines: 100, family: 'free', seed: 1 };
const merged: Item = { key: ready.key, kind: 'merged', lines: 100, family: 'free', seed: 1 };

/** What the stage still shows after a merge, when no piece moves any more. */
function afterMerge(isCalm: boolean) {
  const world = createWorld([ready], { width: 390, height: 600 });
  const stage = createRealmStage(gl, japan);
  const scene: Scene = {
    hour: 12,
    season: 'spring',
    time: 1,
    pixels: { width: 390, height: 600 },
    detail: 1,
    inset: 0,
    page: [0, 0, 0],
    foot: 0.05,
    isStill: false,
    isCalm,
  };
  while (stage.draw(world, scene) === 'shapes');
  syncWorld(world, [merged]);
  while (stepWorld(world, 1 / 60, isCalm)) stage.draw(world, scene);
  return stage.draw(world, { ...scene, isStill: true });
}

test('with less motion, no lamp stays in the sky after a merge', () => {
  assert.equal(afterMerge(false), 'effect');
  assert.equal(afterMerge(true), undefined);
});
