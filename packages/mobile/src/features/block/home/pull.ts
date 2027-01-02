/** The speed of a finger comes from its moves of this last time, in milliseconds. */
const RECENT = 100;

/**
 * The speed of the finger that turns the block. The times are the ones of the touches: a busy phone gives some touches
 * together, so the time when the app gets them says nothing.
 */
export function createPull() {
  let moves: { x: number; at: number }[] = [];
  return {
    start(x: number, at: number): void {
      moves = [{ x, at }];
    },
    move(x: number, at: number): void {
      moves = [...moves.filter((move) => move.at >= at - RECENT), { x, at }];
    },
    /** In points in a second. A finger that waited before it left has none. */
    speed(at: number): number {
      const recent = moves.filter((move) => move.at >= at - RECENT);
      const [first, last] = [recent[0], recent.at(-1)];
      if (!first || !last || last.at <= first.at) return 0;
      return ((last.x - first.x) / (last.at - first.at)) * 1000;
    },
  };
}
