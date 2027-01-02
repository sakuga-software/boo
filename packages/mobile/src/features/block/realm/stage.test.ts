import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld, dressWorld, type Item } from '../world/world';
import type { Picture } from './engine/painter';
import { createRealmStage, type Scene } from './engine/stage';
import { japan } from './japan';

const KINDS = ['Texture', 'Buffer', 'Framebuffer', 'VertexArray', 'Program', 'Shader'] as const;

/** A chip that draws nothing, and that knows which of its objects nobody deleted. */
function chip() {
  const alive = new Map<object, string>();
  const calls: Record<string, (...values: never[]) => unknown> = {
    getProgramParameter: () => true,
    getShaderParameter: () => true,
    getExtension: () => null,
    getUniformLocation: () => ({}),
  };
  for (const kind of KINDS) {
    calls[`create${kind}`] = () => {
      const made = {};
      alive.set(made, kind);
      return made;
    };
    calls[`delete${kind}`] = (made: object | null) => {
      if (made) assert.ok(alive.delete(made), `a ${kind} is deleted two times`);
    };
  }
  const gl = new Proxy({} as WebGL2RenderingContext, {
    get: (_, name: string) => (/^[A-Z0-9_]+$/.test(name) ? name : (calls[name] ?? (() => undefined))),
  });
  return { gl, alive };
}

const items: Item[] = Array.from({ length: 12 }, (_, index) => ({
  key: `acme/web#${index}`,
  kind: 'progress',
  lines: 100,
  family: 'free',
  seed: index,
}));

const SCENE: Scene = {
  hour: 12,
  season: 'spring',
  time: 1,
  pixels: { width: 390, height: 600 },
  detail: 1,
  inset: 0,
  page: [0, 0, 0],
  foot: 0.05,
  isStill: false,
};

test('a painted world that closes leaves nothing in the graphics chip', () => {
  const { gl, alive } = chip();
  const world = createWorld(items, { width: 390, height: 600 });
  dressWorld(world, 'garden');
  const stage = createRealmStage(gl, japan);
  const picture = { localUri: '', width: 1, height: 1 } satisfies Picture;
  stage.setPictures({ atlas: picture, sky: picture, walls: picture });
  while (stage.draw(world, SCENE) === 'shapes');
  // A phone that is too slow gets a smaller picture: the larger one must leave too.
  stage.draw(world, { ...SCENE, detail: 0.8 });
  stage.draw(world, { ...SCENE, isStill: true });
  assert.ok(alive.size > 0);
  stage.dispose();
  assert.deepEqual([...alive.values()], []);
});
