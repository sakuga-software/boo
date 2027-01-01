import type { Plan } from '../../world/city';
import { keyOf, type Cell } from '../../world/shape';
import { OUT, type Body, type World } from '../../world/world';
import type { Realm, Surroundings } from './realm';
import type { Mesh } from './vertex';
import { hides, sightOf, type Box, type Sight } from './walls';
import type { Season } from './weather';

// The shapes of the pieces. A piece takes some milliseconds on a phone, and a block has up to a hundred of them. So a
// piece grows again only when something that it asked about changes, and a frame makes only some of them.

/** The number of the island. The pieces have the numbers after it. */
export const GROUND_ID = 0;

interface Entry {
  id: number;
  /** What the shape was made from. Undefined: there is no shape yet. */
  from?: Pick<Body, 'kind' | 'glyph' | 'pace' | 'cells' | 'exits'> & { axis: number; end: number };
  cells: Map<number, boolean>;
  boxes: { box: Box; height: number; answer: boolean }[];
}

export interface ShapeSink {
  setPiece(id: number, mesh: Mesh | undefined): void;
}

const isSameCells = (a: readonly Cell[], b: readonly Cell[]) =>
  a === b ||
  (a.length === b.length &&
    a.every(([x, y, z], index) => x === b[index]![0] && y === b[index]![1] && z === b[index]![2]));

export function createShapes(realm: Realm, sink: ShapeSink) {
  const entries = new Map<Body, Entry>();
  const owners = new Map<string, Body>();
  let nextId = GROUND_ID + 1;
  let used = new Set<number>();
  let sights: Sight[] = [];
  let plan: Plan | undefined;
  let season: Season | undefined;
  let waiting: Body[] = [];

  const isMade = (body: Body, { from }: Entry): boolean =>
    from !== undefined &&
    from.kind === body.kind &&
    from.glyph === body.glyph &&
    from.pace === body.pace &&
    from.axis === body.side.axis &&
    from.end === body.side.end &&
    isSameCells(from.cells, body.cells) &&
    isSameCells(from.exits, body.exits);

  const isAnswered = ({ cells, boxes }: Entry): boolean => {
    for (const [key, answer] of cells) if (used.has(key) !== answer) return false;
    return boxes.every(({ box, height, answer }) => hides(sights, box, height) === answer);
  };

  const make = (body: Body) => {
    const entry = entries.get(body)!;
    const { kind, glyph, pace, cells, exits, side } = body;
    Object.assign(entry, {
      from: { kind, glyph, pace, cells, exits, axis: side.axis, end: side.end },
      cells: new Map(),
      boxes: [],
    });
    const around: Surroundings = {
      used(x, y, z) {
        const key = keyOf(x, y, z);
        const answer = used.has(key);
        entry.cells.set(key, answer);
        return answer;
      },
      hides(box, height) {
        const answer = hides(sights, box, height);
        entry.boxes.push({ box, height, answer });
        return answer;
      },
      isFirst(name) {
        const owner = owners.get(name);
        if (!owner || !entries.has(owner) || owner.leaves) owners.set(name, body);
        return owners.get(name) === body;
      },
    };
    sink.setPiece(entry.id, realm.pieceMesh(body, around, plan!, season!));
  };

  return {
    idOf: (body: Body): number | undefined => entries.get(body)?.id,
    /** Finds the pieces that must grow again. It returns true if the block changed since the last call. */
    watch(world: World, now: Season): boolean {
      const { bodies } = world;
      const isNewPlace = plan !== world.plan || season !== now;
      let isChanged = isNewPlace;
      if (isNewPlace) {
        ({ plan } = world);
        season = now;
        sink.setPiece(GROUND_ID, realm.groundMesh(plan, season));
      }
      for (const body of bodies) {
        const entry = entries.get(body);
        if (!entry) entries.set(body, { id: nextId++, cells: new Map(), boxes: [] });
        if (!body.leaves && (!entry || isNewPlace || !isMade(body, entry))) isChanged = true;
      }
      if (entries.size > bodies.length || isChanged) {
        const here = new Set(bodies);
        for (const [body, { id }] of entries) {
          if (here.has(body)) continue;
          entries.delete(body);
          sink.setPiece(id, undefined);
          isChanged = true;
        }
      }
      if (!isChanged) return false;
      const staying = bodies.filter((body) => !body.leaves);
      used = new Set(staying.flatMap((body) => body.cells.map((cell) => keyOf(...cell))));
      sights = staying.flatMap((body) => sightOf(body, world.plan, OUT[body.kind]) ?? []);
      // A piece that leaves keeps its shape until it is gone.
      waiting = staying.filter((body) => {
        const entry = entries.get(body)!;
        return isNewPlace || !isMade(body, entry) || !isAnswered(entry);
      });
      return true;
    },
    /** Makes shapes for some milliseconds, one at least. It returns true while some are missing. */
    work(budget: number): boolean {
      const start = performance.now();
      while (waiting.length > 0) {
        // The pieces that the person sees now come first.
        const next = Math.max(
          0,
          waiting.findIndex((body) => body.wait <= 0),
        );
        make(waiting.splice(next, 1)[0]!);
        if (performance.now() - start > budget) break;
      }
      return waiting.length > 0;
    },
  };
}
