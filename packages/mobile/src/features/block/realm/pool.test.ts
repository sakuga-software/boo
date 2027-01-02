import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WHITE } from './engine/pen';
import { Pool, REST, type Part } from './engine/pool';
import type { Program } from './engine/program';
import { Batch, STRIDE } from './engine/vertex';

/** A chip that keeps its buffers, and the triangles of each draw. */
function chip() {
  const buffers = { vertices: new Uint8Array(), indices: new Uint8Array() };
  const draws: { count: number; drop: number; push: readonly number[]; marks: number[] }[] = [];
  let uploads = 0;
  let values: { drop: number; push: readonly number[] } = { drop: 0, push: [] };
  const nameOf = (target: number) => (target === 1 ? 'vertices' : 'indices');
  const gl = {
    ARRAY_BUFFER: 1,
    ELEMENT_ARRAY_BUFFER: 2,
    createVertexArray: () => ({}),
    createBuffer: () => ({}),
    bindVertexArray() {},
    bindBuffer() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    bufferData(target: number, size: number) {
      buffers[nameOf(target)] = new Uint8Array(size);
    },
    bufferSubData(target: number, at: number, data: Uint8Array | Uint32Array) {
      uploads++;
      buffers[nameOf(target)].set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), at);
    },
    drawElements(_mode: number, count: number, _type: number, at: number) {
      const order = new Uint32Array(buffers.indices.buffer, at, count);
      const view = new DataView(buffers.vertices.buffer);
      // The first number of a vertex says which piece it comes from.
      const marks = [...new Set(Array.from(order, (index) => view.getFloat32(index * STRIDE, true)))];
      draws.push({ count, ...values, marks });
    },
  } as unknown as WebGL2RenderingContext;
  const program = {
    number: (name: string, value: number) => name === 'uDrop' && (values = { ...values, drop: value }),
    vector: (name: string, ...push: number[]) => name === 'uPush' && (values = { ...values, push }),
  } as unknown as Program;
  return {
    gl,
    /** Draws, and returns what the chip did. */
    draw(pool: Pool, parts?: ReadonlyMap<number, Part>, isWanted?: (part: Part) => boolean) {
      draws.length = 0;
      pool.draw(program, parts, isWanted);
      return [...draws];
    },
    takeUploads() {
      const count = uploads;
      uploads = 0;
      return count;
    },
  };
}

/** `count` triangles whose vertices all have this mark. */
function batchOf(mark: number, count = 1): Batch {
  const batch = new Batch();
  const look = { u: 0, v: 0, normal: [0, 1, 0], layer: 0, color: WHITE, light: 1, glow: 0, mode: 0 } as const;
  for (let index = 0; index < count; index++) {
    for (let corner = 0; corner < 3; corner++)
      batch.add({ ...look, at: [mark, index, corner], push: 0, sway: 0, phase: 0, faceX: 0, faceY: 0 });
    batch.close(3, false);
  }
  return batch;
}

const partsOf = (...changes: Partial<Part>[]) =>
  new Map(changes.map((change, index) => [index + 1, { ...REST, ...change }]));

test('pieces at the same place are one draw, and a piece that moves has its own', () => {
  const { gl, draw } = chip();
  const pool = new Pool(gl, 0);
  for (const id of [1, 2, 3]) pool.set(id, batchOf(id));
  assert.deepEqual(
    draw(pool, partsOf({}, {}, {})).map(({ count, marks }) => [count, marks]),
    [[9, [1, 2, 3]]],
  );
  const moved = draw(pool, partsOf({}, { drop: 2 }, {}));
  assert.deepEqual(
    moved.map(({ drop, marks }) => [drop, marks]),
    [
      [0, [1]],
      [2, [2]],
      [0, [3]],
    ],
  );
});

test('each value that goes to the chip keeps two pieces apart', () => {
  const { gl, draw } = chip();
  const pool = new Pool(gl, 0);
  for (const id of [1, 2]) pool.set(id, batchOf(id));
  for (const change of [
    { drop: 1 },
    { push: [1, 0, 0] },
    { push: [0, 1, 0] },
    { push: [0, 0, 1] },
    { alpha: 0.5 },
    { light: 1 },
    { wave: 1 },
    { scale: 0.5 },
  ] as Partial<Part>[])
    assert.equal(draw(pool, partsOf({}, change)).length, 2, JSON.stringify(change));
});

test('a new shape of a piece takes the place of the old one, with one write', () => {
  const { gl, draw, takeUploads } = chip();
  const pool = new Pool(gl, 0);
  for (const id of [1, 2, 3, 4]) pool.set(id, batchOf(id, 4));
  takeUploads();
  pool.set(2, batchOf(20, 1));
  assert.equal(takeUploads(), 2, 'its vertices and its indices only');
  const seen = draw(pool, partsOf({}, {}, {}, {})).flatMap(({ marks }) => marks);
  assert.deepEqual(
    seen.sort((a, b) => a - b),
    [1, 3, 4, 20],
  );
});

test('a full buffer grows and keeps all the pieces, and a piece that left is not drawn', () => {
  const { gl, draw } = chip();
  const pool = new Pool(gl, 0);
  for (let id = 1; id <= 40; id++) pool.set(id, batchOf(id, 1 + (id % 5)));
  for (let id = 1; id <= 40; id += 3) pool.delete(id);
  for (let id = 2; id <= 40; id += 3) pool.set(id, batchOf(id + 100, 6));
  const seen = draw(pool)
    .flatMap(({ marks }) => marks)
    .sort((a, b) => a - b);
  const wanted = Array.from({ length: 40 }, (_, index) => index + 1)
    .filter((id) => id % 3 !== 1)
    .map((id) => (id % 3 === 2 ? id + 100 : id))
    .sort((a, b) => a - b);
  assert.deepEqual(seen, wanted);
});

test('a piece that nobody sees, or that the pass does not want, is not drawn', () => {
  const { gl, draw } = chip();
  const pool = new Pool(gl, 0);
  for (const id of [1, 2, 3]) pool.set(id, batchOf(id));
  const parts = partsOf({ alpha: 0 }, { alpha: 0.4 }, {});
  assert.deepEqual(
    draw(pool, parts).map(({ marks }) => marks),
    [[2], [3]],
  );
  assert.deepEqual(
    draw(pool, parts, ({ alpha }) => alpha > 0.99).map(({ marks }) => marks),
    [[3]],
  );
});
