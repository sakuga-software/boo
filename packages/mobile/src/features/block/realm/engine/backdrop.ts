import type { Color } from '../../skins';
import type { Card } from './painter';
import type { Atlas } from './pen';

// The pictures of the sky. The camera has no perspective, so each layer goes at its own speed when the block turns.

export interface View {
  /** In points. */
  width: number;
  height: number;
  /** The turn of the camera, in turns. */
  turn: number;
  /** In seconds. */
  time: number;
}

interface Layer {
  /** Its place around the person, from 0 to 1. */
  at: number;
  /** The width of a full turn, for a screen of a width of 1: a far layer has a small one. */
  around: number;
  /** The wind, in points for a second. */
  speed: number;
  /** The line of its foot, in points from the top. */
  foot: number;
  height: number;
  tint: Color;
  alpha?: number;
  paint?: Card['paint'];
  isFlipped?: boolean;
  /** The count of turns that it makes when the block makes one. */
  turns?: number;
}

const SKY = { from: 'sky', paint: 'tint' } as const;
const wrapped = (value: number, size: number) => ((value % size) + size) % size;

export function backdropOf<Name extends string>(atlas: Atlas<Name>, { width, turn, time }: View) {
  const ratioOf = (name: Name) => atlas[name][4]!;
  return {
    /** A picture that comes back at its place after a full turn. */
    one(name: Name, layer: Layer): Card {
      const { height, foot, tint, alpha = 1, paint = 'tint', isFlipped = false, turns = 1 } = layer;
      const wide = height * ratioOf(name);
      const loop = Math.max(width + wide * 1.6, layer.around);
      const x = wrapped((layer.at + turn * turns) * loop + time * layer.speed, loop) - wide;
      const box = atlas[name].slice(0, 4);
      return { ...SKY, x, y: foot - height, width: wide, height, box, tint, alpha, paint, isFlipped, soft: 'both' };
    },
    /** A band that fills the width: a picture, then the same in a mirror. */
    band(name: Name, { foot, height, tint }: Pick<Layer, 'foot' | 'height' | 'tint'>): Card[] {
      const wide = height * ratioOf(name);
      return [0, 1].map((index) => ({
        ...SKY,
        x: wrapped((index * 0.5 + turn) * wide * 2, wide * 2) - wide,
        y: foot - height,
        width: wide + 1,
        height,
        box: atlas[name].slice(0, 4),
        tint,
        alpha: 1,
        paint: 'own' as const,
        isFlipped: index === 1,
      }));
    },
    /** Half a cloud, then the same in a mirror. `half`: the width of one of them. */
    mist(name: Name, layer: Omit<Layer, 'height' | 'foot'> & { half: number; top: number }): Card[] {
      const { half, top, tint, alpha = 1 } = layer;
      const loop = Math.max(width + half * 2.4, layer.around);
      const x = wrapped((layer.at + turn) * loop + time * layer.speed, loop) - half * 2;
      const [left, up, wide, high] = atlas[name] as [number, number, number, number];
      return [0, 1].map((index) => ({
        ...SKY,
        x: x + index * half,
        y: top,
        width: half,
        height: half / ratioOf(name),
        // The side where the two halves touch stays a little inside the picture.
        box: [left, up, wide - 0.002, high],
        tint,
        alpha,
        isFlipped: index === 1,
        soft: index === 0 ? ('left' as const) : ('right' as const),
      }));
    },
  };
}
