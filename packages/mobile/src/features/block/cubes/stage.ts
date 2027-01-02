import type { Renderer } from './gl';
import { meshOf } from './mesh';
import { keyOf } from '../world/shape';
import { mergedTone, type Color } from '../skins';
import type { Body, Kind, World } from '../world/world';

// Puts the world in the graphics chip. The shapes change only when the block changes, not when it turns or falls.

export interface Colors extends Record<Kind, Color> {
  line: Color;
}

/** What the shape of the whole block depends on. */
const keyOfWorld = ({ plan, bodies }: World) =>
  [
    `${plan.n} ${plan.seed}`,
    ...bodies.map(
      ({ key, kind, glyph, pace, leaves, cells, side }) =>
        `${key} ${kind} ${glyph} ${pace} ${leaves} ${cells[0]!.join()} ${side.axis}${side.end}`,
    ),
  ].join('|');

const middleOf = ({ cells }: Body) => {
  const sum = (i: 0 | 1 | 2) => cells.reduce((total, cell) => total + cell[i] + 0.5, 0) / cells.length;
  return [sum(0), sum(1), sum(2)] as const;
};

export function createStage(renderer: Renderer) {
  let before = '';
  return {
    draw(
      world: World,
      colors: Colors,
      pixels: { width: number; height: number },
      /** The part at the top of the view that the building leaves free, in points. */
      inset = 0,
    ) {
      const { bodies, plan, camera, screen, dip } = world;
      const key = keyOfWorld(world);
      if (key !== before) {
        before = key;
        const cells = new Set(
          bodies.filter((body) => !body.leaves).flatMap((body) => body.cells.map((cell) => keyOf(...cell))),
        );
        const used = (x: number, y: number, z: number) => cells.has(keyOf(x, y, z));
        renderer.setMeshes(
          bodies.map((body) =>
            meshOf(body, body.kind === 'merged' ? mergedTone(colors.merged, body.seed) : colors[body.kind], {
              used,
              plan,
            }),
          ),
        );
      }
      const states = bodies.map((body) => {
        const { side, out, leaves, shown, drop, from, wait, solid, fresh, lit, flash, wave } = body;
        let alpha = solid;
        if (wait > 0) alpha = 0;
        else if (leaves) alpha *= shown;
        else if (from > 0 && drop > 0) alpha = Math.min(1, Math.max(0, (from - drop) / 1.2));
        return {
          drop,
          push: side.axis === 0 ? ([out * side.end, 0, 0] as const) : ([0, 0, out * side.end] as const),
          scale: leaves ? 0.6 + 0.4 * shown : 1,
          middle: middleOf(body),
          alpha,
          light: (lit < 0 ? lit * 0.5 : fresh * 0.3 + lit * 0.12) + flash * 0.8,
          wave,
        };
      });
      const { yaw, pitch, size, y, middle } = camera;
      const view = { width: screen.width, height: screen.height + inset, yaw, pitch, size, y: y + dip + inset };
      renderer.draw({ ...view, middle, line: colors.line }, states, pixels);
    },
  };
}
