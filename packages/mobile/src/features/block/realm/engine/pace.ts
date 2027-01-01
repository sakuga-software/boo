// A phone that cannot draw a moving world in time gets a smaller picture. A fast phone keeps all the pixels.

/** The parts of the full size that a phone can get, from the best one. */
const STEPS = [1, 0.8, 0.65] as const;
/** A mean over this time, in milliseconds, is too slow: under 42 frames in a second. */
const SLOW = 24;
/** A longer frame is an accident, such as an app that comes back: it says nothing about the chip. */
const ACCIDENT = 120;
const COUNT = 20;

export function createPace() {
  let step = 0;
  let sum = 0;
  let count = 0;
  return {
    get detail(): number {
      return STEPS[step]!;
    },
    /** A frame follows a motion that stopped: its time is a pause. */
    rest(): void {
      sum = 0;
      count = 0;
    },
    /** `time`: the milliseconds between two frames of a motion. */
    note(time: number): void {
      if (time > ACCIDENT) return;
      sum += time;
      if (++count < COUNT) return;
      if (sum / count > SLOW && step < STEPS.length - 1) step++;
      sum = 0;
      count = 0;
    },
  };
}
