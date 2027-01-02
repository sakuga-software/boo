import type { Program } from './program';
import { LAYOUT, STRIDE, type Batch } from './vertex';

// The shapes of many pieces in one buffer of the graphics chip. A piece that changes writes only its own part, and the
// pieces that do not move are one draw.

/** The place of a piece on a frame. */
export interface Part {
  drop: number;
  push: [x: number, y: number, z: number];
  scale: number;
  middle: readonly [x: number, y: number, z: number];
  alpha: number;
  light: number;
  /** The light of a merge that goes through the piece, from 0 to 1. */
  wave: number;
}

export const REST: Part = { drop: 0, push: [0, 0, 0], scale: 1, middle: [0, 0, 0], alpha: 1, light: 0, wave: 0 };

interface Slot {
  batch: Batch;
  firstVertex: number;
  firstIndex: number;
}

const isSame = (a: Part, b: Part): boolean =>
  a === b ||
  (a.drop === b.drop &&
    a.push[0] === b.push[0] &&
    a.push[1] === b.push[1] &&
    a.push[2] === b.push[2] &&
    a.alpha === b.alpha &&
    a.light === b.light &&
    a.wave === b.wave &&
    // The middle counts only for a piece that changes its size.
    a.scale === 1 &&
    b.scale === 1);

export class Pool {
  private readonly array: WebGLVertexArrayObject | null;
  private readonly vertexBuffer: WebGLBuffer | null;
  private readonly indexBuffer: WebGLBuffer | null;
  /** In the order of their places in the buffers. */
  private slots = new Map<number, Slot>();
  private vertices = { used: 0, size: 0 };
  private indices = { used: 0, size: 0 };

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly usage: number,
  ) {
    this.array = gl.createVertexArray();
    this.vertexBuffer = gl.createBuffer();
    this.indexBuffer = gl.createBuffer();
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    LAYOUT.forEach(({ type, count, at, isPart }, index) => {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, count, gl[type], isPart, STRIDE, at);
    });
    gl.bindVertexArray(null);
  }

  /** Writes the shape of a piece. A piece with the same number loses its older shape. */
  set(id: number, batch: Batch): void {
    this.slots.delete(id);
    if (batch.count === 0) return;
    const { vertices, indices } = this;
    if (vertices.used + batch.vertices > vertices.size || indices.used + batch.count > indices.size) {
      this.slots.set(id, { batch, firstVertex: 0, firstIndex: 0 });
      this.pack();
      return;
    }
    const slot = { batch, firstVertex: vertices.used, firstIndex: indices.used };
    this.slots.set(id, slot);
    vertices.used += batch.vertices;
    indices.used += batch.count;
    this.open();
    this.write(slot);
    this.gl.bindVertexArray(null);
  }

  delete(id: number): void {
    this.slots.delete(id);
  }

  /** Writes all the shapes again with no hole between them, and with room for new ones. */
  private pack(): void {
    const { gl, vertices, indices } = this;
    vertices.used = 0;
    indices.used = 0;
    for (const slot of this.slots.values()) {
      slot.firstVertex = vertices.used;
      slot.firstIndex = indices.used;
      vertices.used += slot.batch.vertices;
      indices.used += slot.batch.count;
    }
    vertices.size = Math.ceil(vertices.used * 1.5);
    indices.size = Math.ceil(indices.used * 1.5);
    this.open();
    gl.bufferData(gl.ARRAY_BUFFER, vertices.size * STRIDE, this.usage);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices.size * 4, this.usage);
    for (const slot of this.slots.values()) this.write(slot);
    gl.bindVertexArray(null);
  }

  private open(): void {
    const { gl } = this;
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
  }

  private write({ batch, firstVertex, firstIndex }: Slot): void {
    const { gl } = this;
    gl.bufferSubData(gl.ARRAY_BUFFER, firstVertex * STRIDE, batch.data);
    gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, firstIndex * 4, batch.indices(firstVertex));
  }

  /** Draws the pieces that have a part. Without `parts`, all of them are at rest. */
  draw(program: Program, parts?: ReadonlyMap<number, Part>, isWanted?: (part: Part) => boolean): void {
    const { gl } = this;
    gl.bindVertexArray(this.array);
    let from = 0;
    let count = 0;
    let now: Part | undefined;
    const flush = () => {
      if (!now || count === 0) return;
      program.vector('uPush', ...now.push);
      program.vector('uPiece', ...now.middle);
      program.number('uScale', now.scale);
      program.number('uDrop', now.drop);
      program.number('uAlpha', now.alpha);
      program.number('uLight', now.light);
      program.number('uWave', now.wave);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, from * 4);
    };
    for (const [id, { batch, firstIndex }] of this.slots) {
      const part = parts ? parts.get(id) : REST;
      if (!part || part.alpha <= 0 || (isWanted && !isWanted(part))) continue;
      if (now && from + count === firstIndex && isSame(now, part)) {
        count += batch.count;
        continue;
      }
      flush();
      now = part;
      from = firstIndex;
      count = batch.count;
    }
    flush();
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteVertexArray(this.array);
    gl.deleteBuffer(this.vertexBuffer);
    gl.deleteBuffer(this.indexBuffer);
  }
}
