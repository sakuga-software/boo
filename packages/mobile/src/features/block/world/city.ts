import { noise } from './shape';

// The plan of the building: where the pieces can go, before there is any piece. It depends only on the
// arrangement and the place, never on the count of the pieces. So a new piece never changes the floors under it.

/** A way to build. The arrangement takes one, so **Arrange** gives another building, not only other pieces. */
interface Manner {
  /** The largest side of a house: small ones make a village, large ones make a castle. */
  house: number;
  /** How much higher than the lowest house the highest one is, for a ground of 6 cells. */
  rise: number;
  /** The floors between two changes of a wall. */
  band: readonly [min: number, max: number];
  /** How often a house goes back from the side of the block, from 0 to 1. */
  back: number;
}

const MANNERS: readonly Manner[] = [
  // A village on a hill: many small houses, each one with its height.
  { house: 2, rise: 5, band: [2, 3], back: 0.34 },
  // A castle: a few large towers, far from each other in height.
  { house: 3, rise: 7, band: [2, 4], back: 0.3 },
  // A cliff: houses that hang over the ones under them.
  { house: 3, rise: 4, band: [1, 3], back: 0.42 },
];

/** A part of the ground, with a height and walls of its own. */
interface House {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  lift: number;
  seed: number;
}

/** One value of a list, always the same for the same seeds. */
export const pick = <T>(list: readonly T[], ...seeds: number[]): T => list[Math.floor(noise(...seeds) * list.length)]!;

/** The first point of view of the camera. The three others are a quarter of a turn apart. */
export const YAW = 0.72;
export const PITCH = 0.5;
/** For each point of view, the step of a ray from a cell to the camera. */
export const RAYS = [0, 1, 2, 3].map((face) => {
  const yaw = YAW + (face * Math.PI) / 2;
  return [Math.sin(yaw) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(yaw) * Math.cos(PITCH)].map((part) => part * 0.2);
}) as [number, number, number][];

export class Plan {
  private readonly floors: boolean[][] = [];
  /** The cells of each floor that show on a side. */
  private readonly sides: boolean[][] = [];
  private readonly seen = new Map<number, boolean>();
  private readonly manner: Manner;
  private readonly houses: readonly House[];
  /** The house of each column. */
  private readonly owners: readonly House[];

  constructor(
    readonly n: number,
    readonly seed: number,
  ) {
    this.manner = pick(MANNERS, seed, 11);
    this.houses = this.parcel();
    this.owners = Array.from({ length: n * n }, (_, column) => {
      const [x, z] = [Math.floor(column / n), column % n];
      return this.houses.find((house) => x >= house.x0 && x < house.x1 && z >= house.z0 && z < house.z1)!;
    });
  }

  /** Is this cell a part of the building? */
  has(x: number, y: number, z: number): boolean {
    const { n } = this;
    if (x < 0 || z < 0 || y < 0 || x >= n || z >= n) return false;
    while (this.floors.length <= y) this.addFloor();
    return this.floors[y]![x * n + z]!;
  }

  /** How much higher than the lowest part this column must be. */
  lift(x: number, z: number): number {
    return this.owners[x * this.n + z]!.lift;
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

  private addFloor(): void {
    const { n } = this;
    const y = this.floors.length;
    const floor = Array.from({ length: n * n }, (_, column) => this.isBuilt(Math.floor(column / n), y, column % n));
    const isFull = (x: number, z: number) => x >= 0 && z >= 0 && x < n && z < n && floor[x * n + z];
    this.floors.push(floor);
    this.sides.push(
      floor.map((_, column) => {
        const [x, z] = [Math.floor(column / n), column % n];
        return !(isFull(x - 1, z) && isFull(x + 1, z) && isFull(x, z - 1) && isFull(x, z + 1));
      }),
    );
  }

  /**
   * A house goes back from the side of the block on some of its floors, and comes forward on the next ones. Each side
   * of a house has its own rhythm, so no line of floors goes around the block. The heart is always full: it holds all.
   */
  private isBuilt(x: number, y: number, z: number): boolean {
    const { n } = this;
    if (n < 3) return true;
    const house = this.owners[x * n + z]!;
    const isOut = (edge: number, far: number) => far < this.depth(house, edge, y);
    return !(isOut(0, x) || isOut(1, n - 1 - x) || isOut(2, z) || isOut(3, n - 1 - z));
  }

  /** How many cells a side of a house goes back on this floor. */
  private depth({ seed, x0, x1, z0, z1 }: House, edge: number, y: number): number {
    const { n } = this;
    const { band, back } = this.manner;
    const touches = [x0 === 0, x1 === n, z0 === 0, z1 === n][edge]!;
    // The foot of the block is wide: it holds all that hangs over it.
    if (!touches || y < 2) return 0;
    // A small block keeps two of its sides: it would have no floor left.
    if (n < 4 && edge % 2 === 0) return 0;
    let [floor, at] = [-Math.floor(noise(seed, edge, 21) * band[1]), 0];
    while (floor <= y) floor += band[0] + Math.floor(noise(seed, edge, at++, 22) * (band[1] - band[0] + 1));
    // Two changes of the same kind make a long wall, which is rare enough.
    if (noise(seed, edge, at, 23) > (n > 4 ? back : back * 0.6)) return 0;
    return n > 5 && noise(seed, edge, at, 24) < 0.16 ? 2 : 1;
  }

  /** Cuts the ground in houses, and gives each one a height that is not the one of its neighbors. */
  private parcel(): House[] {
    const { n, seed } = this;
    const { house: size, rise } = this.manner;
    const ready: Omit<House, 'lift'>[] = [];
    const split = (x0: number, z0: number, x1: number, z1: number, id: number): void => {
      const [wide, deep] = [x1 - x0, z1 - z0];
      const isSmall = Math.max(wide, deep) <= size && (wide * deep <= size * size - 1 || noise(seed, id, 25) < 0.5);
      if (isSmall || (wide < 2 && deep < 2)) {
        ready.push({ x0, z0, x1, z1, seed: seed * 101 + id });
        return;
      }
      const isAcross = wide === deep ? noise(seed, id, 26) < 0.5 : wide > deep;
      const long = isAcross ? wide : deep;
      const cut = Math.max(1, Math.min(long - 1, Math.round(long * (0.32 + noise(seed, id, 27) * 0.36))));
      if (isAcross) {
        split(x0, z0, x0 + cut, z1, id * 2);
        split(x0 + cut, z0, x1, z1, id * 2 + 1);
      } else {
        split(x0, z0, x1, z0 + cut, id * 2);
        split(x0, z0 + cut, x1, z1, id * 2 + 1);
      }
    };
    split(0, 0, n, n, 1);
    const high = (rise * n) / 6;
    const houses: House[] = [];
    for (const house of ready) {
      const isNear = (other: House) =>
        other.x0 <= house.x1 && other.x1 >= house.x0 && other.z0 <= house.z1 && other.z1 >= house.z0;
      const near = houses.filter(isNear);
      // Of some heights, the one that is the farthest from the neighbors.
      const lifts = Array.from({ length: 5 }, (_, index) => Math.round(noise(house.seed, index, 28) ** 1.5 * high));
      const gapOf = (lift: number) => Math.min(3, ...near.map((other) => Math.abs(other.lift - lift)));
      houses.push({ ...house, lift: lifts.reduce((best, lift) => (gapOf(lift) > gapOf(best) ? lift : best)) });
    }
    return houses;
  }
}
