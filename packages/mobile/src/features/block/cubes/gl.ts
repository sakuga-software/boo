// The drawing of the block by the graphics chip. The phone gives it the shape of each piece one time, then only the
// point of view and the place of the pieces change from one frame to the next. It has no import of React or Expo: the
// browser runs it too.

import { WAVE_LIGHT } from '../skins';

/** A vertex: place (3), place on the face (2), closed edges, push, color (3). */
export const STRIDE = 10;

/** The place of a piece on a frame. */
export interface PieceState {
  drop: number;
  /** The direction in which a piece that waits for the person sticks out, in cells. */
  push: readonly [x: number, y: number, z: number];
  scale: number;
  middle: readonly [x: number, y: number, z: number];
  alpha: number;
  /** More light, for a new piece. */
  light: number;
  /** The light of a merge that goes through the piece, from 0 to 1. */
  wave: number;
}

export interface View {
  /** The size of the canvas, in points. */
  width: number;
  height: number;
  yaw: number;
  pitch: number;
  /** The size of a cell, in points. */
  size: number;
  /** The place on the screen of `middle`, from the top. */
  y: number;
  middle: readonly [x: number, y: number, z: number];
  /** The color of the lines between the pieces. */
  line: readonly [r: number, g: number, b: number];
}

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPlace;
layout(location=1) in vec2 aFace;
layout(location=2) in vec2 aEdge;
layout(location=3) in vec3 aColor;
uniform vec3 uRight, uUp, uToward, uMiddle, uPush, uPiece;
uniform vec4 uScreen;
uniform float uScale, uDrop;
out vec2 vFace;
flat out float vEdge;
out vec3 vColor;
void main() {
  vec3 place = uPiece + (aPlace + uPush * aEdge.y - uPiece) * uScale;
  place.y += uDrop;
  vec3 at = place - uMiddle;
  gl_Position = vec4(dot(at, uRight) * uScreen.x, dot(at, uUp) * uScreen.y + uScreen.z, -dot(at, uToward) * uScreen.w, 1.0);
  vFace = aFace;
  vEdge = aEdge.x;
  vColor = aColor;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vFace;
flat in float vEdge;
in vec3 vColor;
uniform vec3 uLine;
uniform float uAlpha, uLight, uWave, uPixel;
out vec4 color;
void main() {
  vec3 base = vColor;
  int edges = int(vEdge + 0.5);
  if (edges > 0) {
    // The distance to the closed edges of the face: a line goes around each piece, with round corners.
    vec2 low = vec2((edges & 1) != 0 ? vFace.x : 9.0, (edges & 4) != 0 ? vFace.y : 9.0);
    vec2 high = vec2((edges & 2) != 0 ? 1.0 - vFace.x : 9.0, (edges & 8) != 0 ? 1.0 - vFace.y : 9.0);
    vec2 near = min(low, high);
    const float R = 0.1;
    float d = near.x < R && near.y < R ? R - length(R - near) : min(near.x, near.y);
    base = mix(uLine, base, smoothstep(0.04 - uPixel, 0.04 + uPixel, d));
  }
  base = uLight < 0.0 ? base * (1.0 + uLight) : base + (1.0 - base) * uLight;
  base = min(base * (1.0 + 0.35 * uWave) + ${WAVE_LIGHT} * 0.3 * uWave, vec3(1.0));
  color = vec4(base * uAlpha, uAlpha);
}`;

export interface Renderer {
  /** The shapes of the pieces. They stay in the graphics chip until the next call. */
  setMeshes(meshes: readonly (readonly number[])[]): void;
  draw(view: View, states: readonly PieceState[], pixels: { width: number; height: number }): void;
}

const NAMES = [
  'uRight',
  'uUp',
  'uToward',
  'uMiddle',
  'uPush',
  'uPiece',
  'uScreen',
  'uScale',
  'uDrop',
  'uLine',
  'uAlpha',
  'uLight',
  'uWave',
  'uPixel',
] as const;

export function createRenderer(gl: WebGL2RenderingContext): Renderer {
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'program');
  const at = Object.fromEntries(NAMES.map((name) => [name, gl.getUniformLocation(program, name)])) as Record<
    (typeof NAMES)[number],
    WebGLUniformLocation | null
  >;
  const buffer = gl.createBuffer();
  let ranges: { from: number; count: number }[] = [];

  return {
    setMeshes(meshes) {
      const data = new Float32Array(meshes.reduce((sum, mesh) => sum + mesh.length, 0));
      let from = 0;
      ranges = meshes.map((mesh) => {
        data.set(mesh, from);
        const range = { from: from / STRIDE, count: mesh.length / STRIDE };
        from += mesh.length;
        return range;
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    },
    draw(view, states, pixels) {
      const { yaw, pitch, size, middle, line } = view;
      // A resize of the view can leave another buffer as the current one.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, pixels.width, pixels.height);
      gl.clearColor(0, 0, 0, 0);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      // oxlint-disable-next-line react-hooks/rules-of-hooks -- this is a function of WebGL, not a hook.
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      [3, 2, 2, 3].reduce((offset, count, index) => {
        gl.enableVertexAttribArray(index);
        gl.vertexAttribPointer(index, count, gl.FLOAT, false, STRIDE * 4, offset * 4);
        return offset + count;
      }, 0);
      const [ca, sa, cb, sb] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
      gl.uniform3f(at.uRight, ca, 0, -sa);
      gl.uniform3f(at.uUp, -sb * sa, cb, -sb * ca);
      gl.uniform3f(at.uToward, cb * sa, sb, cb * ca);
      gl.uniform3f(at.uMiddle, ...middle);
      gl.uniform3f(at.uLine, ...line);
      gl.uniform4f(
        at.uScreen,
        (2 * size) / view.width,
        (2 * size) / view.height,
        1 - (2 * view.y) / view.height,
        1 / 80,
      );
      gl.uniform1f(at.uPixel, Math.min(0.04, (0.7 * view.width) / (size * pixels.width)));
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const put = (index: number) => {
        const { from, count } = ranges[index]!;
        const state = states[index]!;
        gl.uniform3f(at.uPush, ...state.push);
        gl.uniform3f(at.uPiece, ...state.middle);
        gl.uniform1f(at.uScale, state.scale);
        gl.uniform1f(at.uDrop, state.drop);
        gl.uniform1f(at.uAlpha, state.alpha);
        gl.uniform1f(at.uLight, state.light);
        gl.uniform1f(at.uWave, state.wave);
        gl.drawArrays(gl.TRIANGLES, from, count);
      };
      const indexes = ranges.map((_, index) => index).filter((index) => states[index]!.alpha > 0);
      for (const index of indexes) if (states[index]!.alpha > 0.99) put(index);
      // A piece that is not full shows what is behind it, so it comes after.
      for (const index of indexes) if (states[index]!.alpha <= 0.99) put(index);
    },
  };
}
