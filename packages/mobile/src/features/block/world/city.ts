import { noise } from './shape';

// The plan of the building: where the pieces can go, before there is any piece. It depends only on the
// arrangement and the place, never on the count of the pieces. So a new piece never changes the floors under it.

type Cut = 'corner' | 'corners' | 'side' | 'slot';

/** A way to build. The arrangement takes one, so **Arrange** gives another building, not only other pieces. */
interface Manner {
  /** The floors of a band: each band of floors has its own ground plan. */
  band: readonly [min: number, max: number];
  cuts: readonly Cut[];
  /** How much higher than the others a part of the building can be, for a ground of 6 cells. */
  rise: number;
  /** The high parts are towers on the corners, or any part. */
  corners: boolean;
}

const MANNERS: readonly Manner[] = [
  // Houses on houses: many small cuts.
  { band: [2, 3], cuts: ['corner', 'slot', 'corner', 'side', 'corners'], rise: 3, corners: false },
  // A castle: long walls, and towers on the corners.
  { band: [3, 4], cuts: ['corners', 'slot', 'corner'], rise: 4, corners: true },
  // Large floors that hang over narrow ones.
  { band: [2, 4], cuts: ['side', 'corner', 'side', 'slot'], rise: 3, corners: false },
];

/** One value of a list, always the same for the same seeds. */
export const pick = <T>(list: readonly T[], ...seeds: number[]): T => list[Math.floor(noise(...seeds) * list.length)]!;

/** The first point of view of the camera. The three others are a quarter of a turn apart. */
export const YAW = 0.72;
export const PITCH = 0.5;
/** For each point of view, the step of a ray from a cell to the camera. */
const RAYS = [0, 1, 2, 3].map((face) => {
  const yaw = YAW + (face * Math.PI) / 2;
  return [Math.sin(yaw) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(yaw) * Math.cos(PITCH)].map((part) => part * 0.2);
}) as [number, number, number][];

export class Plan {
  private readonly floors: boolean[][] = [];
  /** The cells of each floor that show on a side. */
  private readonly sides: boolean[][] = [];
  private readonly seen = new Map<number, boolean>();
  private readonly lifts: number[];
  private readonly manner: Manner;
  private bands = 0;

  constructor(
    readonly n: number,
    readonly seed: number,
  ) {
    this.manner = pick(MANNERS, seed, 11);
    this.lifts = this.roofline();
  }

  /** Is this cell a part of the building? */
  has(x: number, y: number, z: number): boolean {
    const { n } = this;
    if (x < 0 || z < 0 || y < 0 || x >= n || z >= n) return false;
    while (this.floors.length <= y) this.addBand();
    return this.floors[y]![x * n + z]!;
  }

  /** How much higher than the lowest part this column must be. */
  lift(x: number, z: number): number {
    return this.lifts[x * this.n + z]!;
  }

  /** The first cell of the building in this column, from a floor. */
  next(x: number, y: number, z: number): number {
    while (!this.has(x, y, z)) y++;
    return y;
  }

  /** Does this cell show on this side of the building? */
  shows(x: number, y: number, z: number, dx: number, dz: number): boolean {
    return !this.has(x + dx, y, z + dz);
  }

  isSide(x: number, y: number, z: number): boolean {
    return this.has(x, y, z) && this.sides[y]![x * this.n + z]!;
  }

  /** Does the camera see a wall of this cell from a point of view, when the building is complete? */
  isSeen(x: number, y: number, z: number, face: number): boolean {
    const key = ((y * this.n + x) * this.n + z) * 4 + face;
    let seen = this.seen.get(key);
    if (seen === undefined) {
      seen = this.look(x, y, z, face);
      this.seen.set(key, seen);
    }
    return seen;
  }

  private look(x: number, y: number, z: number, face: number): boolean {
    const [dx, dy, dz] = RAYS[face]!;
    const isFree = (fromX: number, fromZ: number) => {
      let [px, py, pz] = [fromX + dx * 0.1, y + 0.5, fromZ + dz * 0.1];
      while (px > 0 && pz > 0 && px < this.n && pz < this.n) {
        if (this.has(Math.floor(px), Math.floor(py), Math.floor(pz))) return false;
        px += dx;
        py += dy;
        pz += dz;
      }
      return true;
    };
    return isFree(dx > 0 ? x + 1 : x, z + 0.5) || isFree(x + 0.5, dz > 0 ? z + 1 : z);
  }

  /** A wide band comes after each narrow one: the building hangs over its narrow floors, and is no pyramid. */
  private addBand(): void {
    const { n, seed } = this;
    const { band, cuts } = this.manner;
    const at = this.bands++;
    const count = band[0] + Math.floor(noise(seed, at, 1) * (band[1] - band[0] + 1));
    const floor = Array<boolean>(n * n).fill(true);
    const isNarrow = n > 2 && at % 2 === (noise(seed, 77) < 0.5 ? 0 : 1);
    if (isNarrow) this.cut(floor, pick(cuts, seed, at, 2), at);
    const isFull = (x: number, z: number) => x >= 0 && z >= 0 && x < n && z < n && floor[x * n + z];
    const side = floor.map((_, column) => {
      const [x, z] = [Math.floor(column / n), column % n];
      return !(isFull(x - 1, z) && isFull(x + 1, z) && isFull(x, z - 1) && isFull(x, z + 1));
    });
    for (let index = 0; index < count; index++) {
      this.floors.push(floor);
      this.sides.push(side);
    }
  }

  private cut(floor: boolean[], cut: Cut, at: number): void {
    const { n, seed } = this;
    const size = (index: number) => (n < 4 ? 1 : 1 + Math.floor(noise(seed, at, index) * Math.min(2, n - 3)));
    const turn = Math.floor(noise(seed, at, 3) * 4);
    const [wide, deep] = [size(4), size(5)];
    const from = 1 + Math.floor(noise(seed, at, 6) * Math.max(1, n - 2 - wide));
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++) {
        const isOut = {
          corner: a < wide + (n > 4 ? 1 : 0) && b < deep,
          corners: (a < wide && b < deep) || (a >= n - deep && b >= n - wide),
          side: b < 1,
          slot: n > 3 ? a >= from && a < from + wide + 1 && a < n - 1 && b < 1 : a === 0 && b === 0,
        }[cut];
        if (!isOut) continue;
        const [x, z] = [
          [a, b],
          [b, n - 1 - a],
          [n - 1 - a, n - 1 - b],
          [n - 1 - b, a],
        ][turn]!;
        floor[x! * n + z!] = false;
      }
  }

  private roofline(): number[] {
    const { n, seed } = this;
    const { rise, corners } = this.manner;
    const high = Math.round((rise * n) / 6);
    const part = (at: number, split: number) => (at < split ? 0 : 1);
    const splits = [1, 2].map((index) => Math.max(1, Math.round(n * (0.35 + noise(seed, index, 8) * 0.3))));
    // The four parts have four heights, from 0 to `high`.
    const order = [0, 1, 2, 3].sort((a, b) => noise(seed, a, 9) - noise(seed, b, 9));
    return Array.from({ length: n * n }, (_, column) => {
      const [x, z] = [Math.floor(column / n), column % n];
      if (corners && n > 3) {
        const edge = (at: number) => at < 2 || at >= n - 2;
        const tower = order[part(x, n / 2) * 2 + part(z, n / 2)]!;
        return edge(x) && edge(z) && tower > 0 ? Math.round((high * (tower + 1)) / 4) : 0;
      }
      return Math.round((high * order[part(x, splits[0]!) * 2 + part(z, splits[1]!)]!) / 3);
    });
  }
}
