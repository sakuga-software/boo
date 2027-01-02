import type { Color } from '../../skins';
import { Pool, type Part } from './pool';
import { programOf, type Program } from './program';
import {
  BACKDROP_FRAGMENT,
  BLUR_FRAGMENT,
  CARD_FRAGMENT,
  CARD_VERTEX,
  DOT_FRAGMENT,
  DOT_VERTEX,
  FINAL_FRAGMENT,
  PAPER_FRAGMENT,
  SCREEN_VERTEX,
  SHADOW_FRAGMENT,
  SHADOW_SIZE,
  SHADOW_STILL_FRAGMENT,
  SKY_FRAGMENT,
  WORLD_FRAGMENT,
  WORLD_VERTEX,
} from './shaders';
import { PASSES, type Mesh, type Pass } from './vertex';

// Draws a painted world with the graphics chip. It has no import of React or Expo: the browser runs it too.
//
// Most of a world does not move. So the walls and the roofs go in one picture, and while nothing changes, each frame
// starts from this picture and draws only what moves. The sky is a smaller picture, which changes less often.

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
  /** The place of the sun or of the moon, from 0 to 1, from the top left. The title of the app is over 0.27. */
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
export const AIR = { petals: 0, fireflies: 1, leaves: 2, snow: 3, rain: 4 } as const;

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

export interface Frame {
  camera: { yaw: number; pitch: number; size: number; y: number; middle: Vector };
  /** The size of the view, in points. */
  width: number;
  height: number;
  pixels: { width: number; height: number };
  /** The part of these pixels that the world has before the last pass, from 0 to 1: less is faster, and less sharp. */
  detail: number;
  mood: Mood;
  /** How much the lights of the windows go to orange. 0: each light keeps its color, such as a neon. */
  warmth: number;
  snow: number;
  air: { kind: number; count: number };
  /** In seconds. */
  time: number;
  /** The place of each piece, by the number that `setPiece` got. */
  parts: ReadonlyMap<number, Part>;
  /** What is behind the world. The painter asks for it only when it draws the sky. */
  behind: () => readonly Card[];
  inFront: readonly Card[];
  /** The shapes that change often. The same object is the same shapes. */
  live: Mesh;
  /** The distance from the middle that the shadows must have. */
  reach: number;
  /** The height of the ground: the rock under it goes into the fog. */
  base: number;
  /** The color of the page, and the part of the height where the picture goes into it. */
  page: Color;
  foot: number;
  /** No piece moves, and the camera does not turn: the walls and the shadows of the last frame are still good. */
  isStill: boolean;
}

/** A picture, as the browser or `expo-gl` gives it. Its colors are already multiplied by its alpha. */
export type Picture = TexImageSource | { localUri: string; width: number; height: number };

/** The depth that the camera sees, in cells. */
const DEPTH = 140;
/** The picture of the sky has this part of the width of the world. Under it, the clouds lose their lines. */
const SKY_PART = 0.75;
/** While nothing else moves, the clouds move in one frame of this count. */
const SKY_FRAMES = 2;
const INK: Color = [0.09, 0.07, 0.11];
const SOFT = { none: 0, both: 1, left: 2, right: 3 } as const;
const CARD_CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 0],
  [1, 1],
  [0, 1],
] as const;
const isSolid = ({ alpha }: Part) => alpha >= 0.5;
const PAINT = { tint: 0, own: 1, wash: 2 } as const;

/** The directions of the screen, for a camera or a light. */
function basisOf(yaw: number, pitch: number): { right: Vector; up: Vector; toward: Vector } {
  const [ca, sa, cb, sb] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  return { right: [ca, 0, -sa], up: [-sb * sa, cb, -sb * ca], toward: [cb * sa, sb, cb * ca] };
}

export type Painter = ReturnType<typeof createPainter>;

export function createPainter(gl: WebGL2RenderingContext) {
  const world = {
    still: programOf(gl, WORLD_VERTEX.still, WORLD_FRAGMENT.still),
    moving: programOf(gl, WORLD_VERTEX.moving, WORLD_FRAGMENT.moving),
  };
  const shadow = {
    still: programOf(gl, WORLD_VERTEX.still, SHADOW_STILL_FRAGMENT),
    moving: programOf(gl, WORLD_VERTEX.moving, SHADOW_FRAGMENT),
  };
  const sky = programOf(gl, SCREEN_VERTEX, SKY_FRAGMENT);
  const card = {
    sky: programOf(gl, CARD_VERTEX, CARD_FRAGMENT.sky),
    world: programOf(gl, CARD_VERTEX, CARD_FRAGMENT.world),
  };
  const backdrop = programOf(gl, SCREEN_VERTEX, BACKDROP_FRAGMENT);
  const dot = programOf(gl, DOT_VERTEX, DOT_FRAGMENT);
  const blur = programOf(gl, SCREEN_VERTEX, BLUR_FRAGMENT);
  const paper = programOf(gl, SCREEN_VERTEX, PAPER_FRAGMENT);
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
  const poolsOf = (usage: number): Record<Pass, Pool> => ({
    still: new Pool(gl, usage),
    moving: new Pool(gl, usage),
    decal: new Pool(gl, usage),
    glow: new Pool(gl, usage),
  });
  const pieces = poolsOf(gl.STATIC_DRAW);
  const live = poolsOf(gl.DYNAMIC_DRAW);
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
  /** The last walls and shadows are still good. */
  let isFresh = false;
  let lastMood: Mood | undefined;
  let lastView = '';
  let lastLive: Mesh | undefined;
  let skyAge = 0;

  let screen: ReturnType<typeof screenOf> | undefined;
  const screenOf = (width: number, height: number) => {
    const plain = (wide: number, high: number) => {
      const texture = textureOf(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, wide, high, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return texture;
    };
    const layer = () => {
      const [color, emit, depth] = [plain(width, height), plain(width, height), depthOf(width, height, gl.NEAREST)];
      return { color, emit, depth, target: targetOf([color, emit], depth) };
    };
    /** `walls` keeps what does not move, and `all` has the whole frame. */
    const [walls, all] = [layer(), layer()];
    const back = { width: Math.round(width * SKY_PART), height: Math.round(height * SKY_PART) };
    const backColor = plain(back.width, back.height);
    // The light spreads in two sizes: near the lamp, then far from it. Each size has a pass for each direction.
    const blurs = [4, 4, 12, 12].map((part) => {
      const size = { width: Math.max(1, Math.round(width / part)), height: Math.max(1, Math.round(height / part)) };
      const texture = plain(size.width, size.height);
      return { ...size, texture, target: targetOf([texture]) };
    });
    const grain = plain(width, height);
    const grainTarget = targetOf([grain]);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    paper.use();
    paper.vector('uSize', width, height);
    gl.bindVertexArray(noArray);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.deleteFramebuffer(grainTarget);
    return {
      width,
      height,
      walls,
      all,
      grain,
      back: { ...back, color: backColor, target: targetOf([backColor]) },
      blurs,
    };
  };
  const freeScreen = () => {
    if (!screen) return;
    const { walls, all, back, blurs, grain } = screen;
    for (const { color, emit, depth, target } of [walls, all]) {
      for (const texture of [color, emit, depth]) gl.deleteTexture(texture);
      gl.deleteFramebuffer(target);
    }
    for (const { texture, target } of blurs) {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(target);
    }
    gl.deleteTexture(grain);
    gl.deleteTexture(back.color);
    gl.deleteFramebuffer(back.target);
    screen = undefined;
  };
  const fit = (width: number, height: number) => {
    if (screen?.width === width && screen.height === height) return screen;
    freeScreen();
    isFresh = false;
    lastMood = undefined;
    return (screen = screenOf(width, height));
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

  const putCards = (program: Program, cards: readonly Card[], { width, height, mood }: Frame) => {
    if (cards.length === 0) return;
    const data = new Float32Array(cards.length * 6 * 12);
    let at = 0;
    for (const { box, isFlipped, tint, alpha, paint, soft, from, ...place } of cards) {
      const [u, v, wide, high] = box as [number, number, number, number];
      for (const [a, b] of CARD_CORNERS) {
        data[at++] = ((place.x + a * place.width) / width) * 2 - 1;
        data[at++] = 1 - ((place.y + b * place.height) / height) * 2;
        data[at++] = u + (isFlipped ? 1 - a : a) * wide;
        data[at++] = v + b * high;
        data[at++] = tint[0];
        data[at++] = tint[1];
        data[at++] = tint[2];
        data[at++] = alpha;
        data[at++] = a;
        data[at++] = PAINT[paint];
        data[at++] = SOFT[soft ?? 'none'];
        data[at++] = from === 'atlas' ? 1 : 0;
      }
    }
    program.use();
    program.texture('uSkyAtlas', 0, skyAtlas);
    program.texture('uAtlas', 1, atlas);
    program.vector('uShadeC', ...mood.shade);
    gl.bindBuffer(gl.ARRAY_BUFFER, cardBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(cardArray);
    gl.drawArrays(gl.TRIANGLES, 0, cards.length * 6);
  };

  /** The sky and what is behind the world, in their small picture. */
  const drawSky = (frame: Frame, { back }: NonNullable<typeof screen>) => {
    const { mood, camera, width, height, time } = frame;
    gl.bindFramebuffer(gl.FRAMEBUFFER, back.target);
    gl.viewport(0, 0, back.width, back.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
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
    // What is in front of the moon hides its light too: the light is in the alpha.
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    putCards(card.sky, frame.behind(), frame);
    gl.disable(gl.BLEND);
  };

  /** Copies the walls that the last frames kept: their color, their light, and their depth. */
  const copyWalls = ({ walls, all, width, height }: NonNullable<typeof screen>) => {
    const copy = (mask: number) => gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, mask, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, walls.target);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, all.target);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    copy(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]);
    copy(gl.COLOR_BUFFER_BIT);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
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
    /** The shape of a piece. It stays in the graphics chip until the next call with the same number. */
    setPiece(id: number, mesh: Mesh | undefined) {
      for (const pass of PASSES)
        if (mesh) pieces[pass].set(id, mesh[pass]);
        else pieces[pass].delete(id);
      isFresh = false;
    },
    draw(frame: Frame) {
      const { camera, mood, pixels, time, width, height, reach, parts } = frame;
      const inner = {
        width: Math.round(pixels.width * frame.detail),
        height: Math.round(pixels.height * frame.detail),
      };
      const now = fit(inner.width, inner.height);
      const { all, blurs } = now;
      if (frame.live !== lastLive) for (const pass of PASSES) live[pass].set(0, frame.live[pass]);
      lastLive = frame.live;
      const { yaw, pitch, size, y, middle } = camera;
      const viewKey = [yaw, pitch, size, y, ...middle, width, height, reach, frame.snow].join();
      if (mood !== lastMood || viewKey !== lastView) isFresh = false;
      lastView = viewKey;
      const canKeep = frame.isStill && isFresh;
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

      const lightWorld = (program: Program) => {
        aimAtWorld(program, view, viewScale);
        program.texture('uMats', 1, walls, gl.TEXTURE_2D_ARRAY);
        program.texture('uShadow', 2, shadowMap);
        program.vector('uSun', ...mood.sun);
        program.vector('uSky', ...mood.sky);
        program.vector('uGround', ...mood.ground);
        program.vector('uFog', ...mood.fog);
        program.vector('uLow', ...mood.low);
        program.vector('uTop', ...mood.top);
        program.number('uNight', mood.night);
        program.number('uSnow', frame.snow);
        program.number('uWarm', frame.warmth);
        program.number('uBase', frame.base);
      };
      const isFull = ({ alpha }: Part) => alpha > 0.99;
      const isFaint = ({ alpha }: Part) => alpha <= 0.99;

      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      if (!canKeep) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowTarget);
        gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1.5, 2);
        gl.enable(gl.CULL_FACE);
        aimAtWorld(shadow.still, light, lightScale);
        pieces.still.draw(shadow.still, parts, isSolid);
        gl.disable(gl.CULL_FACE);
        aimAtWorld(shadow.moving, light, lightScale);
        pieces.moving.draw(shadow.moving, parts, isSolid);
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }

      skyAge++;
      if (!frame.isStill || mood !== lastMood || skyAge >= SKY_FRAMES) {
        drawSky(frame, now);
        skyAge = 0;
      }
      lastMood = mood;

      gl.enable(gl.DEPTH_TEST);
      if (!canKeep) {
        // A frame that moves draws its walls at their place: a copy would cost more than it saves.
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame.isStill ? now.walls.target : all.target);
        gl.viewport(0, 0, inner.width, inner.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.CULL_FACE);
        lightWorld(world.still);
        pieces.still.draw(world.still, parts, isFull);
        gl.disable(gl.CULL_FACE);
        isFresh = frame.isStill;
      }
      if (frame.isStill) copyWalls(now);
      gl.bindFramebuffer(gl.FRAMEBUFFER, all.target);
      gl.viewport(0, 0, inner.width, inner.height);

      lightWorld(world.moving);
      world.moving.number('uCut', 0.5);
      pieces.moving.draw(world.moving, parts, isFull);
      live.moving.draw(world.moving);
      // The sky comes after what is full: the chip paints it only where nothing hides it.
      gl.depthMask(false);
      backdrop.use();
      backdrop.texture('uBack', 3, now.back.color);
      gl.bindVertexArray(noArray);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.enable(gl.BLEND);
      // The alpha of the second result is the part of the ink: what comes in front takes it away.
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      world.moving.use();
      world.moving.number('uCut', 0.02);
      pieces.decal.draw(world.moving, parts, isFull);
      live.decal.draw(world.moving);
      gl.depthMask(true);
      pieces.still.draw(world.moving, parts, isFaint);
      pieces.moving.draw(world.moving, parts, isFaint);
      gl.depthMask(false);
      pieces.decal.draw(world.moving, parts, isFaint);
      pieces.glow.draw(world.moving, parts);
      live.glow.draw(world.moving);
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
      putCards(card.world, frame.inFront, frame);
      gl.disable(gl.BLEND);

      gl.bindVertexArray(noArray);
      blur.use();
      let source = all.emit;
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
      final.texture('uColor', 0, all.color);
      final.texture('uEmit', 1, all.emit);
      final.texture('uDepth', 2, all.depth);
      final.texture('uBloom', 3, blurs[1]!.texture);
      final.texture('uBloom2', 4, blurs[3]!.texture);
      final.texture('uPaper', 5, now.grain);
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
    /** Gives all the memory back to the graphics chip. Do not use the painter after this. */
    dispose() {
      freeScreen();
      for (const texture of [atlas, skyAtlas, walls, shadowMap]) gl.deleteTexture(texture);
      gl.deleteFramebuffer(shadowTarget);
      for (const pools of [pieces, live]) for (const pass of PASSES) pools[pass].dispose();
      gl.deleteBuffer(cardBuffer);
      for (const array of [cardArray, noArray]) gl.deleteVertexArray(array);
      const pairs = [world, shadow, card].flatMap((pair) => Object.values<Program>(pair));
      for (const program of [...pairs, sky, backdrop, dot, blur, paper, final]) program.dispose();
    },
  };
}
