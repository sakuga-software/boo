/** How the graphics chip draws and moves a shape. */
export const MODE = {
  solid: 0,
  /** A picture that looks at the camera, with its foot or its top at one place. */
  card: 1,
  /** A picture on a wall. */
  decal: 2,
  halo: 3,
  water: 4,
  /** Water that falls. */
  fall: 5,
  cloth: 6,
  smoke: 7,
  /** A picture that goes up and down in the air. */
  float: 8,
  leaf: 9,
  /** A flat part that turns around its point, such as the sails of a mill. `sway`: how fast. */
  spin: 10,
} as const;
