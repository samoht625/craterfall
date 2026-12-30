import { clamp } from '../../shared/math'
import { EMPTY, H, W, type Terrain } from '../../shared/terrain'
import { platform } from '../platform'
import { hex, type Biome, type RGB } from './biome'
import { isSoftware, noiseBytes, program, quad, texture } from './gl'
import { BRIGHT_FRAG, COMPOSE_FRAG, DOWN_FRAG, FULL_VERT, LIGHT_FRAG, MAX_LIGHTS, MAX_WARPS, SPRITE_FRAG, SPRITE_VERT, UP_FRAG, WARP_FRAG } from './gpu-shaders'

/** How a sprite is shaded on the GPU. Values match SPRITE_FRAG. */
export const Look = {
  Body: 0,
  Add: 1,
  Smoke: 2,
  Fire: 3,
  Streak: 4,
  Glow: 5,
  Flame: 6,
  Billow: 7,
  Chip: 8,
  Line: 9,
  Emit: 10,
}
export type Look = (typeof Look)[keyof typeof Look]

interface Tier {
  name: string
  /** Pixel budget of the effects buffer. */
  pixels: number
  /** Divisor of the effects buffer for light and distortion. */
  low: number
  lights: number
  warps: number
  steps: number
  bloom: number
  chroma: number
  relief: number
  /** Share of the extra particles. */
  density: number
}

const TIERS: Tier[] = [
  { name: 'high', pixels: 2_400_000, low: 4, lights: 16, warps: 12, steps: 6, bloom: 6, chroma: 0.35, relief: 4, density: 1 },
  { name: 'medium', pixels: 1_300_000, low: 4, lights: 10, warps: 8, steps: 4, bloom: 5, chroma: 0.25, relief: 3, density: 0.65 },
  { name: 'low', pixels: 700_000, low: 5, lights: 6, warps: 5, steps: 0, bloom: 4, chroma: 0, relief: 0, density: 0.35 },
]

const params = new URLSearchParams(location.search)
/** Debugging aid: `?fx=off` keeps the 2D effects, `?fx=gpu|high|medium|low` forces the GPU path. */
const forced = params.get('fx') ?? (params.get('gfx') === 'raster' ? 'off' : '')
const forcedTier = TIERS.findIndex((t) => t.name === forced)
const pinned = forced === 'gpu' || forcedTier >= 0

/** Quality carried between matches in one session. */
let sessionTier = -1
let sessionOff = ''

function startTier() {
  if (forcedTier >= 0) return forcedTier
  if (sessionTier >= 0) return sessionTier
  const nav = navigator as Navigator & { deviceMemory?: number }
  const cores = nav.hardwareConcurrency || 4
  const mem = nav.deviceMemory ?? 8
  if (platform.native) return 1
  if (cores <= 2 || mem <= 2) return 2
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  return touch || cores <= 4 || mem <= 4 ? 1 : 0
}

const STRIDE = 20
const MAX_SPRITES = 8000
const ATLAS = 2048
const PAD = 2
const CELL = 4
const FW = W / CELL
const FH = H / CELL

interface Target {
  tex: WebGLTexture
  fb: WebGLFramebuffer
  w: number
  h: number
}

class Pass {
  readonly p: WebGLProgram
  private u = new Map<string, WebGLUniformLocation | null>()
  constructor(
    private gl: WebGL2RenderingContext,
    vert: string,
    frag: string,
  ) {
    this.p = program(gl, vert, frag)
  }
  use() {
    this.gl.useProgram(this.p)
    return this
  }
  at(n: string) {
    let l = this.u.get(n)
    if (l === undefined) this.u.set(n, (l = this.gl.getUniformLocation(this.p, n)))
    return l
  }
  f(n: string, v: number) {
    this.gl.uniform1f(this.at(n), v)
  }
  i(n: string, v: number) {
    this.gl.uniform1i(this.at(n), v)
  }
  v2(n: string, x: number, y: number) {
    this.gl.uniform2f(this.at(n), x, y)
  }
  v4(n: string, x: number, y: number, z: number, w: number) {
    this.gl.uniform4f(this.at(n), x, y, z, w)
  }
}

const colors = new Map<string, RGB>()
/** Parses a CSS color into 0..1 channels. */
export function rgbOf(color: string): RGB {
  let c = colors.get(color)
  if (c) return c
  if (colors.size > 1000) colors.clear()
  let v: RGB = [255, 255, 255]
  if (color[0] === '#' && color.length === 7) v = hex(color)
  else if (color[0] === '#' && color.length === 4) v = hex('#' + [...color.slice(1)].map((d) => d + d).join(''))
  else {
    const m = color.match(/[\d.]+/g)
    if (m && m.length >= 3) v = [+m[0], +m[1], +m[2]]
  }
  c = [v[0] / 255 || 0, v[1] / 255 || 0, v[2] / 255 || 0]
  colors.set(color, c)
  return c
}

/** A saturated, full-strength version of a color for casting light. */
const lampColors = new Map<string, RGB>()
export function lampOf(color: string): RGB {
  let c = lampColors.get(color)
  if (c) return c
  if (lampColors.size > 500) lampColors.clear()
  const [r, g, b] = rgbOf(color)
  const hi = Math.max(r, g, b, 0.01)
  const lo = Math.min(r, g, b) / hi
  const k = lo > 0.3 && lo < 0.95 ? 0.5 : 0
  const f = (v: number) => clamp((v / hi - lo * k) / (1 - lo * k), 0, 1)
  c = [f(r), f(g), f(b)]
  lampColors.set(color, c)
  return c
}

interface Slot {
  u0: number
  v0: number
  u1: number
  v1: number
}

interface Lamp {
  x: number
  y: number
  reach: number
  power: number
  c: RGB
  z: number
  score: number
}

/** Vertical gradient stops parsed from a CSS grade. */
function parseGrade(css: string | undefined) {
  const stops: { c: number[]; at: number }[] = []
  if (css) {
    const re = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)(?:\s*(\d+)%)?/g
    for (let m = re.exec(css); m; m = re.exec(css)) stops.push({ c: [+m[1] / 255, +m[2] / 255, +m[3] / 255, +m[4]], at: m[5] ? +m[5] / 100 : -1 })
  }
  if (stops.length < 2) return { s: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], mid: 0.5 }
  const a = stops[0].c
  const b = stops[stops.length - 1].c
  if (stops.length === 2) return { s: [a, a.map((v, i) => (v + b[i]) / 2), b], mid: 0.5 }
  return { s: [a, stops[1].c, b], mid: stops[1].at > 0 ? stops[1].at : 0.5 }
}

/**
 * Real-time effects on the GPU. The battlefield is still painted on the 2D canvas; while effects are live this
 * layer takes that image, bends and relights it, and lays instanced sprites and bloom over it.
 */
export class GpuFx {
  static reason = ''

  static create(scene: HTMLCanvasElement, after: Element): GpuFx | null {
    GpuFx.reason = ''
    if (forced === 'off') return ((GpuFx.reason = 'Disabled by URL'), null)
    if (sessionOff) return ((GpuFx.reason = sessionOff), null)
    if (!scene.parentElement) return ((GpuFx.reason = 'Canvas not mounted'), null)
    const cv = document.createElement('canvas')
    let gl: WebGL2RenderingContext | null = null
    try {
      gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false })
    } catch (err) {
      GpuFx.reason = String(err)
    }
    if (!gl) return ((GpuFx.reason ||= 'WebGL2 unavailable'), null)
    try {
      if (gl.isContextLost()) throw new Error('WebGL2 context lost at creation')
      if (!pinned && isSoftware(gl)) throw new Error('Software WebGL')
      const g = new GpuFx(scene, cv, gl)
      after.after(cv)
      return g
    } catch (err) {
      GpuFx.reason = err instanceof Error ? err.message : String(err)
      console.warn('GPU effects unavailable', err)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      return null
    }
  }

  private tier = startTier()
  private dead = ''
  private lost = false
  private losses = 0
  private shown = false
  private open = false

  private full!: WebGLVertexArrayObject
  private vao!: WebGLVertexArrayObject
  private vbo!: WebGLBuffer
  private light!: Pass
  private warp!: Pass
  private sprite!: Pass
  private bright!: Pass
  private down!: Pass
  private up!: Pass
  private compose!: Pass
  private sceneTex!: WebGLTexture
  private atlas!: WebGLTexture
  private noise!: WebGLTexture
  private fieldTex!: WebGLTexture
  private hdr = false
  private fxT: Target | null = null
  private lightT: Target | null = null
  private warpT: Target | null = null
  private mips: Target[] = []
  private sw = 0
  private sh = 0
  private built = -1

  private data = new Float32Array(STRIDE * MAX_SPRITES)
  private back = new Float32Array(STRIDE * 1024)
  private n = 0
  private nb = 0
  private slots = new Map<HTMLCanvasElement, Slot>()
  private shelf = { x: 0, y: 0, h: 0 }
  private atlasFull = false

  private lamps: Lamp[] = []
  private lampN = 0
  private lampA = new Float32Array(MAX_LIGHTS * 4)
  private lampB = new Float32Array(MAX_LIGHTS * 4)
  private warpA = new Float32Array(MAX_WARPS * 4)
  private warpB = new Float32Array(MAX_WARPS * 4)
  private warpN = 0
  private tanks = new Float32Array([0, -1e4, 1, 1, 0, -1e4, 1, 1])
  private view = [1, 0, 0]
  private grade = parseGrade(undefined)
  private night = false
  private exposure = 1
  private clock = 0

  private occ = new Float32Array(FW * FH)
  private blur = new Float32Array(FW * FH)
  private tmp = new Float32Array(FW * FH)
  private deep = new Float32Array(FW * FH)
  private fieldBytes = new Uint8Array(FW * FH * 4)
  private fieldDirty = true
  private fieldAge = 0
  private terrain: Terrain | null = null

  private last = 0
  private slow = 0
  private seen = 0
  private spent = 0
  private checked = 0
  private strikes = 0

  /** Blend state and look applied to sprites routed from the 2D effect code. */
  additive = false
  look: Look = Look.Body
  gain = 1

  private constructor(
    private scene: HTMLCanvasElement,
    readonly canvas: HTMLCanvasElement,
    private gl: WebGL2RenderingContext,
  ) {
    const st = canvas.style
    st.position = 'absolute'
    st.left = st.top = '0'
    st.width = st.height = '100%'
    st.pointerEvents = 'none'
    st.visibility = 'hidden'
    canvas.setAttribute('aria-hidden', 'true')
    canvas.dataset.gpuFx = ''
    this.init()
    canvas.addEventListener('webglcontextlost', this.onLost)
    canvas.addEventListener('webglcontextrestored', this.onRestored)
  }

  private onLost = (e: Event) => {
    e.preventDefault()
    this.lost = true
    this.losses++
    this.hide()
    if (this.losses > 2) this.fail('WebGL2 context lost repeatedly')
  }

  private onRestored = () => {
    if (this.dead) return
    try {
      this.init()
      this.lost = false
    } catch (err) {
      this.fail(String(err))
    }
  }

  /** Whether effects can be drawn here this frame. */
  get alive() {
    if (this.dead || this.lost) return false
    if (this.gl.isContextLost()) {
      this.hide()
      return false
    }
    return true
  }

  /** Whether this frame's effects are being collected. */
  get active() {
    return this.open
  }

  get density() {
    return TIERS[this.tier].density
  }

  get dark() {
    return this.night
  }

  status() {
    return { fx: this.alive ? 'webgl2' : '2d', fxQuality: TIERS[this.tier].name, fxHdr: this.hdr, fxReason: this.dead || (this.lost ? 'WebGL2 context lost' : ''), fxShown: this.shown }
  }

  fail(reason: string) {
    if (this.dead) return
    this.dead = reason
    sessionOff = reason
    console.warn('GPU effects disabled:', reason)
    this.hide()
  }

  private hide() {
    this.open = false
    if (this.shown) this.canvas.style.visibility = 'hidden'
    this.shown = false
    this.last = 0
  }

  private init() {
    const gl = this.gl
    this.slots.clear()
    this.shelf = { x: 0, y: 0, h: 0 }
    this.atlasFull = false
    this.fxT = this.lightT = this.warpT = null
    this.mips = []
    this.sw = this.sh = 0
    this.built = -1
    this.fieldDirty = true
    this.checked = 0
    this.light = new Pass(gl, FULL_VERT, LIGHT_FRAG)
    this.warp = new Pass(gl, FULL_VERT, WARP_FRAG)
    this.sprite = new Pass(gl, SPRITE_VERT, SPRITE_FRAG)
    this.bright = new Pass(gl, FULL_VERT, BRIGHT_FRAG)
    this.down = new Pass(gl, FULL_VERT, DOWN_FRAG)
    this.up = new Pass(gl, FULL_VERT, UP_FRAG)
    this.compose = new Pass(gl, FULL_VERT, COMPOSE_FRAG)
    this.full = quad(gl)

    this.vao = gl.createVertexArray()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.vbo = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo)
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW)
    for (let i = 0; i < 5; i++) {
      gl.enableVertexAttribArray(i + 1)
      gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, STRIDE * 4, i * 16)
      gl.vertexAttribDivisor(i + 1, 1)
    }
    gl.bindVertexArray(null)

    this.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
    if (this.hdr) {
      const t = this.target(4, 4)
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb)
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) this.hdr = false
      this.drop(t)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }
    while (gl.getError() !== gl.NO_ERROR && !gl.isContextLost());

    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    this.sceneTex = texture(gl, 0, gl.LINEAR, gl.CLAMP_TO_EDGE)
    this.atlas = texture(gl, 0, gl.LINEAR, gl.CLAMP_TO_EDGE)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, ATLAS, ATLAS)
    this.noise = texture(gl, 0, gl.LINEAR, gl.REPEAT)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseBytes())
    this.fieldTex = texture(gl, 0, gl.LINEAR, gl.CLAMP_TO_EDGE)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, FW, FH)

    this.light.use().i('uField', 0)
    this.warp.use().i('uNoise', 0)
    this.sprite.use().i('uAtlas', 0)
    this.sprite.i('uNoise', 1)
    for (const p of [this.bright, this.down, this.up]) p.use().i('uSrc', 0)
    const c = this.compose.use()
    ;['uScene', 'uFx', 'uLightMap', 'uBloom', 'uWarpMap'].forEach((n, i) => c.i(n, i))
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL2 setup failed')
  }

  private target(w: number, h: number): Target {
    const gl = this.gl
    const tex = texture(gl, 0, gl.LINEAR, gl.CLAMP_TO_EDGE)
    gl.texStorage2D(gl.TEXTURE_2D, 1, this.hdr ? gl.RGBA16F : gl.RGBA8, w, h)
    const fb = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return { tex, fb, w, h }
  }

  private drop(t: Target | null) {
    if (!t) return
    this.gl.deleteFramebuffer(t.fb)
    this.gl.deleteTexture(t.tex)
  }

  private fit() {
    const gl = this.gl
    const w = this.scene.width
    const h = this.scene.height
    if (w === this.sw && h === this.sh && this.built === this.tier) return
    const T = TIERS[this.tier]
    // The output matches the canvas beneath so switching between them is invisible, except at the lowest quality.
    const out = this.tier === 2 ? Math.min(1, Math.sqrt(2_100_000 / (w * h))) : 1
    this.canvas.width = Math.max(1, Math.round(w * out))
    this.canvas.height = Math.max(1, Math.round(h * out))
    if (w !== this.sw || h !== this.sh) {
      this.sw = w
      this.sh = h
      gl.deleteTexture(this.sceneTex)
      this.sceneTex = texture(gl, 0, gl.LINEAR, gl.CLAMP_TO_EDGE)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
    }
    this.built = this.tier
    for (const t of [this.fxT, this.lightT, this.warpT, ...this.mips]) this.drop(t)
    const k = Math.min(1, Math.sqrt(T.pixels / (w * h)))
    const fw = Math.max(16, Math.round(w * k))
    const fh = Math.max(16, Math.round(h * k))
    this.fxT = this.target(fw, fh)
    const lw = Math.max(8, Math.ceil(fw / T.low))
    const lh = Math.max(8, Math.ceil(fh / T.low))
    this.lightT = this.target(lw, lh)
    this.warpT = this.target(lw, lh)
    this.mips = []
    let mw = Math.max(8, fw >> 1)
    let mh = Math.max(8, fh >> 1)
    for (let i = 0; i < T.bloom && mw >= 4 && mh >= 4; i++) {
      this.mips.push(this.target(mw, mh))
      mw >>= 1
      mh >>= 1
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fxT.fb)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error('Incomplete framebuffer')
  }

  // ---------- scene ----------

  setup(biome: Biome, grade: string | undefined) {
    this.night = biome.moon || biome.stars || biome.id === 'volcanic'
    this.grade = parseGrade(grade)
    this.fieldDirty = true
    this.exposure = 1
  }

  touch(t: Terrain, changed: boolean) {
    if (t !== this.terrain) {
      this.terrain = t
      this.fieldDirty = true
      this.fieldAge = 99
    } else if (changed) this.fieldDirty = true
    this.fieldAge++
  }

  tank(i: number, x: number, y: number, scale: number) {
    const o = i * 4
    this.tanks[o] = x
    this.tanks[o + 1] = y - 10 * scale
    this.tanks[o + 2] = 19 * scale
    this.tanks[o + 3] = 13 * scale
  }

  /** Occupancy, outward normal and depth of the terrain at a quarter of its resolution. */
  private buildField() {
    const t = this.terrain
    if (!t) return
    const d = t.data
    const occ = this.occ
    for (let y = 0; y < FH; y++)
      for (let x = 0; x < FW; x++) {
        const i = y * CELL * W + x * CELL
        occ[y * FW + x] = ((d[i] !== EMPTY ? 1 : 0) + (d[i + 2] !== EMPTY ? 1 : 0) + (d[i + 2 * W] !== EMPTY ? 1 : 0) + (d[i + 2 * W + 2] !== EMPTY ? 1 : 0)) / 4
      }
    const b = this.blur
    b.set(occ)
    this.box(b, 3)
    this.box(b, 3)
    const dp = this.deep
    dp.set(b)
    this.box(dp, 8)
    this.box(dp, 8)
    const out = this.fieldBytes
    for (let y = 0; y < FH; y++) {
      const yu = Math.max(0, y - 2) * FW
      const yd = Math.min(FH - 1, y + 2) * FW
      for (let x = 0; x < FW; x++) {
        const i = y * FW + x
        const gx = b[y * FW + Math.max(0, x - 2)] - b[y * FW + Math.min(FW - 1, x + 2)]
        const gy = b[yu + x] - b[yd + x]
        const l = Math.hypot(gx, gy)
        const s = l > 1e-4 ? Math.min(1, l * 6) / l : 0
        out[i * 4] = occ[i] * 255
        out[i * 4 + 1] = (gx * s * 0.5 + 0.5) * 255
        out[i * 4 + 2] = (gy * s * 0.5 + 0.5) * 255
        out[i * 4 + 3] = clamp((dp[i] - 0.45) * 1.9, 0, 1) * 255
      }
    }
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.fieldTex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FW, FH, gl.RGBA, gl.UNSIGNED_BYTE, out)
    this.fieldDirty = false
    this.fieldAge = 0
  }

  private box(a: Float32Array, r: number) {
    const t = this.tmp
    const k = 1 / (r * 2 + 1)
    for (let y = 0; y < FH; y++) {
      const o = y * FW
      let s = 0
      for (let i = -r; i <= r; i++) s += a[o + clamp(i, 0, FW - 1)]
      for (let x = 0; x < FW; x++) {
        t[o + x] = s * k
        s += a[o + Math.min(FW - 1, x + r + 1)] - a[o + Math.max(0, x - r)]
      }
    }
    for (let x = 0; x < FW; x++) {
      let s = 0
      for (let i = -r; i <= r; i++) s += i < 0 ? 0 : t[i * FW + x]
      for (let y = 0; y < FH; y++) {
        a[y * FW + x] = s * k
        s += t[Math.min(FH - 1, y + r + 1) * FW + x] - (y - r < 0 ? 0 : t[(y - r) * FW + x])
      }
    }
  }

  // ---------- frame collection ----------

  /** Starts collecting a frame. `m` maps world units to device pixels. */
  begin(m: { a: number; e: number; f: number }) {
    if (this.atlasFull) {
      this.slots.clear()
      this.shelf = { x: 0, y: 0, h: 0 }
      this.atlasFull = false
    }
    this.view[0] = m.a
    this.view[1] = m.e
    this.view[2] = m.f
    this.n = this.nb = this.lampN = this.warpN = 0
    this.additive = false
    this.look = Look.Body
    this.gain = 1
    this.open = true
    this.clock += 1 / 60
  }

  /** Lets the 2D canvas show through while nothing is happening. */
  idle() {
    this.hide()
    this.exposure = 1
  }

  lamp(x: number, y: number, reach: number, color: string | RGB, power: number, z = 30) {
    if (!(power > 0.01) || !(reach > 1) || !Number.isFinite(x + y)) return
    const [s, ox, oy] = this.view
    const px = x * s + ox
    const py = y * s + oy
    const pr = reach * s
    if (px < -pr || py < -pr || px > this.scene.width + pr || py > this.scene.height + pr) return
    const c = typeof color === 'string' ? lampOf(color) : color
    // Nearby lights of one hue merge, so a swarm costs one light.
    for (let i = 0; i < this.lampN; i++) {
      const l = this.lamps[i]
      if (l.c === c && Math.abs(l.x - x) + Math.abs(l.y - y) < Math.min(l.reach, reach) * 0.3) {
        const tot = l.power + power
        l.x += ((x - l.x) * power) / tot
        l.y += ((y - l.y) * power) / tot
        l.reach = Math.max(l.reach, reach)
        l.power = Math.min(Math.max(l.power, power) + Math.min(l.power, power) * 0.3, 2.4)
        l.score = l.power * l.reach
        return
      }
    }
    if (this.lampN >= 96) return
    const l = (this.lamps[this.lampN] ??= { x: 0, y: 0, reach: 0, power: 0, c, z: 0, score: 0 })
    this.lampN++
    l.x = x
    l.y = y
    l.reach = reach
    l.power = power
    l.c = c
    l.z = z
    l.score = power * reach
  }

  private addWarp(kind: number, x: number, y: number, r: number, s: number, width: number, seed: number, stretch: number) {
    if (this.warpN >= TIERS[this.tier].warps || !(s > 0.05) || !(r > 1) || !Number.isFinite(x + y)) return
    const o = this.warpN++ * 4
    this.warpA[o] = x
    this.warpA[o + 1] = y
    this.warpA[o + 2] = r
    this.warpA[o + 3] = s
    this.warpB[o] = kind
    this.warpB[o + 1] = width
    this.warpB[o + 2] = seed
    this.warpB[o + 3] = stretch
  }

  shock(x: number, y: number, r: number, width: number, s: number) {
    this.addWarp(0, x, y, r, s, Math.max(4, width), 0, 1)
  }

  haze(x: number, y: number, r: number, s: number, stretch = 1.3) {
    this.addWarp(1, x, y, r, s, 0, (x * 0.0137) % 1, stretch)
  }

  swirl(x: number, y: number, r: number, s: number) {
    this.addWarp(2, x, y, r, s, 0, 0, 1)
  }

  private slot(img: HTMLCanvasElement): Slot | null {
    const hit = this.slots.get(img)
    if (hit) return hit
    const w = img.width
    const h = img.height
    if (!w || !h || w > 512 || h > 512 || this.atlasFull) return null
    const sh = this.shelf
    if (sh.x + w + PAD * 2 > ATLAS) {
      sh.x = 0
      sh.y += sh.h
      sh.h = 0
    }
    if (sh.y + h + PAD * 2 > ATLAS) {
      this.atlasFull = true
      return null
    }
    const x = sh.x + PAD
    const y = sh.y + PAD
    sh.x += w + PAD * 2
    sh.h = Math.max(sh.h, h + PAD * 2)
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.atlas)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, img)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    // Half a texel in, so filtering never reads a neighbour.
    const s = { u0: (x + 0.5) / ATLAS, v0: (y + 0.5) / ATLAS, u1: (x + w - 0.5) / ATLAS, v1: (y + h - 0.5) / ATLAS }
    this.slots.set(img, s)
    return s
  }

  private put(d: Float32Array, i: number, cx: number, cy: number, ax: number, ay: number, bx: number, by: number, s: Slot | null, mode: number, param: number, r: number, g: number, b: number, a: number, du = 0, dv = 0, mixv = 0, seed = 0) {
    const o = i * STRIDE
    d[o] = cx
    d[o + 1] = cy
    d[o + 2] = ax
    d[o + 3] = ay
    d[o + 4] = bx
    d[o + 5] = by
    d[o + 6] = s ? s.u0 : 0
    d[o + 7] = s ? s.v0 : 0
    d[o + 8] = s ? s.u1 : 1
    d[o + 9] = s ? s.v1 : 1
    d[o + 10] = mode
    d[o + 11] = param
    d[o + 12] = r
    d[o + 13] = g
    d[o + 14] = b
    d[o + 15] = a
    d[o + 16] = du
    d[o + 17] = dv
    d[o + 18] = mixv
    d[o + 19] = seed
  }

  /**
   * Draws a sprite in the rect (rx, ry, w, h) of a frame at (x, y) rotated by `ang`.
   * Returns false when the sprite cannot be held, so the caller draws it in 2D.
   */
  image(img: CanvasImageSource, x: number, y: number, ang: number, rx: number, ry: number, w: number, h: number, a: number, next?: HTMLCanvasElement, mixv = 0) {
    if (!(a > 0.004) || !(w > 0) || !(h > 0)) return true
    if (this.n >= MAX_SPRITES) return true
    const s = this.slot(img as HTMLCanvasElement)
    if (!s) return false
    const s2 = next && mixv > 0.02 ? this.slot(next) : null
    const co = ang ? Math.cos(ang) : 1
    const si = ang ? Math.sin(ang) : 0
    const hw = w / 2
    const hh = h / 2
    const lx = rx + hw
    const ly = ry + hh
    const mode = this.additive ? Look.Add : this.look
    const param = this.additive ? this.gain : mode === Look.Fire ? 0.3 : mode === Look.Emit ? 0.25 : 0
    this.put(this.data, this.n++, x + lx * co - ly * si, y + lx * si + ly * co, co * hw, si * hw, -si * hh, co * hh, s, mode, param, 1, 1, 1, Math.min(1, a), s2 ? s2.u0 - s.u0 : 0, s2 ? s2.v0 - s.v0 : 0, s2 ? mixv : 0)
    return true
  }

  /** A procedural quad centered at (x, y) with half extents along and across `ang`. */
  shape(mode: Look, x: number, y: number, hw: number, hh: number, ang: number, c: RGB, a: number, param = 1, age = 0, seed = 0, behind = false) {
    if (!(a > 0.004)) return
    const d = behind ? this.back : this.data
    const i = behind ? this.nb : this.n
    if (i * STRIDE >= d.length) return
    if (behind) this.nb++
    else this.n++
    const co = ang ? Math.cos(ang) : 1
    const si = ang ? Math.sin(ang) : 0
    this.put(d, i, x, y, co * hw, si * hw, -si * hh, co * hh, null, mode, param, c[0], c[1], c[2], a, 0, 0, age, seed)
  }

  /** Moves the shapes queued behind everything to just before what follows. */
  flushBehind() {
    const k = Math.min(this.nb, MAX_SPRITES - this.n)
    if (k > 0) {
      this.data.set(this.back.subarray(0, k * STRIDE), this.n * STRIDE)
      this.n += k
    }
    this.nb = 0
  }

  /** A straight stroke. `glow` above zero adds it as light. */
  line(x0: number, y0: number, x1: number, y1: number, width: number, c: RGB, a: number, glow = 0) {
    if (!(a > 0.004) || this.n >= MAX_SPRITES) return
    let dx = (x1 - x0) / 2
    let dy = (y1 - y0) / 2
    const l = Math.hypot(dx, dy)
    const hw = Math.max(width * 0.7, 0.6 / this.view[0])
    if (l < 1e-3) {
      dx = hw
      dy = 0
    } else {
      dx += (dx / l) * hw * 0.5
      dy += (dy / l) * hw * 0.5
    }
    const L = Math.hypot(dx, dy)
    this.put(this.data, this.n++, (x0 + x1) / 2, (y0 + y1) / 2, dx, dy, (-dy / L) * hw, (dx / L) * hw, null, Look.Line, glow, c[0], c[1], c[2], Math.min(1, a))
  }

  /** A streak whose bright head is at (x, y), trailing back along (tx, ty). */
  streak(x: number, y: number, tx: number, ty: number, width: number, c: RGB, a: number, gain = 1.6) {
    if (!(a > 0.004) || this.n >= MAX_SPRITES) return
    let dx = -tx / 2
    let dy = -ty / 2
    let l = Math.hypot(dx, dy)
    const hw = Math.max(width, 0.8 / this.view[0])
    if (l < hw) {
      if (l < 1e-4) {
        dx = 1
        dy = 0
        l = 1
      }
      dx *= hw / l
      dy *= hw / l
      l = hw
    }
    // Extend past the head so the bright core sits on the point.
    const ex = dx * 1.15
    const ey = dy * 1.15
    this.put(this.data, this.n++, x - dx + dx * 0.15, y - dy + dy * 0.15, ex, ey, (-dy / l) * hw, (dx / l) * hw, null, Look.Streak, gain, c[0], c[1], c[2], a)
  }

  // ---------- rendering ----------

  private bind(t: Target | null) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null)
    gl.viewport(0, 0, t ? t.w : this.canvas.width, t ? t.h : this.canvas.height)
  }

  private tex(unit: number, t: WebGLTexture) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit)
    this.gl.bindTexture(this.gl.TEXTURE_2D, t)
  }

  private pass() {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3)
  }

  /** Renders the collected frame over the finished 2D scene. */
  end(motion: boolean, elapsed = 1) {
    if (!this.open) return
    this.open = false
    if (!this.alive) return this.hide()
    try {
      this.render(motion, elapsed)
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err))
    }
  }

  private render(motion: boolean, elapsed: number) {
    const gl = this.gl
    this.flushBehind()
    this.fit()
    const T = TIERS[this.tier]
    if (this.fieldDirty && (this.fieldAge > 3 || !this.shown)) this.buildField()

    // Strongest lights first.
    const live = this.lamps.slice(0, this.lampN)
    if (live.length > T.lights) live.sort((a, b) => b.score - a.score)
    const count = Math.min(live.length, T.lights)
    let total = 0
    for (let i = 0; i < count; i++) total += live[i].power
    const crowd = total > 3 ? 3 / total + (1 - 3 / total) * 0.25 : 1
    for (let i = 0; i < count; i++) {
      const l = live[i]
      const o = i * 4
      this.lampA[o] = l.x
      this.lampA[o + 1] = l.y
      this.lampA[o + 2] = l.reach
      this.lampA[o + 3] = l.power * crowd
      this.lampB[o] = l.c[0]
      this.lampB[o + 1] = l.c[1]
      this.lampB[o + 2] = l.c[2]
      this.lampB[o + 3] = l.z
    }
    // The eye adapts a little to a big flash, which lets its light read in daylight.
    const want = 1 - Math.min(this.night ? 0.05 : 0.07, Math.max(0, total - 0.8) * 0.05)
    this.exposure += (want - this.exposure) * (want < this.exposure ? 0.35 : 0.08)

    const [s, ox, oy] = this.view
    const shade = this.hdr ? 1 : 0.5
    const enc = this.hdr ? 0 : 1
    const setView = (p: Pass) => {
      p.v4('uView', s, s, ox, oy)
      p.v2('uSize', this.sw, this.sh)
    }
    const setLamps = (p: Pass) => {
      p.i('uLights', count)
      if (count) {
        gl.uniform4fv(p.at('uLight'), this.lampA)
        gl.uniform4fv(p.at('uLightCol'), this.lampB)
      }
    }

    this.tex(0, this.sceneTex)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.scene)

    gl.disable(gl.BLEND)
    gl.bindVertexArray(this.full)

    this.bind(this.lightT)
    if (count) {
      const p = this.light.use()
      setView(p)
      setLamps(p)
      p.v2('uWorld', W, H)
      gl.uniform4fv(p.at('uTank'), this.tanks)
      p.f('uShade', shade)
      p.i('uSteps', T.steps)
      this.tex(0, this.fieldTex)
      this.pass()
    } else {
      gl.clearColor(0, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }

    this.bind(this.warpT)
    const warps = motion ? this.warpN : 0
    if (warps) {
      const p = this.warp.use()
      setView(p)
      p.f('uTime', this.clock % 1000)
      p.i('uWarps', warps)
      p.f('uEncode', enc)
      gl.uniform4fv(p.at('uWarp'), this.warpA)
      gl.uniform4fv(p.at('uWarpB'), this.warpB)
      this.tex(0, this.noise)
      this.pass()
    } else {
      gl.clearColor(enc * 0.5, enc * 0.5, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }

    const fx = this.fxT!
    this.bind(fx)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    if (this.n) {
      const p = this.sprite.use()
      setView(p)
      setLamps(p)
      p.f('uLightGain', this.night ? 0.8 : 0.5)
      p.f('uHdr', this.hdr ? 1 : 0.3)
      this.tex(0, this.atlas)
      this.tex(1, this.noise)
      gl.bindVertexArray(this.vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.n * STRIDE)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n)
      gl.bindVertexArray(this.full)
    }

    gl.disable(gl.BLEND)
    const mips = this.mips
    if (this.n) {
      let p = this.bright.use()
      this.bind(mips[0])
      this.tex(0, fx.tex)
      p.v2('uTexel', 1 / fx.w, 1 / fx.h)
      p.f('uThreshold', this.hdr ? 0.6 : 0.45)
      this.pass()
      p = this.down.use()
      for (let i = 1; i < mips.length; i++) {
        this.bind(mips[i])
        this.tex(0, mips[i - 1].tex)
        p.v2('uTexel', 1 / mips[i - 1].w, 1 / mips[i - 1].h)
        this.pass()
      }
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE)
      p = this.up.use()
      p.f('uGain', 0.85)
      for (let i = mips.length - 1; i > 0; i--) {
        this.bind(mips[i - 1])
        this.tex(0, mips[i].tex)
        p.v2('uTexel', 0.5 / mips[i].w, 0.5 / mips[i].h)
        this.pass()
      }
      gl.disable(gl.BLEND)
    }

    this.bind(null)
    const c = this.compose.use()
    this.tex(0, this.sceneTex)
    this.tex(1, fx.tex)
    this.tex(2, this.lightT!.tex)
    this.tex(3, mips[0].tex)
    this.tex(4, this.warpT!.tex)
    c.v2('uWarpScale', s / this.sw, -s / this.sh)
    c.f('uEncode', enc)
    c.f('uChroma', warps ? T.chroma : 0)
    c.f('uBloomGain', this.n ? (this.night ? 0.26 : 0.16) * (this.hdr ? 1 : 1.5) : 0)
    c.f('uShade', shade)
    if (this.night) c.v4('uLook', 2.6, 0.1, this.exposure, T.relief)
    else c.v4('uLook', 1.3, 0.1, this.exposure, T.relief)
    c.v2('uTexel', 1 / this.sw, 1 / this.sh)
    const g = this.grade.s
    c.v4('uGrade0', g[0][0], g[0][1], g[0][2], g[0][3])
    c.v4('uGrade1', g[1][0], g[1][1], g[1][2], g[1][3])
    c.v4('uGrade2', g[2][0], g[2][1], g[2][2], g[2][3])
    c.f('uGradeMid', this.grade.mid)
    this.pass()
    gl.bindVertexArray(null)
    for (let i = 1; i < 5; i++) {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, null)
    }
    gl.activeTexture(gl.TEXTURE0)

    // Reading errors stalls the pipeline, so only the first frames are checked.
    if (this.checked < 2) {
      this.checked++
      const err = gl.getError()
      if (err !== gl.NO_ERROR && !gl.isContextLost()) throw new Error(`WebGL2 error ${err}`)
    }
    if (gl.isContextLost()) return this.hide()
    if (!this.shown) {
      this.canvas.style.visibility = ''
      this.shown = true
    }
    this.govern(elapsed)
  }

  /** Steps quality down when frames with effects keep running long. */
  private govern(elapsed: number) {
    const now = performance.now()
    const ms = now - this.last
    const had = this.last > 0
    this.last = now
    // Frames held back on purpose for slow motion say nothing about the device.
    if (pinned || !had || ms > 250 || ms > elapsed * (1000 / 60) * 1.4 + 4) return
    this.seen++
    this.spent += ms
    if (ms > 24) this.slow++
    if (this.seen < 75) return
    const avg = this.spent / this.seen
    const bad = avg > 22 && this.slow > this.seen * 0.4
    this.seen = this.spent = this.slow = 0
    if (!bad) {
      this.strikes = 0
      return
    }
    if (this.tier < TIERS.length - 1) sessionTier = ++this.tier
    else if (avg > 45 && ++this.strikes >= 2) this.fail('Too slow for GPU effects')
  }

  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.onLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored)
    this.dead ||= 'disposed'
    this.open = false
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
    this.canvas.remove()
    this.canvas.width = this.canvas.height = 1
    this.slots.clear()
  }
}
