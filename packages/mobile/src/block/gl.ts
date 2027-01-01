// The drawing of the block by the graphics chip. The phone gives it the shape of each piece one time, then only the
// point of view and the place of the pieces change from one frame to the next. It has no import of React or Expo: the
// browser runs it too.

/** A vertex: place (3), texture (2), place on the face (2), closed edges, push, color (3), glow. */
export const STRIDE = 13;

/** The vertices of a piece. The opaque ones come first, then the ones with a clear part. */
export interface PieceMesh {
  solid: number[];
  clear: number[];
  glow: number[];
}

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
layout(location=1) in vec2 aTexture;
layout(location=2) in vec2 aFace;
layout(location=3) in vec2 aEdge;
layout(location=4) in vec4 aColor;
uniform vec3 uRight, uUp, uToward, uMiddle, uPush, uPiece;
uniform vec4 uScreen;
uniform float uScale, uDrop;
out vec2 vTexture;
out vec2 vFace;
flat out float vEdge;
out vec4 vColor;
void main() {
  vec3 place = uPiece + (aPlace + uPush * aEdge.y - uPiece) * uScale;
  place.y += uDrop;
  // An object looks at the camera: its points go to the right of the screen and up.
  if (aEdge.x < 0.0) place += uRight * aFace.x + vec3(0.0, aFace.y, 0.0) + uToward * 0.3;
  vec3 at = place - uMiddle;
  gl_Position = vec4(dot(at, uRight) * uScreen.x, dot(at, uUp) * uScreen.y + uScreen.z, -dot(at, uToward) * uScreen.w, 1.0);
  vTexture = aTexture;
  vFace = aFace;
  vEdge = aEdge.x;
  vColor = aColor;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vTexture;
in vec2 vFace;
flat in float vEdge;
in vec4 vColor;
uniform sampler2D uAtlas;
uniform vec3 uLine;
uniform float uAlpha, uLight, uPixel, uCut;
out vec4 color;
void main() {
  if (vEdge < -1.5) {
    // A halo: it adds light, and hides nothing.
    float far = clamp(1.0 - length(vTexture), 0.0, 1.0);
    color = vec4(vColor.rgb * far * far * uAlpha, 0.0);
    return;
  }
  vec4 ink = texture(uAtlas, vTexture);
  if (ink.a < uCut) discard;
  vec3 base = vColor.rgb * ink.rgb;
  base = mix(base, base + (1.0 - base) * vColor.a * 0.6, step(0.001, vColor.a));
  int edges = vEdge < 0.0 ? 0 : int(vEdge + 0.5);
  if (edges > 0) {
    // The distance to the closed edges of the face: a line goes around each piece, with round corners.
    vec2 low = vec2((edges & 1) != 0 ? vFace.x : 9.0, (edges & 4) != 0 ? vFace.y : 9.0);
    vec2 high = vec2((edges & 2) != 0 ? 1.0 - vFace.x : 9.0, (edges & 8) != 0 ? 1.0 - vFace.y : 9.0);
    vec2 near = min(low, high);
    const float R = 0.1;
    float d = near.x < R && near.y < R ? R - length(R - near) : min(near.x, near.y);
    base = mix(uLine, base, smoothstep(0.04 - uPixel, 0.04 + uPixel, d));
  }
  base += (1.0 - base) * uLight;
  float alpha = ink.a * uAlpha;
  color = vec4(base * alpha, alpha);
}`;

export interface Renderer {
  /** The picture with all the details of a skin. Without it, each color is plain. */
  setAtlas(source: TexImageSource | { localUri: string; width: number; height: number } | undefined): void;
  /** The shapes of the pieces. They stay in the graphics chip until the next call. */
  setMeshes(meshes: readonly PieceMesh[]): void;
  draw(view: View, states: readonly PieceState[], pixels: { width: number; height: number }): void;
  dispose(): void;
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
  'uAtlas',
  'uLine',
  'uAlpha',
  'uLight',
  'uPixel',
  'uCut',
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
  const plain = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, plain);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  let atlas: WebGLTexture | null = null;
  let ranges: { from: number; solid: number; clear: number; glow: number }[] = [];

  return {
    setAtlas(source) {
      if (atlas) gl.deleteTexture(atlas);
      atlas = null;
      if (!source) return;
      atlas = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, 3);
    },
    setMeshes(meshes) {
      const count = meshes.reduce((sum, { solid, clear, glow }) => sum + solid.length + clear.length + glow.length, 0);
      const data = new Float32Array(count);
      ranges = [];
      let from = 0;
      for (const { solid, clear, glow } of meshes) {
        data.set(solid, from);
        data.set(clear, from + solid.length);
        data.set(glow, from + solid.length + clear.length);
        ranges.push({
          from: from / STRIDE,
          solid: solid.length / STRIDE,
          clear: clear.length / STRIDE,
          glow: glow.length / STRIDE,
        });
        from += solid.length + clear.length + glow.length;
      }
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
      [3, 2, 2, 2, 4].reduce((offset, count, index) => {
        gl.enableVertexAttribArray(index);
        gl.vertexAttribPointer(index, count, gl.FLOAT, false, STRIDE * 4, offset * 4);
        return offset + count;
      }, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlas ?? plain);
      gl.uniform1i(at.uAtlas, 0);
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

      const put = (index: number, part: 'solid' | 'clear' | 'glow') => {
        const { from, solid, clear, glow } = ranges[index]!;
        const [start, count] = {
          solid: [from, solid],
          clear: [from + solid, clear],
          glow: [from + solid + clear, glow],
        }[part];
        if (count === 0) return;
        const state = states[index]!;
        gl.uniform3f(at.uPush, ...state.push);
        gl.uniform3f(at.uPiece, ...state.middle);
        gl.uniform1f(at.uScale, state.scale);
        gl.uniform1f(at.uDrop, state.drop);
        gl.uniform1f(at.uAlpha, state.alpha);
        gl.uniform1f(at.uLight, state.light);
        gl.drawArrays(gl.TRIANGLES, start!, count!);
      };
      const indexes = ranges.map((_, index) => index).filter((index) => states[index]!.alpha > 0);
      const full = indexes.filter((index) => states[index]!.alpha > 0.99);
      const faint = indexes.filter((index) => states[index]!.alpha <= 0.99);
      gl.uniform1f(at.uCut, 0.5);
      for (const index of full) put(index, 'solid');
      // The details with soft edges go on what is drawn. Their own clear parts hide nothing.
      gl.uniform1f(at.uCut, 0.25);
      for (const index of full) put(index, 'clear');
      gl.depthMask(false);
      for (const index of full) put(index, 'glow');
      gl.depthMask(true);
      gl.uniform1f(at.uCut, 0.05);
      for (const index of faint) put(index, 'solid');
      for (const index of faint) put(index, 'clear');
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteTexture(atlas);
      gl.deleteTexture(plain);
      gl.deleteProgram(program);
    },
  };
}
