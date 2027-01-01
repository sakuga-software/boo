import { MODE } from './mode';
import type { Color } from '../../skins';
import type { Vector } from './painter';

// The vertices of a shape, as the graphics chip reads them: 40 bytes for each one. A list of numbers took 2 times more,
// and the phone made an object for each part of it.

/** The bytes of a vertex. */
export const STRIDE = 40;

/**
 * What a vertex has, for the chip: the name of its type, its count of numbers, its first byte, and if the chip divides
 * it by the largest value of its type. `SCALE` gives the real value back.
 */
export const LAYOUT = [
  { type: 'FLOAT', count: 3, at: 0, isPart: false },
  { type: 'FLOAT', count: 2, at: 12, isPart: false },
  // The normal, then the layer.
  { type: 'BYTE', count: 4, at: 20, isPart: true },
  // The color, then the glow.
  { type: 'UNSIGNED_BYTE', count: 4, at: 24, isPart: true },
  // The mode, the push and the sway.
  { type: 'UNSIGNED_BYTE', count: 4, at: 28, isPart: true },
  { type: 'UNSIGNED_SHORT', count: 2, at: 32, isPart: true },
  { type: 'SHORT', count: 2, at: 36, isPart: true },
] as const;

/** The largest value of a color, of a phase, and of a place on a card. */
export const SCALE = { color: 2, phase: 64, face: 8 } as const;

const START = 64;

export interface Corner {
  at: Vector;
  u: number;
  v: number;
  normal: Vector;
  layer: number;
  color: Color;
  /** It multiplies the color. */
  light: number;
  glow: number;
  mode: number;
  /** How much it moves when the end of a piece sticks out, from 0 to 1. */
  push: number;
  sway: number;
  phase: number;
  faceX: number;
  faceY: number;
}

const clamped = (value: number, high: number) => Math.round(Math.max(0, Math.min(1, value)) * high);
const signed = (value: number, high: number) => Math.round(Math.max(-1, Math.min(1, value)) * high);

/** A list of triangles that grows. */
export class Batch {
  /** The count of vertices, and the count of numbers in `indices`. */
  vertices = 0;
  count = 0;
  private buffer = new ArrayBuffer(START * STRIDE);
  private floats = new Float32Array(this.buffer);
  private shorts = new Int16Array(this.buffer);
  private bytes = new Int8Array(this.buffer);
  private order = new Uint32Array(START * 2);

  add(corner: Corner): void {
    const { at, normal, color, light } = corner;
    const start = this.vertices++ * STRIDE;
    if (start + STRIDE > this.buffer.byteLength) this.grow();
    const { floats, shorts, bytes } = this;
    const float = start >> 2;
    floats[float] = at[0];
    floats[float + 1] = at[1];
    floats[float + 2] = at[2];
    floats[float + 3] = corner.u;
    floats[float + 4] = corner.v;
    bytes[start + 20] = signed(normal[0], 127);
    bytes[start + 21] = signed(normal[1], 127);
    bytes[start + 22] = signed(normal[2], 127);
    bytes[start + 23] = corner.layer;
    bytes[start + 24] = clamped((color[0] * light) / SCALE.color, 255);
    bytes[start + 25] = clamped((color[1] * light) / SCALE.color, 255);
    bytes[start + 26] = clamped((color[2] * light) / SCALE.color, 255);
    bytes[start + 27] = clamped(corner.glow / SCALE.color, 255);
    bytes[start + 28] = corner.mode;
    bytes[start + 29] = clamped(corner.push, 255);
    bytes[start + 30] = clamped(corner.sway, 255);
    const turns = corner.phase / SCALE.phase;
    shorts[(start + 32) >> 1] = clamped(turns - Math.floor(turns), 65_535);
    shorts[(start + 36) >> 1] = signed(corner.faceX / SCALE.face, 32_767);
    shorts[(start + 38) >> 1] = signed(corner.faceY / SCALE.face, 32_767);
  }

  /** A flat shape from its last `corners` vertices. `isFlipped`: they turn to the right. */
  close(corners: number, isFlipped: boolean): void {
    const first = this.vertices - corners;
    if (this.count + corners * 3 > this.order.length) {
      const order = new Uint32Array(this.order.length * 2);
      order.set(this.order);
      this.order = order;
    }
    for (let corner = 1; corner + 1 < corners; corner++) {
      this.order[this.count++] = first;
      this.order[this.count++] = first + corner + (isFlipped ? 1 : 0);
      this.order[this.count++] = first + corner + (isFlipped ? 0 : 1);
    }
  }

  get data(): Uint8Array {
    return new Uint8Array(this.buffer, 0, this.vertices * STRIDE);
  }

  /** The vertices of each triangle. `base`: the count of vertices before these ones in the same buffer. */
  indices(base = 0): Uint32Array {
    const order = this.order.slice(0, this.count);
    if (base > 0) for (let index = 0; index < order.length; index++) order[index]! += base;
    return order;
  }

  private grow(): void {
    const before = this.bytes;
    this.buffer = new ArrayBuffer(this.buffer.byteLength * 2);
    this.floats = new Float32Array(this.buffer);
    this.shorts = new Int16Array(this.buffer);
    this.bytes = new Int8Array(this.buffer);
    this.bytes.set(before);
  }
}

/** The parts of a shape, in the order of their drawing. */
export const PASSES = ['still', 'moving', 'decal', 'glow'] as const;
/**
 * `still`: full and with no motion of its own: the walls and the roofs. `moving`: what the wind or the water moves.
 * `decal`: a picture on a wall, with clear parts. `glow`: the lights.
 */
export type Pass = (typeof PASSES)[number];
export type Mesh = Record<Pass, Batch>;

export const newMesh = (): Mesh => ({ still: new Batch(), moving: new Batch(), decal: new Batch(), glow: new Batch() });

/** The pass of a shape that is full. */
export const passOf = (mode: number): Pass => (mode === MODE.solid ? 'still' : 'moving');
