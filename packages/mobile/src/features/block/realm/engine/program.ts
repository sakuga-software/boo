// A program of the graphics chip, and its values.

export interface Program {
  use(): void;
  number(name: string, value: number): void;
  whole(name: string, value: number): void;
  vector(name: string, ...values: readonly number[]): void;
  texture(name: string, unit: number, texture: WebGLTexture | null, kind?: number): void;
  dispose(): void;
}

export function programOf(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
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
    // The chip keeps a shader for as long as its program needs it.
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'program');
  const places = new Map<string, { place: WebGLUniformLocation | null; values: readonly number[] }>();
  // The compiler removes a name that the program does not use. `expo-gl` takes this missing place for the first one, so
  // nothing must write to it. A program keeps its values, so an equal value needs no call.
  const write = (name: string, values: readonly number[], set: (place: WebGLUniformLocation) => void) => {
    let known = places.get(name);
    if (!known) places.set(name, (known = { place: gl.getUniformLocation(program, name), values: [] }));
    if (known.place === null) return;
    const before = known.values;
    if (before.length === values.length && values.every((value, index) => value === before[index])) return;
    known.values = values;
    set(known.place);
  };
  return {
    use: () => gl.useProgram(program),
    number: (name, value) => write(name, [value], (place) => gl.uniform1f(place, value)),
    whole: (name, value) => write(name, [value], (place) => gl.uniform1i(place, value)),
    vector(name, ...values) {
      const [x = 0, y = 0, z = 0, w = 0] = values;
      write(name, values, (place) => {
        if (values.length === 2) gl.uniform2f(place, x, y);
        else if (values.length === 3) gl.uniform3f(place, x, y, z);
        else gl.uniform4f(place, x, y, z, w);
      });
    },
    texture(name, unit, texture, kind = gl.TEXTURE_2D) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(kind, texture);
      write(name, [unit], (place) => gl.uniform1i(place, unit));
    },
    dispose: () => gl.deleteProgram(program),
  };
}
