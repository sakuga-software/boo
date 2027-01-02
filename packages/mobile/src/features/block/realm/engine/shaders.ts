import { MODE } from './mode';
import { WAVE_LIGHT } from '../../skins';
import { SCALE } from './vertex';

// The programs of the graphics chip for a painted world. `painter.ts` runs them in this order: the shadows, the sky, the
// world, what falls in the air, the clouds in front, the blur of the lights, then the ink and the paper.

const COMMON = `#version 300 es
precision highp float;
precision highp int;
${Object.entries(MODE)
  .map(([name, mode]) => `#define ${name.toUpperCase()} ${mode}`)
  .join('\n')}
`;

/** The width of the picture of the shadows, in pixels. */
export const SHADOW_SIZE = 1536;

const NOISE = `
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  return noise(p) * .55 + noise(p * 2.1 + 3.) * .3 + noise(p * 4.3 + 7.) * .15;
}
`;

/** The motion is here, from `uTime`: the shapes stay in the chip, and nothing builds them again. */
const VERTEX = `
// See LAYOUT in vertex.ts.
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aPicture;
layout(location = 2) in vec4 aSide;
layout(location = 3) in vec4 aPaint;
layout(location = 4) in vec4 aMotion;
layout(location = 5) in vec2 aPhase;
layout(location = 6) in vec2 aPlace;
uniform vec3 uRight, uUp, uToward, uMiddle, uPush, uPiece, uBRight, uBUp;
uniform vec3 uLR, uLU, uLT;
uniform vec4 uScreen, uLScreen;
uniform float uScale, uDrop, uTime;
out vec3 vUv;
out vec3 vN;
out vec4 vColor;
out vec2 vFace;
flat out vec3 vFx;
out vec3 vAt;
out vec3 vShade;
out float vLife;
void main() {
  vec3 aUv = vec3(aPicture, floor(aSide.w * 127. + .5));
  vec3 aNormal = aSide.xyz;
  vec4 aColor = aPaint * ${SCALE.color}.;
  vec4 aFx = vec4(aMotion.x * 255., aMotion.z, aPhase.x * ${SCALE.phase}., aMotion.y);
  vec2 aFace = aPlace * ${SCALE.face}.;
#ifdef STILL
  const int mode = SOLID;
#else
  int mode = int(aFx.x + .5);
#endif
  vec3 p = aPos + uPush * aFx.w;
  vec3 n = aNormal;
  vLife = 1.;
  float t = uTime, ph = aFx.z;
  if (mode == CARD || mode == HALO || mode == FLOAT || mode == SMOKE || mode == LEAF) {
    vec2 f = aFace;
    float w = sin(t * 1.1 + ph) * .65 + sin(t * 2.3 + ph * 1.7) * .35;
    vec3 up = mix(uBUp, vec3(0., 1., 0.), n.y);
    if (mode == CARD)
      f.x += w * aFx.y * f.y;
    if (mode == LEAF)
      f += vec2(w, cos(t * .9 + ph) * .6) * aFx.y;
    if (mode == FLOAT) {
      p.y += sin(t * 1.2 + ph) * .16;
      p.x += sin(t * .5 + ph) * .12;
      f.x += sin(t * 1.2 + ph + .8) * .06 * f.y;
    }
    if (mode == SMOKE) {
      float life = fract(t * aFx.y + ph);
      vLife = life;
      p.y += life * 1.5;
      p.x += sin(life * 5. + ph * 9.) * .14 + life * .35;
      f *= .35 + life * 1.25;
    }
    p = uPiece + (p - uPiece) * uScale;
    p += uBRight * f.x * uScale + up * f.y * uScale + uToward * n.x;
    n = normalize(uToward * .6 + vec3(0., .8, 0.));
  } else {
    if (mode == CLOTH) {
      float free = aFace.x;
      p += n * (sin(t * 2.6 + ph + aFace.y * 4.) * .55 + .35 * sin(t * 1.1 + ph) + .3) * aFx.y * free;
      n = normalize(n + vec3(.0, .35, 0.) * cos(t * 2.6 + ph + aFace.y * 4.) * free);
    }
    if (mode == SPIN) {
      float r = t * aFx.y * 4. + ph;
      vec3 side = normalize(cross(vec3(0., 1., 0.), n));
      p += side * (aFace.x * cos(r) - aFace.y * sin(r)) + vec3(0., aFace.x * sin(r) + aFace.y * cos(r), 0.);
    }
    p = uPiece + (p - uPiece) * uScale;
  }
  p.y += uDrop;
  vec3 at = p - uMiddle;
  gl_Position =
      vec4(dot(at, uRight) * uScreen.x, dot(at, uUp) * uScreen.y + uScreen.z, -dot(at, uToward) * uScreen.w, 1.);
  vec3 q = p + aNormal * (mode == SOLID ? .03 : 0.);
  vShade = vec3(dot(q - uMiddle, uLR) * uLScreen.x, dot(q - uMiddle, uLU) * uLScreen.y,
                -dot(q - uMiddle, uLT) * uLScreen.w) *
               .5 +
           .5;
  vUv = aUv;
  vN = n;
  vColor = aColor;
  vFace = aFace;
  vFx = vec3(aFx.xy, aFx.z);
  vAt = p;
}
`;

const STILL = '#define STILL\n';
export const WORLD_VERTEX = { still: COMMON + STILL + VERTEX, moving: COMMON + VERTEX } as const;

/** The chip writes only the depth. */
export const SHADOW_STILL_FRAGMENT = COMMON + `void main() {}`;

export const SHADOW_FRAGMENT =
  COMMON +
  `
in vec3 vUv;
flat in vec3 vFx;
uniform sampler2D uAtlas;
uniform float uAlpha;
void main() {
  int mode = int(vFx.x + .5);
  if (mode == HALO || mode == WATER || mode == FALL || mode == SMOKE || uAlpha < .5)
    discard;
  if (vUv.z < -.5 && texture(uAtlas, vUv.xy).a < .5)
    discard;
}
`;

const WORLD = `
precision highp sampler2DArray;
precision highp sampler2DShadow;
in vec3 vUv;
in vec3 vN;
in vec4 vColor;
in vec2 vFace;
flat in vec3 vFx;
in vec3 vAt;
in vec3 vShade;
in float vLife;
uniform sampler2D uAtlas;
uniform sampler2DArray uMats;
uniform sampler2DShadow uShadow;
uniform vec3 uSun, uSky, uGround, uFog, uLT, uLow, uTop;
uniform float uAlpha, uLight, uWave, uNight, uSnow, uTime, uCut, uBase, uWarm;
layout(location = 0) out vec4 o;
layout(location = 1) out vec4 e;
${NOISE}
float shade() {
  if (any(lessThan(vShade.xy, vec2(.002))) || any(greaterThan(vShade.xy, vec2(.998))))
    return 1.;
  float s = 0.;
  float px = 1. / ${SHADOW_SIZE}.;
  for (int i = 0; i < 5; i++) {
    vec2 d = vec2(i == 1 ? 1. : i == 2 ? -1. : 0., i == 3 ? 1. : i == 4 ? -1. : 0.) * px * 1.1;
    s += texture(uShadow, vec3(vShade.xy + d, vShade.z - .0012));
  }
  return s / 5.;
}
void main() {
#ifdef STILL
  const int mode = SOLID;
#else
  int mode = int(vFx.x + .5);
#endif
  float glow = vColor.a;
  vec3 col;
  float a = 1.;
  float ink = 1.;
  vec3 em = vec3(0.);
#ifndef STILL
  if (mode == HALO) {
    float f = clamp(1. - length(vUv.xy), 0., 1.);
    float fl = .86 + .14 * sin(uTime * 3.1 + vFx.z * 7.) * sin(uTime * 5.3 + vFx.z);
    float k = f * f * glow * fl * uAlpha * (.12 + .88 * uNight);
    o = vec4(vColor.rgb * k, 0.);
    e = vec4(vColor.rgb * k * .25, 0.);
    return;
  }
  if (mode == SMOKE) {
    float f = clamp(1. - length(vUv.xy), 0., 1.);
    float n = fbm(vUv.xy * 1.7 + vFx.z * 13. + vLife);
    float k = smoothstep(.12, .7, f * (.5 + n)) * sin(vLife * 3.1416) * glow * uAlpha;
    vec3 c = mix(vColor.rgb, vColor.rgb * (uSky + uSun * .5), .8);
    o = vec4(c * k, k);
    e = vec4(0., 0., 0., 0.);
    return;
  }
  if (mode == WATER) {
    vec2 p = vAt.xz;
    float r = noise(p * 3. + vec2(uTime * .35, uTime * .2)) + noise(p * 5. - vec2(uTime * .3, -uTime * .25));
    vec3 c = mix(uTop * .55 + vec3(.0, .05, .06), uLow, .25 + .45 * smoothstep(.7, 1.5, r));
    float ring = 0.;
    for (int i = 0; i < 3; i++) {
      float k = float(i);
      float T = uTime * .28 + k * .37;
      vec2 cc = vec2(hash(vec2(floor(T), k)), hash(vec2(k, floor(T) + 3.))) * 3.;
      float d = length(mod(p, 3.) - cc);
      ring += (1. - smoothstep(.0, .05, abs(d - fract(T) * .8))) * (1. - fract(T));
    }
    c += ring * .22;
    c += smoothstep(1.52, 1.6, r) * .35 * (uSun + .3);
    c *= mix(1., .8, uNight) * vColor.rgb;
    c += vColor.rgb * glow * (.3 + .7 * uNight) * smoothstep(.9, 1.5, r);
    o = vec4(c, 1.);
    e = vec4(vColor.rgb * glow * uNight * .25, .15);
    return;
  }
  if (mode == FALL) {
    float s = fbm(vec2(vUv.x * 9., vUv.y * 1.4 + uTime * 1.5));
    float s2 = noise(vec2(vUv.x * 22., vUv.y * 2.5 + uTime * 2.6));
    float k = smoothstep(.28, .62, s * .75 + s2 * .3);
    float ed = smoothstep(0., .14, vUv.x) * (1. - smoothstep(.86, 1., vUv.x));
    vec3 c = mix(mix(uTop, uSky, .6) * .8 + vec3(.05, .12, .15), vec3(1.) * (uSky * .75 + uSun * .35), k);
    a = ed * (.62 + .38 * k) * (1. - smoothstep(2.2, 4.6, vUv.y));
    if (a < .03)
      discard;
    c *= vColor.rgb;
    o = vec4(c * a, a);
    e = vec4(0., 0., 0., .0);
    return;
  }
#endif
  vec3 n = normalize(vN);
#ifndef STILL
  if (vUv.z < -.5) {
    vec4 k = texture(uAtlas, vUv.xy);
    a = k.a;
    if (a < uCut)
      discard;
    col = k.rgb / (max(a, .001));
    col = min(col, vec3(1.));
    if (mode == LEAF)
      ink = .0;
    else if (mode != 2)
      ink = .25;
  } else
#endif
  if (vUv.z > 7.5)
    col = vec3(1.);
  else
    col = texture(uMats, vUv).rgb;
  float lum = dot(col, vec3(.3, .6, .1));
  vec3 raw = col;
  col *= vColor.rgb;
  float sh = shade();
  float nl = dot(n, uLT);
  float dif = mode == SOLID || mode == CLOTH ? smoothstep(-.25, .7, nl) : mode == FLOAT ? .95 : .66;
  // A flat step, as the plates of a print.
  dif = mix(dif, smoothstep(.2, .42, dif), .35);
  if (mode == DECAL)
    dif = max(dif, .35);
  float up = n.y * .5 + .5;
  vec3 light = mix(uGround, uSky, up) * 1.12 + uSun * dif * mix(.2, 1., mode == FLOAT ? 1. : sh);
  if (mode == FLOAT)
    light = max(light, vec3(.9, .9, .96));
  if (uSnow > 0. && (mode == SOLID)) {
    float s = smoothstep(.35, .75, n.y + (noise(vAt.xz * 5.) - .5) * .35) * uSnow;
    float keep = vUv.z > 1.5 && vUv.z < 2.5 ? .26 + .38 * smoothstep(.4, .75, noise(vAt.xz * 3. + vAt.y * 2.)) : .93;
    col = mix(col, vec3(.93, .95, 1.), s * keep);
    ink = max(ink - s * .3, 0.);
  }
  if (uSnow > 0. && mode == LEAF)
    col = mix(col, vec3(.95, .97, 1.) * (.6 + .4 * lum), uSnow * .55 * smoothstep(-.3, .25, vFace.y));
  vec3 c = col * light;
  if (glow > 0.) {
#ifdef STILL
    const float fl = 1.;
#else
    float fl = .93 + .07 * sin(uTime * 2.3 + vFx.z * 11.);
#endif
    float g = glow * fl;
    if (vUv.z < -.5)
      g *= smoothstep(.42, .72, lum);
    if (mode == DECAL && vFx.y > .5) {
      // The shadow of somebody at work behind the paper.
      float T = uTime * .16 + vFx.z * 5.;
      float x = .5 + .27 * sin(T * 2.1);
      vec2 q = vec2((vFace.x - x) * 1.15, vFace.y - .36 - .02 * sin(uTime * 2. + vFx.z));
      float wave = .018 * sin(q.x * 42. + uTime * 3.);
      float body =
          min(length(vec2(q.x, max(0., q.y - .04))) - .155, max(abs(q.x) - .155, abs(q.y + .1) - .16 + wave));
      float s = (1. - smoothstep(-.02, .02, body)) * smoothstep(-.1, .3, sin(T) + .7) * smoothstep(.45, .62, lum);
      g *= 1. - .8 * s;
      c *= 1. - .6 * s;
    }
    vec3 warm = vUv.z < -.5 ? raw * mix(vec3(1.), vColor.rgb, .9) : col;
    float k = g * (.18 + .9 * uNight);
    vec3 lit = vUv.z < -.5 ? warm * warm * mix(vec3(1.), vec3(1.08, .95, .8), uWarm) : warm;
    c = mix(c, lit, clamp(k, 0., 1.) * .92);
    em = warm * mix(vec3(.85), vec3(1., .66, .32), uWarm) * k * .5 * a;
  }
  // The light of a piece that is not the chosen one is negative: it is darker.
  c = uLight < 0. ? c * (1. + uLight) : c + (1. - c) * uLight;
  em *= 1. + min(uLight, 0.);
  c = c * (1. + .4 * uWave) + ${WAVE_LIGHT} * .3 * uWave;
  float f = (1. - smoothstep(uBase - 6., uBase - 1.2, vAt.y));
  c = mix(c, uFog, f * .96);
  ink *= 1. - f;
  a = mode == DECAL ? a : 1.;
  a *= uAlpha;
  o = vec4(c * a, a);
  e = vec4(em * uAlpha, mode == DECAL ? a : ink);
  if (mode == DECAL)
    e.a = 0.;
}
`;

/**
 * Two results: the color, then the light that spreads with the part of the ink in its alpha. `STILL`: the program of the
 * walls and the roofs. It never removes a point, so the chip knows what is hidden before it paints it.
 */
export const WORLD_FRAGMENT = { still: COMMON + STILL + WORLD, moving: COMMON + WORLD } as const;

/** One triangle on all the screen. */
export const SCREEN_VERTEX =
  COMMON +
  `
out vec2 v;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.;
  v = q;
  gl_Position = vec4(q * 2. - 1., 1., 1.);
}
`;

export const SKY_FRAGMENT =
  COMMON +
  `
in vec2 v;
uniform vec3 uTop, uMid, uLow, uDisc;
uniform vec3 uAt;
uniform float uStars, uTime, uRatio, uNight, uYaw;
out vec4 o;
${NOISE}
void main() {
  float y = v.y;
  vec2 p = vec2((v.x - .5) * uRatio, y);
  float w = (fbm(vec2(p.x * 1.6, y * 5.)) - .5) * .10;
  y += w;
  vec3 c = mix(uLow, uMid, smoothstep(.16, .5, y));
  c = mix(c, uTop, smoothstep(.42, .86, y));
  // The dark band at the top of a print.
  c *= 1. - .42 * smoothstep(.78, 1.02, v.y + w * .4);
  vec2 s = vec2((uAt.x - .5) * uRatio, 1. - uAt.y);
  float d = length(p - s);
  float disc = (1. - smoothstep(uAt.z - .0025, uAt.z + .0025, d));
  c += uDisc * (.34 * exp(-d * 3.6) + .28 * exp(-d * 11.)) * (1. - disc);
  vec3 face = uDisc * (1. - .16 * uNight * smoothstep(.45, .7, fbm((p - s) * 14. + 4.)));
  c = mix(c, face, disc * .96);
  if (uStars > 0.) {
    vec2 g = vec2(p.x + uYaw * .16, v.y) * 34.;
    vec2 i = floor(g);
    float h = hash(i);
    vec2 q = fract(g) - .5 - (vec2(hash(i + 3.), hash(i + 9.)) - .5) * .7;
    float st = step(.80, h) * (1. - smoothstep(.0, .07 * h, length(q))) * (.55 + .45 * sin(uTime * (1. + h * 2.) + h * 40.));
    c += st * uStars * smoothstep(.25, .7, v.y) * (1. - disc) * vec3(.9, .92, 1.);
  }
  // The alpha is the light that the moon spreads.
  o = vec4(c, disc * .16 * uNight);
}
`;

export const CARD_VERTEX =
  COMMON +
  `
layout(location = 0) in vec4 aBox;
layout(location = 1) in vec4 aTint;
layout(location = 2) in vec4 aMix;
out vec2 vT;
out vec4 vTint;
out vec4 vMix;
void main() {
  gl_Position = vec4(aBox.xy, 0., 1.);
  vT = aBox.zw;
  vTint = aTint;
  vMix = aMix;
}
`;

const CARD = `
in vec2 vT;
in vec4 vTint;
in vec4 vMix;
uniform sampler2D uSkyAtlas, uAtlas;
uniform vec3 uShadeC;
layout(location = 0) out vec4 o;
#ifdef INK
layout(location = 1) out vec4 e;
#endif
void main() {
  vec4 k = vMix.w > .5 ? texture(uAtlas, vT) : texture(uSkyAtlas, vT);
  vec3 c = k.rgb / max(k.a, .001);
  float l = dot(c, vec3(.3, .6, .1));
  vec3 t = vMix.y > .5 ? c * vTint.rgb : mix(uShadeC, vTint.rgb, smoothstep(.45, .96, l));
  if (vMix.y > 1.5)
    t = mix(uShadeC, vTint.rgb, l);
  float l0 = smoothstep(0., .16, vMix.x), r0 = 1. - smoothstep(.84, 1., vMix.x);
  float feather = vMix.z < .5 ? 1. : vMix.z < 1.5 ? l0 * r0 : vMix.z < 2.5 ? l0 : r0;
  float a = k.a * vTint.a * feather;
  o = vec4(t * a, a);
#ifdef INK
  e = vec4(0., 0., 0., a);
#endif
}
`;

/** `world`: the clouds in front take the ink away from what they hide. `sky`: the picture of the sky has no ink. */
export const CARD_FRAGMENT = { world: COMMON + '#define INK\n' + CARD, sky: COMMON + CARD } as const;

/** Puts the small picture of the sky behind the world. */
export const BACKDROP_FRAGMENT =
  COMMON +
  `
in vec2 v;
uniform sampler2D uBack;
layout(location = 0) out vec4 o;
layout(location = 1) out vec4 e;
void main() {
  vec4 c = texture(uBack, v);
  o = vec4(c.rgb, 1.);
  e = vec4(c.rgb * c.a, 0.);
}
`;

export const DOT_VERTEX =
  COMMON +
  `
uniform vec3 uRight, uUp, uToward, uMiddle, uBox;
uniform vec4 uScreen;
uniform float uTime;
uniform int uKind;
out vec2 vQ;
out vec4 vC;
float h(float n) {
  return fract(sin(n * 127.1) * 43758.5453);
}
void main() {
  int id = gl_VertexID / 6;
  int k = gl_VertexID % 6;
  vec2 q = vec2(k == 1 || k == 2 || k == 4 ? 1. : -1., k == 2 || k == 4 || k == 5 ? 1. : -1.);
  float s = float(id) + 1.;
  float a = h(s), b = h(s + .37), c = h(s + .71), d = h(s + .93);
  vec3 p;
  float size = .085;
  float alpha = 1.;
  vec2 f = q;
  if (uKind == 0 || uKind == 2) {  // petals and maple leaves
    float sp = .35 + .4 * b;
    float y = fract(c - uTime * sp / uBox.y);
    p = vec3((a - .5) * uBox.x, (y - .25) * uBox.y, (d - .5) * uBox.x);
    p.x = mod(p.x + uTime * (.5 + .3 * d) + uBox.x * .5, uBox.x) - uBox.x * .5;
    p.x += sin(uTime * 1.1 + s) * .35;
    p.z += cos(uTime * .9 + s * 2.) * .35;
    float r = uTime * (1. + b * 1.6) + s;
    f = vec2(q.x * cos(r) - q.y * sin(r), q.x * sin(r) + q.y * cos(r));
    f.x *= .35 + .65 * abs(cos(uTime * 1.7 + s * 3.));
    size = uKind == 2 ? .12 : .085;
    alpha = smoothstep(0., .08, y) * (1. - smoothstep(.92, 1., y));
  } else if (uKind == 3) {
    float sp = .55 + .4 * b;
    float y = fract(c - uTime * sp / uBox.y);
    p = vec3((a - .5) * uBox.x + sin(uTime * .6 + s) * .4, (y - .25) * uBox.y,
             (d - .5) * uBox.x + cos(uTime * .5 + s * 1.3) * .4);
    size = .035 + .05 * a;
    alpha = smoothstep(0., .08, y) * (1. - smoothstep(.92, 1., y));
  } else if (uKind == 4) {  // rain
    float sp = 7. + 3. * b;
    float y = fract(c - uTime * sp / uBox.y);
    p = vec3((a - .5) * uBox.x + y * .9, (y - .25) * uBox.y, (d - .5) * uBox.x);
    f = vec2(q.x * .16 + q.y * .32, q.y * 3.4);
    size = .07;
    alpha = .22 + .3 * d;
  } else {
    p = vec3((a - .5) * uBox.x * .8 + sin(uTime * .4 * (1. + b) + s) * .9,
             -.6 + b * b * uBox.y * .35 + sin(uTime * .7 + s * 2.) * .35,
             (d - .5) * uBox.x * .8 + cos(uTime * .33 + s) * .9);
    size = .16;
    alpha = pow(max(0., sin(uTime * (.9 + c) + s * 5.)), 2.);
  }
  vec3 at = p + vec3(uMiddle.x, 0., uMiddle.z) + (uRight * f.x + uUp * f.y) * size - uMiddle;
  gl_Position =
      vec4(dot(at, uRight) * uScreen.x, dot(at, uUp) * uScreen.y + uScreen.z, -dot(at, uToward) * uScreen.w, 1.);
  vQ = q;
  vC = vec4(a, b, c, alpha);
}
`;

export const DOT_FRAGMENT =
  COMMON +
  `
in vec2 vQ;
in vec4 vC;
uniform int uKind;
uniform vec3 uSky, uSun;
uniform float uNight;
layout(location = 0) out vec4 o;
layout(location = 1) out vec4 e;
void main() {
  vec3 c;
  float a;
  vec3 L = min(uSky + uSun * .7, vec3(1.1));
  e = vec4(0.);
  if (uKind == 0) {
    float y = vQ.y;
    float wide = .62 * sqrt(max(0., 1. - y * y)) * (.72 + .38 * y);
    float notch = smoothstep(.0, .22, abs(vQ.x) + .95 - y);
    a = smoothstep(0., .14, wide - abs(vQ.x)) * notch;
    c = mix(vec3(1., .72, .78), vec3(1., .9, .91), vC.x) * L;
  } else if (uKind == 2) {
    float t = atan(vQ.x, vQ.y);
    float r = length(vQ) / (.42 + .5 * pow(abs(cos(t * 2.5)), 1.6));
    a = (1. - smoothstep(.86, 1., r));
    c = mix(vec3(.86, .2, .1), vec3(.97, .62, .16), vC.x) * L;
  } else if (uKind == 3) {
    a = (1. - smoothstep(.3, 1., length(vQ))) * .95;
    c = vec3(.96, .98, 1.) * min(L * 1.25, vec3(1.1));
  } else if (uKind == 4) {
    a = (1. - abs(vQ.x)) * (1. - vQ.y * vQ.y);
    c = mix(vec3(.72, .86, 1.), L, .4);
  } else {
    float f = clamp(1. - length(vQ), 0., 1.);
    float k = (f * f * .5 + smoothstep(.72, .95, f)) * vC.w * (.15 + .85 * uNight);
    o = vec4(vec3(.85, 1., .4) * k, 0.);
    e = vec4(vec3(.7, 1., .3) * k * .5, 0.);
    return;
  }
  a *= vC.w;
  if (a < .02)
    discard;
  o = vec4(c * a, a);
}
`;

export const BLUR_FRAGMENT =
  COMMON +
  `
in vec2 v;
uniform sampler2D uTex;
uniform vec2 uStep;
out vec4 o;
void main() {
  vec4 s = texture(uTex, v) * .227;
  s += (texture(uTex, v + uStep * 1.385) + texture(uTex, v - uStep * 1.385)) * .316;
  s += (texture(uTex, v + uStep * 3.231) + texture(uTex, v - uStep * 3.231)) * .0703;
  o = s;
}
`;

/** The grain of the paper of the print. It does not move, so the painter draws it only one time for a screen. */
export const PAPER_FRAGMENT =
  COMMON +
  `
in vec2 v;
uniform vec2 uSize;
out vec4 o;
${NOISE}
void main() {
  vec2 px = v * uSize;
  float fiber = noise(px * vec2(.05, .9)) * .5 + noise(px * vec2(.7, .06)) * .5;
  o = vec4((.055 * fiber + .03 * noise(px * .9)) / .085);
}
`;

export const FINAL_FRAGMENT =
  COMMON +
  `
in vec2 v;
uniform sampler2D uColor, uEmit, uDepth, uBloom, uBloom2, uPaper;
uniform vec2 uPx;
uniform float uCell, uRange, uInk;
uniform vec3 uInkC, uPage;
uniform vec2 uFoot;
out vec4 o;
float z(vec2 d) { return texture(uDepth, v + d * uPx).r * uRange; }
float luma(vec3 c) { return dot(c, vec3(.3, .6, .1)); }
// Soft edges (FXAA): the chip gives no smooth edges to a picture that is not the screen.
vec3 soft() {
  vec3 m = texture(uColor, v).rgb;
  float a = luma(texture(uColor, v + vec2(-1., -1.) * uPx).rgb), b = luma(texture(uColor, v + vec2(1., -1.) * uPx).rgb);
  float c = luma(texture(uColor, v + vec2(-1., 1.) * uPx).rgb), d = luma(texture(uColor, v + vec2(1., 1.) * uPx).rgb);
  float k = luma(m), low = min(k, min(min(a, b), min(c, d))), high = max(k, max(max(a, b), max(c, d)));
  if (high - low < max(.04, high * .1)) return m;
  vec2 way = vec2(-((a + b) - (c + d)), (a + c) - (b + d));
  float least = 1. / (min(abs(way.x), abs(way.y)) + max((a + b + c + d) * .03, .008));
  way = clamp(way * least, -6., 6.) * uPx;
  vec3 near = .5 * (texture(uColor, v - way / 6.).rgb + texture(uColor, v + way / 6.).rgb);
  vec3 far = near * .5 + .25 * (texture(uColor, v - way * .5).rgb + texture(uColor, v + way * .5).rgb);
  float l = luma(far);
  return l < low || l > high ? near : far;
}
void main() {
  vec3 c = soft();
  // The ink: a line where the depth bends or jumps. The depth of a flat part is straight, so it has none.
  float w = uInk;
  float mask = texture(uEmit, v).a;
  mask = max(mask, max(texture(uEmit, v + vec2(-w, 0.) * uPx).a, texture(uEmit, v + vec2(w, 0.) * uPx).a));
  mask = max(mask, max(texture(uEmit, v + vec2(0., w) * uPx).a, texture(uEmit, v + vec2(0., -w) * uPx).a));
  // The sky has no ink.
  if (mask > 0.) {
    float m = z(vec2(0.));
    float l = z(vec2(-w, 0.)), r = z(vec2(w, 0.)), t = z(vec2(0., w)), b = z(vec2(0., -w));
    float bend = max(abs(l + r - 2. * m), abs(t + b - 2. * m));
    float cell = uCell * w;
    float k = .42 * smoothstep(1.1 * cell, 2.6 * cell, bend) + .5 * smoothstep(.12, .45, bend);
    c = mix(c, uInkC, k * mask * .9);
  }
  vec3 bloom = texture(uBloom, v).rgb * .75 + texture(uBloom2, v).rgb * 1.1;
  c += bloom * (1. - c * .6);
  c *= .955 + .085 * texture(uPaper, v).r;
  c = mix(c, c * c * (3. - 2. * c), .22);
  // The foot of the picture goes into the color of the page.
  c = mix(uPage, c, smoothstep(uFoot.x, uFoot.y, v.y));
  o = vec4(c, 1.);
}
`;
