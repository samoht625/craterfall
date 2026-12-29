import { clamp } from '../../shared/math'
import { fbmTile, hash } from './biome'

export const QUAD_VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`

export function program(gl: WebGL2RenderingContext, vert: string, frag: string) {
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
    return s
  }
  const p = gl.createProgram()!
  const v = compile(gl.VERTEX_SHADER, vert)
  const f = compile(gl.FRAGMENT_SHADER, frag)
  gl.attachShader(p, v)
  gl.attachShader(p, f)
  gl.bindAttribLocation(p, 0, 'aPos')
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'link')
  gl.deleteShader(v)
  gl.deleteShader(f)
  return p
}

/** A full-screen triangle for fragment passes. */
export function quad(gl: WebGL2RenderingContext) {
  const vao = gl.createVertexArray()!
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  return vao
}

export function texture(gl: WebGL2RenderingContext, unit: number, filter: number, wrap: number) {
  const t = gl.createTexture()!
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, t)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
  if (filter === gl.LINEAR || filter === gl.NEAREST) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 0)
  return t
}

let noiseData: Uint8Array | null = null
export function noiseBytes() {
  if (noiseData) return noiseData
  const bands = [fbmTile(101, 8, 3), fbmTile(202, 12, 2), fbmTile(303, 16, 2), fbmTile(404, 6, 3)]
  noiseData = new Uint8Array(256 * 256 * 4)
  for (let c = 0; c < 4; c++) {
    const b = bands[c]
    for (let i = 0; i < b.length; i++) noiseData[i * 4 + c] = clamp(Math.round(((b[i] - 0.5) * 1.6 + 0.5) * 255), 0, 255)
  }
  return noiseData
}

/** Raw random bytes for crisp grain and hashed cell lookups. */
let grainData: Uint8Array | null = null
export function grainBytes() {
  if (grainData) return grainData
  grainData = new Uint8Array(256 * 256 * 4)
  for (let i = 0; i < grainData.length; i++) grainData[i] = Math.floor(hash(i & 1023, i >> 10, 77) * 256)
  return grainData
}

/** Whether this context rasterizes on the CPU, where one-off bakes must stay small. */
export function isSoftware(gl: WebGL2RenderingContext) {
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))
}

/** Shared noise for the baking passes. Needs `uNoise`, `uGrain` and `uSeed`. */
export const GLSL_NOISE = `
uniform sampler2D uNoise;
uniform sampler2D uGrain;
uniform float uSeed;
float h11(float n) {
  n = fract(n * 0.1031 + uSeed * 0.013);
  n *= n + 33.33;
  n *= n + n;
  return fract(n);
}
float h21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031 + uSeed * 0.0137);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 h22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + uSeed * 0.0071);
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
vec4 nz(vec2 p) { return textureLod(uNoise, p / 256.0, 0.0); }
vec4 gr(vec2 p) { return texelFetch(uGrain, ivec2(mod(floor(p), 256.0)), 0); }
vec4 vn4(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  ivec2 a = ivec2(mod(i, 256.0));
  ivec2 b = ivec2(mod(i + 1.0, 256.0));
  return mix(mix(texelFetch(uGrain, a, 0), texelFetch(uGrain, ivec2(b.x, a.y), 0), f.x),
             mix(texelFetch(uGrain, ivec2(a.x, b.y), 0), texelFetch(uGrain, b, 0), f.x), f.y);
}
float vn(vec2 p) { return vn4(p).x; }
const mat2 ROT = mat2(0.8, 0.6, -0.6, 0.8);
float fbm(vec2 p, int oct) {
  float v = 0.0, a = 0.5, t = 0.0;
  for (int i = 0; i < 7; i++) {
    if (i >= oct) break;
    v += vn(p) * a;
    t += a;
    p = ROT * p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v / t;
}
float ridged(vec2 p, int oct) {
  float v = 0.0, a = 0.5, t = 0.0;
  for (int i = 0; i < 7; i++) {
    if (i >= oct) break;
    float n = 1.0 - abs(vn(p) * 2.0 - 1.0);
    v += n * n * a;
    t += a;
    p = ROT * p * 2.07 + 11.3;
    a *= 0.5;
  }
  return v / t;
}
`

/** The same noise, reading a linearly filtered grain texture so each octave costs one lookup. */
export const GLSL_FAST_NOISE = GLSL_NOISE.replace(
  /vec4 vn4[\s\S]*?\n}\n/,
  `vec4 vn4(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return textureLod(uGrain, (i + f + 0.5) / 256.0, 0.0);
}
`,
)
