import type { Plan } from './city';
import type { Cell } from './shape';
import type { Body } from './world';

/** A wall: its cell and its side. */
export interface Face {
  cell: Cell;
  axis: 0 | 2;
  end: 1 | -1;
}

/** The mark of a piece goes on its highest cell in front that sticks out. */
export function markFace(body: Body, plan: Plan): Face | undefined {
  const { axis, end } = body.side;
  const inner = body.exits.map((cell): Cell => [
    cell[0] - (axis === 0 ? end : 0),
    cell[1],
    cell[2] - (axis === 2 ? end : 0),
  ]);
  // The first point of view comes first: the block shows it the most.
  const seen = [0, 1, 2, 3]
    .map((face) => inner.filter((cell) => plan.isSeen(...cell, face)))
    .find(({ length }) => length > 0);
  const across = (cell: Cell) => cell[1] * 2 + (axis === 2 ? cell[0] : cell[2]);
  const cell = (seen ?? inner).reduce<Cell | undefined>(
    (best, one) => (!best || across(one) > across(best) ? one : best),
    undefined,
  );
  return cell && axis !== 1 ? { cell, axis, end } : undefined;
}
