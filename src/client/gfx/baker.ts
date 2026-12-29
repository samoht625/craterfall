import { canvas, hex, type RGB } from './biome'
import { GLSL_NOISE, QUAD_VERT, grainBytes, isSoftware, noiseBytes, program, quad, texture } from './gl'

export const BAKE_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 uRes;
uniform float uBase;
${GLSL_NOISE}
out vec4 outColor;
vec2 fragTop() { return vec2(gl_FragCoord.x, uBase - gl_FragCoord.y); }
`

/** Cheaper noise for the scenery passes: one filtered lookup per octave. */
export const FAST_NOISE = `
uniform sampler2D uSmooth;
vec4 fn4(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return textureLod(uSmooth, (i + f + 0.5) / 256.0, 0.0);
}
float fn(vec2 p) { return fn4(p).x; }
float ffbm(vec2 p, int oct) {
  float v = 0.0, a = 0.5, t = 0.0;
  for (int i = 0; i < 7; i++) {
    if (i >= oct) break;
    v += fn(p) * a;
    t += a;
    p = ROT * p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v / t;
}
`

export interface Target {
  tex: WebGLTexture
  fb: WebGLFramebuffer
  w: number
  h: number
  float: boolean
  unit: number
}

const SAMPLERS = new Set(['uH', 'uS'])

export type Uniforms = Record<string, number | readonly number[] | Float32Array>

export const col3 = (c: string | RGB, k = 1) => {
  const v = typeof c === 'string' ? hex(c) : c
  return [(v[0] / 255) * k, (v[1] / 255) * k, (v[2] / 255) * k]
}

/**
 * An offscreen WebGL2 context that paints scenery images once, when a match starts.
 * Its output is copied into ordinary 2D canvases, so nothing here runs per frame.
 */
export class Baker {
  private progs = new Map<string, WebGLProgram>()
  private vao: WebGLVertexArrayObject
  readonly software: boolean
  readonly maxSide: number
  private canFloat: boolean
  private targets = new Map<number, Target>()
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    readonly cv: HTMLCanvasElement,
    readonly gl: WebGL2RenderingContext,
  ) {
    this.software = isSoftware(gl)
    this.maxSide = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE))
    this.vao = quad(gl)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    texture(gl, 0, gl.LINEAR, gl.REPEAT)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseBytes())
    texture(gl, 1, gl.NEAREST, gl.REPEAT)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, grainBytes())
    texture(gl, 2, gl.LINEAR, gl.REPEAT)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, grainBytes())
    this.canFloat = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
  }

  get alive() {
    return !this.gl.isContextLost()
  }

  /** Whether half-float render targets work here. */
  get floats() {
    return this.canFloat
  }

  /** An offscreen image on its own texture unit, for passes that feed later ones. */
  target(unit: number, w: number, h: number, float: boolean): Target {
    const gl = this.gl
    const old = this.targets.get(unit)
    if (old && old.w === w && old.h === h && old.float === float) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, old.tex)
      return old
    }
    if (old) {
      gl.deleteTexture(old.tex)
      gl.deleteFramebuffer(old.fb)
    }
    const tex = texture(gl, unit, gl.LINEAR, gl.CLAMP_TO_EDGE)
    gl.texStorage2D(gl.TEXTURE_2D, 1, float ? gl.RGBA16F : gl.RGBA8, w, h)
    const fb = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    if (!ok) throw new Error('Bake target incomplete')
    const t = { tex, fb, w, h, float, unit }
    this.targets.set(unit, t)
    return t
  }

  /** Runs a fragment shader into an offscreen target. Row 0 is the bottom in GL terms. */
  fill(t: Target, frag: string, uni: Uniforms) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb)
    gl.activeTexture(gl.TEXTURE0 + t.unit)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.viewport(0, 0, t.w, t.h)
    this.bind(frag, QUAD_VERT, t.w, t.h, t.h, uni)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.activeTexture(gl.TEXTURE0 + t.unit)
    gl.bindTexture(gl.TEXTURE_2D, t.tex)
  }

  read(t: Target) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb)
    const out = new Uint8Array(t.w * t.h * 4)
    gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.UNSIGNED_BYTE, out)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return out
  }

  /** Draws depth-tested meshes whose vertices come from gl_VertexID. */
  mesh(w: number, h: number, parts: { vert: string; frag: string; count: number; uni: Uniforms }[]) {
    const gl = this.gl
    parts.forEach((m, i) => {
      if (i === 0) this.use(m.frag, w, h, m.uni, m.vert)
      else this.bind(m.frag, m.vert, w, h, this.cv.height, m.uni)
      gl.enable(gl.DEPTH_TEST)
      gl.depthFunc(gl.LEQUAL)
      gl.drawArrays(gl.TRIANGLES, 0, m.count)
    })
    gl.disable(gl.DEPTH_TEST)
    return this.take(w, h)
  }

  /** Binds a program and sizes the target. */
  use(frag: string, w: number, h: number, uni: Uniforms, vert = QUAD_VERT) {
    const gl = this.gl
    if (!this.alive) throw new Error('Bake context lost')
    if (this.cv.width < w || this.cv.width * this.cv.height > w * h * 4) this.cv.width = w
    if (this.cv.height < h || this.cv.width * this.cv.height > w * h * 4) this.cv.height = h
    if (gl.drawingBufferWidth < w || gl.drawingBufferHeight < h) throw new Error('Bake buffer too small')
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, this.cv.height - h, w, h)
    const p = this.bind(frag, vert, w, h, this.cv.height, uni)
    gl.clearColor(0, 0, 0, 0)
    gl.clearDepth(1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    return p
  }

  private bind(frag: string, vert: string, w: number, h: number, base: number, uni: Uniforms) {
    const gl = this.gl
    if (!this.alive) throw new Error('Bake context lost')
    const key = vert + frag
    let p = this.progs.get(key)
    if (!p) this.progs.set(key, (p = program(gl, vert, frag)))
    gl.useProgram(p)
    gl.bindVertexArray(this.vao)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    gl.uniform1i(gl.getUniformLocation(p, 'uNoise'), 0)
    gl.uniform1i(gl.getUniformLocation(p, 'uGrain'), 1)
    gl.uniform1i(gl.getUniformLocation(p, 'uSmooth'), 2)
    gl.uniform2f(gl.getUniformLocation(p, 'uRes'), w, h)
    gl.uniform1f(gl.getUniformLocation(p, 'uBase'), base)
    for (const [name, v] of Object.entries(uni)) {
      const l = gl.getUniformLocation(p, name)
      if (!l) continue
      if (typeof v === 'number') {
        if (name.startsWith('i') || SAMPLERS.has(name)) gl.uniform1i(l, v)
        else gl.uniform1f(l, v)
      } else if (v instanceof Float32Array) gl.uniform4fv(l, v)
      else if (v.length === 2) gl.uniform2fv(l, v as number[])
      else if (v.length === 3) gl.uniform3fv(l, v as number[])
      else if (v.length === 4) gl.uniform4fv(l, v as number[])
      else gl.uniform3fv(l, v as number[])
    }
    return p
  }

  take(w: number, h: number) {
    const [out, g] = canvas(w, h)
    g.drawImage(this.cv, 0, 0, w, h, 0, 0, w, h)
    if (!this.alive) throw new Error('Bake context lost')
    return out
  }

  /** Runs a fragment shader over a w by h image. Output is premultiplied. */
  paint(frag: string, w: number, h: number, uni: Uniforms) {
    w = Math.max(1, Math.min(this.maxSide, Math.round(w)))
    h = Math.max(1, Math.min(this.maxSide, Math.round(h)))
    this.use(frag, w, h, uni)
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3)
    return this.take(w, h)
  }

  /** Lets go of the working buffers once baking has been idle for a moment. */
  idle() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.trim(), 1500)
  }

  private trim() {
    this.cv.width = this.cv.height = 1
    for (const t of this.targets.values()) {
      this.gl.deleteTexture(t.tex)
      this.gl.deleteFramebuffer(t.fb)
    }
    this.targets.clear()
  }
}

let shared: Baker | null | undefined

export function baker(): Baker | null {
  if (shared && !shared.alive) shared = undefined
  if (shared !== undefined) return shared
  shared = null
  if (new URLSearchParams(location.search).get('gfx') === 'raster') return null
  try {
    const cv = document.createElement('canvas')
    cv.width = cv.height = 1
    const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true, stencil: false, preserveDrawingBuffer: true })
    if (gl && !gl.isContextLost()) shared = new Baker(cv, gl)
  } catch (err) {
    console.warn('Scenery baker unavailable', err)
  }
  return shared
}

/** Bakes with the GPU when it can, otherwise returns null so the caller paints on the CPU. */
export function tryBake<T>(fn: (b: Baker) => T): T | null {
  const b = baker()
  if (!b) return null
  try {
    return fn(b)
  } catch (err) {
    console.warn('Scenery bake failed', err)
    return null
  } finally {
    b.idle()
  }
}
