import type { Color } from '../../skins';
import {
  BLUR_FRAGMENT,
  CARD_FRAGMENT,
  CARD_VERTEX,
  DOT_FRAGMENT,
  DOT_VERTEX,
  FINAL_FRAGMENT,
  SCREEN_VERTEX,
  SHADOW_FRAGMENT,
  SHADOW_SIZE,
  SKY_FRAGMENT,
  WORLD_FRAGMENT,
  WORLD_VERTEX,
} from './shaders';

// Draws a painted world with the graphics chip. It has no import of React or Expo: the browser runs it too.

/** The numbers of a vertex: place (3), texture and layer (3), normal (3), color and glow (4), motion (4), face (2). */
const PARTS = [3, 3, 3, 4, 4, 2] as const;
export const STRIDE = 19;
/** The place of a number in a vertex. */
export const AT = { place: 0, texture: 3, layer: 5, color: 9, mode: 13, push: 16 } as const;

const PASSES = ['solid', 'decal', 'glow'] as const;
type Pass = (typeof PASSES)[number];
/** The vertices of a shape: what is full, what is on a wall with a clear part, and the lights. */
export type Mesh = Record<Pass, number[]>;

export type Vector = readonly [x: number, y: number, z: number];

/** The sky and the light of an hour. */
export interface Mood {
  top: Color;
  mid: Color;
  low: Color;
  cloud: Color;
  shade: Color;
  hill: Color;
  sun: Color;
  sky: Color;
  ground: Color;
  disc: Color;
  fog: Color;
  /** The place of the sun or of the moon, from 0 to 1, from the top left. */
  at: readonly [x: number, y: number];
  /** The radius of the sun or of the moon, for a screen of a height of 1. */
  size: number;
  /** From 0 to 1: how much the windows and the lamps give light. */
  night: number;
  stars: number;
  /** Where the light comes from: its turn from the camera, and its height. */
  lean: readonly [yaw: number, pitch: number];
}

/** What falls or flies in the air. */
export const AIR = { petals: 0, fireflies: 1, leaves: 2, snow: 3 } as const;

/** A picture of the sky, in points on the screen. */
export interface Card {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Its place in its picture: left, top, width, height. */
  box: readonly number[];
  from: 'sky' | 'atlas';
  isFlipped?: boolean;
  tint: Color;
  alpha: number;
  /** `tint`: from the shade of the clouds to this color. `wash`: the same, softer. `own`: the colors of the picture. */
  paint: 'tint' | 'wash' | 'own';
  /** The sides that go away softly. */
  soft?: 'both' | 'left' | 'right';
}

/** The place of a piece on a frame. */
export interface Part {
  drop: number;
  push: Vector;
  scale: number;
  middle: Vector;
  alpha: number;
  light: number;
}

export interface Frame {
  camera: { yaw: number; pitch: number; size: number; y: number; middle: Vector };
  /** The size of the view, in points. */
  width: number;
  height: number;
  pixels: { width: number; height: number };
  /** The part of these pixels that the world has before the last pass, from 0 to 1: less is faster, and less sharp. */
  detail: number;
  mood: Mood;
  snow: number;
  air: { kind: number; count: number };
  /** In seconds. */
  time: number;
  parts: readonly Part[];
  behind: readonly Card[];
  inFront: readonly Card[];
  /** The shapes that change at each frame. */
  live: Mesh;
  /** The distance from the middle that the shadows must have. */
  reach: number;
  /** The height of the ground: the rock under it goes into the fog. */
  base: number;
  /** The color of the page, and the part of the height where the picture goes into it. */
  page: Color;
  foot: number;
  /** Nothing moves except the air: the shadows of the last frame are still good. */
  isStill: boolean;
}

/** A picture, as the browser or `expo-gl` gives it. Its colors are already multiplied by its alpha. */
export type Picture = TexImageSource | { localUri: string; width: number; height: number };

/** The depth that the camera sees, in cells. */
const DEPTH = 140;
const REST: Part = { drop: 0, push: [0, 0, 0], scale: 1, middle: [0, 0, 0], alpha: 1, light: 0 };
const INK: Color = [0.09, 0.07, 0.11];
const SOFT = { none: 0, both: 1, left: 2, right: 3 } as const;
const PAINT = { tint: 0, own: 1, wash: 2 } as const;

interface Program {
  use(): void;
  number(name: string, value: number): void;
  whole(name: string, value: number): void;
  vector(name: string, ...values: readonly number[]): void;
  texture(name: string, unit: number, texture: WebGLTexture | null, kind?: number): void;
}

function programOf(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'program');
  const places = new Map<string, WebGLUniformLocation | null>();
  // The compiler removes a name that the program does not use. `expo-gl` takes this missing place for the first one, so
  // nothing must write to it.
  const write = (name: string, set: (place: WebGLUniformLocation) => void) => {
    let place = places.get(name);
    if (place === undefined) places.set(name, (place = gl.getUniformLocation(program, name)));
    if (place !== null) set(place);
  };
  return {
    use: () => gl.useProgram(program),
    number: (name, value) => write(name, (place) => gl.uniform1f(place, value)),
    whole: (name, value) => write(name, (place) => gl.uniform1i(place, value)),
    vector(name, ...values) {
      const [x = 0, y = 0, z = 0, w = 0] = values;
      write(name, (place) => {
        if (values.length === 2) gl.uniform2f(place, x, y);
        else if (values.length === 3) gl.uniform3f(place, x, y, z);
        else gl.uniform4f(place, x, y, z, w);
      });
    },
    texture(name, unit, texture, kind = gl.TEXTURE_2D) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(kind, texture);
      write(name, (place) => gl.uniform1i(place, unit));
    },
  };
}

interface Range {
  from: number;
  count: number;
}
interface Loaded {
  array: WebGLVertexArrayObject | null;
  buffer: WebGLBuffer | null;
  ranges: Record<Pass, Range[]>;
}

/** The directions of the screen, for a camera or a light. */
function basisOf(yaw: number, pitch: number): { right: Vector; up: Vector; toward: Vector } {
  const [ca, sa, cb, sb] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  return { right: [ca, 0, -sa], up: [-sb * sa, cb, -sb * ca], toward: [cb * sa, sb, cb * ca] };
}

export type Painter = ReturnType<typeof createPainter>;

export function createPainter(gl: WebGL2RenderingContext) {
  const world = programOf(gl, WORLD_VERTEX, WORLD_FRAGMENT);
  const shadow = programOf(gl, WORLD_VERTEX, SHADOW_FRAGMENT);
  const sky = programOf(gl, SCREEN_VERTEX, SKY_FRAGMENT);
  const card = programOf(gl, CARD_VERTEX, CARD_FRAGMENT);
  const dot = programOf(gl, DOT_VERTEX, DOT_FRAGMENT);
  const blur = programOf(gl, SCREEN_VERTEX, BLUR_FRAGMENT);
  const final = programOf(gl, SCREEN_VERTEX, FINAL_FRAGMENT);

  const arrayOf = (buffer: WebGLBuffer | null, parts: readonly number[]) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const stride = parts.reduce((sum, count) => sum + count, 0) * 4;
    let offset = 0;
    parts.forEach((count, index) => {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, count, gl.FLOAT, false, stride, offset);
      offset += count * 4;
    });
    gl.bindVertexArray(null);
    return array;
  };
  const shapesOf = (): Loaded => {
    const buffer = gl.createBuffer();
    return { buffer, array: arrayOf(buffer, PARTS), ranges: { solid: [], decal: [], glow: [] } };
  };
  const pieces = shapesOf();
  const live = shapesOf();
  const cardBuffer = gl.createBuffer();
  const cardArray = arrayOf(cardBuffer, [4, 4, 4]);
  const noArray = gl.createVertexArray();

  const textureOf = (filter: number, smaller = filter) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smaller);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  };
  const depthOf = (width: number, height: number, filter: number) => {
    const texture = textureOf(filter);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, width, height, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    return texture;
  };
  const targetOf = (colors: readonly (WebGLTexture | null)[], depth?: WebGLTexture | null) => {
    const target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    colors.forEach((texture, index) =>
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + index, gl.TEXTURE_2D, texture, 0),
    );
    if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    gl.drawBuffers(colors.length > 0 ? colors.map((_, index) => gl.COLOR_ATTACHMENT0 + index) : [gl.NONE]);
    return target;
  };

  const shadowMap = depthOf(SHADOW_SIZE, SHADOW_SIZE, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  const shadowTarget = targetOf([], shadowMap);
  let hasShadows = false;

  let screen: ReturnType<typeof screenOf> | undefined;
  const screenOf = (width: number, height: number) => {
    const plain = (wide: number, high: number) => {
      const texture = textureOf(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, wide, high, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return texture;
    };
    const color = plain(width, height);
    const emit = plain(width, height);
    const depth = depthOf(width, height, gl.NEAREST);
    const target = targetOf([color, emit], depth);
    // The light spreads in two sizes: near the lamp, then far from it. Each size has a pass for each direction.
    const blurs = [4, 4, 12, 12].map((part) => {
      const size = { width: Math.max(1, Math.round(width / part)), height: Math.max(1, Math.round(height / part)) };
      const texture = plain(size.width, size.height);
      return { ...size, texture, target: targetOf([texture]) };
    });
    return { width, height, color, emit, depth, target, blurs };
  };
  const fit = (width: number, height: number) => {
    if (screen?.width === width && screen.height === height) return screen;
    if (screen) {
      for (const { texture, target } of screen.blurs) {
        gl.deleteTexture(texture);
        gl.deleteFramebuffer(target);
      }
      for (const texture of [screen.color, screen.emit, screen.depth]) gl.deleteTexture(texture);
      gl.deleteFramebuffer(screen.target);
    }
    return (screen = screenOf(width, height));
  };

  const load = (shapes: Loaded, meshes: readonly Mesh[], usage: number) => {
    const size = meshes.reduce((sum, mesh) => sum + PASSES.reduce((part, pass) => part + mesh[pass].length, 0), 0);
    const data = new Float32Array(size);
    let from = 0;
    // All the full parts come first, then the ones with a clear part: pieces that do not move are one draw.
    for (const pass of PASSES)
      shapes.ranges[pass] = meshes.map((mesh) => {
        const list = mesh[pass];
        data.set(list, from);
        const range = { from: from / STRIDE, count: list.length / STRIDE };
        from += list.length;
        return range;
      });
    gl.bindBuffer(gl.ARRAY_BUFFER, shapes.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  };

  const put = (
    program: Program,
    shapes: Loaded,
    pass: Pass,
    parts: readonly Part[],
    isWanted: (part: Part) => boolean = () => true,
  ) => {
    gl.bindVertexArray(shapes.array);
    let run: (Range & { part: Part; key: string }) | undefined;
    const flush = () => {
      if (!run || run.count === 0) return;
      const { part } = run;
      program.vector('uPush', ...part.push);
      program.vector('uPiece', ...part.middle);
      program.number('uScale', part.scale);
      program.number('uDrop', part.drop);
      program.number('uAlpha', part.alpha);
      program.number('uLight', part.light);
      gl.drawArrays(gl.TRIANGLES, run.from, run.count);
    };
    shapes.ranges[pass].forEach((range, index) => {
      const part = parts[index];
      if (!part || part.alpha <= 0 || range.count === 0 || !isWanted(part)) return;
      const { drop, push, scale, middle, alpha, light } = part;
      // The middle counts only for a piece that changes its size.
      const key = [drop, ...push, scale, alpha, light, ...(scale === 1 ? [] : middle)].join();
      if (run && run.key === key && run.from + run.count === range.from) run.count += range.count;
      else {
        flush();
        run = { ...range, part, key };
      }
    });
    flush();
  };

  let atlas: WebGLTexture | null = null;
  let skyAtlas: WebGLTexture | null = null;
  let walls: WebGLTexture | null = null;
  const pictureOf = (picture: Picture) => {
    const texture = textureOf(gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture as TexImageSource);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, 4);
    return texture;
  };
  /** One layer for each square of a picture that has them from the top to the bottom. */
  const layersOf = (picture: Picture, size: number, count: number) => {
    const strip = textureOf(gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture as TexImageSource);
    const source = targetOf([strip]);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.floor(Math.log2(size)) - 1, gl.RGBA8, size, size, count);
    for (let layer = 0; layer < count; layer++)
      gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, 0, layer * size, size, size);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    const smooth = gl.getExtension('EXT_texture_filter_anisotropic');
    if (smooth) gl.texParameterf(gl.TEXTURE_2D_ARRAY, smooth.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.deleteFramebuffer(source);
    gl.deleteTexture(strip);
    return texture;
  };

  const putCards = (cards: readonly Card[], { width, height, mood }: Frame) => {
    if (cards.length === 0) return;
    const data = cards.flatMap(({ box, isFlipped, tint, alpha, paint, soft, from, ...at }) => {
      const [u, v, wide, high] = box as [number, number, number, number];
      return [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
        [1, 1],
        [0, 1],
      ].flatMap(([a, b]) => [
        ((at.x + a! * at.width) / width) * 2 - 1,
        1 - ((at.y + b! * at.height) / height) * 2,
        u + (isFlipped ? 1 - a! : a!) * wide,
        v + b! * high,
        ...tint,
        alpha,
        a!,
        PAINT[paint],
        SOFT[soft ?? 'none'],
        from === 'atlas' ? 1 : 0,
      ]);
    });
    card.use();
    card.texture('uSkyAtlas', 0, skyAtlas);
    card.texture('uAtlas', 1, atlas);
    card.vector('uShadeC', ...mood.shade);
    gl.bindBuffer(gl.ARRAY_BUFFER, cardBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.bindVertexArray(cardArray);
    gl.drawArrays(gl.TRIANGLES, 0, cards.length * 6);
  };

  return {
    /** `walls` has `layers` squares, from the top to the bottom. */
    setPictures(pictures: { atlas: Picture; sky: Picture; walls: Picture; size: number; layers: number }) {
      for (const texture of [atlas, skyAtlas, walls]) gl.deleteTexture(texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      atlas = pictureOf(pictures.atlas);
      skyAtlas = pictureOf(pictures.sky);
      walls = layersOf(pictures.walls, pictures.size, pictures.layers);
    },
    /** The shapes of the pieces. They stay in the graphics chip until the next call. */
    setMeshes(meshes: readonly Mesh[]) {
      load(pieces, meshes, gl.STATIC_DRAW);
      hasShadows = false;
    },
    draw(frame: Frame) {
      const { camera, mood, pixels, time, width, height, reach, parts } = frame;
      const inner = {
        width: Math.round(pixels.width * frame.detail),
        height: Math.round(pixels.height * frame.detail),
      };
      const { target, color, emit, depth, blurs } = fit(inner.width, inner.height);
      load(live, [frame.live], gl.DYNAMIC_DRAW);
      const view = basisOf(camera.yaw, camera.pitch);
      // The light turns with the camera: each side of the block has its turn in the sun.
      const light = basisOf(camera.yaw + mood.lean[0], mood.lean[1]);
      const viewScale = [
        (2 * camera.size) / width,
        (2 * camera.size) / height,
        1 - (2 * camera.y) / height,
        2 / DEPTH,
      ] as const;
      const lightScale = [1 / reach, 1 / reach, 0, 2 / DEPTH] as const;
      const aim = (program: Program, from: typeof view, scale: readonly number[]) => {
        program.use();
        program.vector('uRight', ...from.right);
        program.vector('uUp', ...from.up);
        program.vector('uToward', ...from.toward);
        program.vector('uMiddle', ...camera.middle);
        program.vector('uScreen', ...scale);
        program.number('uTime', time);
      };
      const aimAtWorld = (program: Program, from: typeof view, scale: readonly number[]) => {
        aim(program, from, scale);
        program.vector('uBRight', ...view.right);
        program.vector('uBUp', ...view.up);
        program.vector('uLR', ...light.right);
        program.vector('uLU', ...light.up);
        program.vector('uLT', ...light.toward);
        program.vector('uLScreen', ...lightScale);
        program.texture('uAtlas', 0, atlas);
      };

      gl.disable(gl.CULL_FACE);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      if (!hasShadows || !frame.isStill) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowTarget);
        gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1.5, 2);
        aimAtWorld(shadow, light, lightScale);
        put(shadow, pieces, 'solid', parts);
        gl.disable(gl.POLYGON_OFFSET_FILL);
        hasShadows = true;
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(0, 0, inner.width, inner.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      sky.use();
      gl.bindVertexArray(noArray);
      sky.vector('uTop', ...mood.top);
      sky.vector('uMid', ...mood.mid);
      sky.vector('uLow', ...mood.low);
      sky.vector('uDisc', ...mood.disc);
      sky.vector('uAt', ...mood.at, mood.size);
      sky.number('uStars', mood.stars);
      sky.number('uTime', time);
      sky.number('uRatio', width / height);
      sky.number('uNight', mood.night);
      sky.number('uYaw', camera.yaw);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND);
      // The alpha of the second result is the part of the ink: what comes in front takes it away.
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      putCards(frame.behind, frame);

      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      aimAtWorld(world, view, viewScale);
      world.texture('uMats', 1, walls, gl.TEXTURE_2D_ARRAY);
      world.texture('uShadow', 2, shadowMap);
      world.vector('uSun', ...mood.sun);
      world.vector('uSky', ...mood.sky);
      world.vector('uGround', ...mood.ground);
      world.vector('uFog', ...mood.fog);
      world.vector('uLow', ...mood.low);
      world.vector('uTop', ...mood.top);
      world.number('uNight', mood.night);
      world.number('uSnow', frame.snow);
      world.number('uBase', frame.base);
      const isFull = ({ alpha }: Part) => alpha > 0.99;
      const isFaint = ({ alpha }: Part) => alpha <= 0.99;
      world.number('uCut', 0.5);
      put(world, pieces, 'solid', parts, isFull);
      put(world, live, 'solid', [REST]);
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      world.number('uCut', 0.02);
      put(world, pieces, 'decal', parts, isFull);
      put(world, live, 'decal', [REST]);
      gl.depthMask(true);
      put(world, pieces, 'solid', parts, isFaint);
      gl.depthMask(false);
      put(world, pieces, 'decal', parts, isFaint);
      put(world, pieces, 'glow', parts);
      put(world, live, 'glow', [REST]);
      if (frame.air.count > 0) {
        aim(dot, view, viewScale);
        gl.bindVertexArray(noArray);
        dot.vector('uBox', reach * 1.5, reach * 2, 0);
        dot.whole('uKind', frame.air.kind);
        dot.vector('uSky', ...mood.sky);
        dot.vector('uSun', ...mood.sun);
        dot.number('uNight', mood.night);
        gl.drawArrays(gl.TRIANGLES, 0, frame.air.count * 6);
      }
      gl.disable(gl.DEPTH_TEST);
      putCards(frame.inFront, frame);
      gl.disable(gl.BLEND);

      gl.bindVertexArray(noArray);
      blur.use();
      let source = emit;
      blurs.forEach((step, index) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, step.target);
        gl.viewport(0, 0, step.width, step.height);
        blur.texture('uTex', 0, source);
        blur.vector('uStep', index % 2 ? 0 : 1 / step.width, index % 2 ? 1 / step.height : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        source = step.texture;
      });

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, pixels.width, pixels.height);
      final.use();
      final.texture('uColor', 0, color);
      final.texture('uEmit', 1, emit);
      final.texture('uDepth', 2, depth);
      final.texture('uBloom', 3, blurs[1]!.texture);
      final.texture('uBloom2', 4, blurs[3]!.texture);
      final.vector('uPx', 1 / inner.width, 1 / inner.height);
      final.number('uCell', width / (camera.size * inner.width));
      final.number('uRange', DEPTH);
      final.number('uInk', Math.max(1, (inner.width / width) * 0.5));
      final.vector('uInkC', ...INK);
      final.vector('uPage', ...frame.page);
      final.vector('uFoot', 0, Math.max(0.0001, frame.foot));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // The next user of this context can have other needs.
      gl.bindVertexArray(null);
      gl.depthMask(true);
    },
  };
}
