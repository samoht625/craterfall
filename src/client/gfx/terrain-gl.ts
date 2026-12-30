import { clamp } from '../../shared/math'
import { EMPTY, H, SCORCH, SOIL, W, worldRect } from '../../shared/terrain'
import { GEOLOGY, hash, hex, type Biome, type BiomeId, type RGB } from './biome'
import { LIGHT_FRAG, sculptFrag } from './geology-shader'
import { QUAD_VERT, grainBytes, isSoftware, noiseBytes, program, quad, texture } from './gl'
import { TERRAIN_FRAG } from './terrain-shader'

const FINE = 8
const COARSE = 16
/** Reach of the filters applied to the occupancy grid. */
const REACH = 22
const EXT = 40

const v3 = (c: RGB) => [c[0] / 255, c[1] / 255, c[2] / 255]
const lerp = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** Exposure and how much light survives deep underground, per biome. */
const EXPOSURE: Record<BiomeId, [number, number]> = {
  highland: [1.12, 0.6],
  mesa: [1.02, 0.6],
  twilight: [1.05, 0.58],
  arctic: [1.0, 0.72],
  volcanic: [1.35, 0.6],
  tropical: [1.08, 0.7],
  sakura: [1.1, 0.6],
  ruins: [1.0, 0.62],
  autumn: [1.05, 0.6],
  alien: [1.15, 0.62],
  antarctica: [1.0, 0.72],
  hawaii: [1.3, 0.62],
  redwoods: [1.1, 0.6],
  sanfrancisco: [1.08, 0.6],
}

/** Separable box blur in place. */
function blur(src: Float32Array, tmp: Float32Array, w: number, h: number, r: number) {
  const k = 1 / (2 * r + 1)
  for (let y = 0; y < h; y++) {
    const row = y * w
    const first = src[row]
    const last = src[row + w - 1]
    let acc = first * (r + 1)
    for (let i = 1; i <= r; i++) acc += i < w ? src[row + i] : last
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc * k
      const add = x + r + 1
      const sub = x - r
      acc += (add < w ? src[row + add] : last) - (sub > 0 ? src[row + sub] : first)
    }
  }
  // Column sums for a cache-friendly vertical pass.
  const acc = sums.length >= w ? sums : (sums = new Float64Array(w))
  for (let x = 0; x < w; x++) {
    let a = tmp[x] * (r + 1)
    for (let i = 1; i <= r; i++) a += tmp[(i < h ? i : h - 1) * w + x]
    acc[x] = a
  }
  for (let y = 0; y < h; y++) {
    const row = y * w
    const add = (y + r + 1 < h ? y + r + 1 : h - 1) * w
    const sub = (y - r > 0 ? y - r : 0) * w
    for (let x = 0; x < w; x++) {
      const a = acc[x]
      src[row + x] = a * k
      acc[x] = a + tmp[add + x] - tmp[sub + x]
    }
  }
}
let sums = new Float64Array(0)

/** Signed chamfer distance in world units, positive inside solids. */
function signedDistance(mask: Uint8Array, w: number, h: number, out: Float32Array, max: number) {
  const n = w * h
  out.fill(max, 0, n)
  for (let y = 1; y < h - 1; y++) {
    const row = y * w
    for (let x = 1; x < w - 1; x++) {
      const i = row + x
      const m = mask[i]
      if (mask[i - 1] !== m || mask[i + 1] !== m || mask[i - w] !== m || mask[i + w] !== m) out[i] = 0.5
    }
  }
  const D = 1.4142
  for (let y = 1; y < h - 1; y++) {
    let i = y * w + 1
    for (let x = 1; x < w - 1; x++, i++) {
      let v = out[i]
      let t = out[i - 1] + 1
      if (t < v) v = t
      t = out[i - w] + 1
      if (t < v) v = t
      t = out[i - w - 1] + D
      if (t < v) v = t
      t = out[i - w + 1] + D
      if (t < v) v = t
      out[i] = v
    }
  }
  for (let y = h - 2; y > 0; y--) {
    let i = y * w + w - 2
    for (let x = w - 2; x > 0; x--, i--) {
      let v = out[i]
      let t = out[i + 1] + 1
      if (t < v) v = t
      t = out[i + w] + 1
      if (t < v) v = t
      t = out[i + w + 1] + D
      if (t < v) v = t
      t = out[i + w - 1] + D
      if (t < v) v = t
      out[i] = v
    }
  }
  for (let i = 0; i < n; i++) if (mask[i] === 0) out[i] = -out[i]
}

const byte = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : v * 255 + 0.5)

interface Scratch {
  n: number
  mask: Uint8Array
  sd: Float32Array
  tmp: Float32Array
  dist: Float32Array
  scorch: Float32Array
  loose: Float32Array
  solid: Float32Array
  fine: Float32Array
}

export interface Columns {
  x0: number
  count: number
  /** Interleaved (surface, bedding, crust, wall) per column. */
  data: Float32Array
}

export class GpuTerrain {
  readonly canvas: HTMLCanvasElement
  private gl: WebGL2RenderingContext
  private prog!: WebGLProgram
  private uni = new Map<string, WebGLUniformLocation | null>()
  private tex: WebGLTexture[] = []
  private field = new Uint8Array(W * H * 4)
  private mat = new Uint8Array(W * H)
  private origin: Float32Array = new Float32Array(W)
  private corr = new Float32Array(W * H)
  private corrC = new Float32Array(W * H)
  private extTop = new Float32Array(W + EXT * 2)
  private scratch: Scratch = { n: 0, mask: new Uint8Array(0), sd: new Float32Array(0), tmp: new Float32Array(0), dist: new Float32Array(0), scorch: new Float32Array(0), loose: new Float32Array(0), solid: new Float32Array(0), fine: new Float32Array(0) }
  private pristineTop: Int16Array = new Int16Array(W)
  private cols!: Columns
  private biome!: Biome
  private light = -1
  private seed = 0
  private rev = 0
  private last = ''
  private topRow = 0
  private fresh = true
  lost = false
  lostAt = 0
  failReason = ''
  private scenic = false
  private uploads = 0
  private patch = new Uint8Array(0)
  private maxSide = 2048
  /** Fraction of the target resolution the drawing buffer uses. */
  private scale = 1
  private disposed = false
  private size = ''
  /** World rectangles whose shading changed since the buffer was last drawn. */
  private dirty: [number, number, number, number][] = []
  private full = true
  private view = ''
  private colSnap = new Float32Array(0)
  private shadedTop = 0

  private vao!: WebGLVertexArrayObject
  private bakeProgs = new Map<number, WebGLProgram>()
  private software = false

  private constructor(cv: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = cv
    this.gl = gl
    this.canvas.addEventListener('webglcontextlost', (e) => {
      if (this.disposed) return
      e.preventDefault()
      this.markLost()
    })
    this.canvas.addEventListener('webglcontextrestored', () => {
      if (this.disposed) return
      try {
        this.init()
        this.lost = false
        if (this.biome) {
          this.uploadStatic()
          this.uploadField(0, 0, W - 1, H - 1)
          this.uploadCols()
        }
        this.check()
      } catch (err) {
        console.warn('Terrain shader could not be restored', err)
        this.failReason = String(err)
        this.markLost()
      }
      this.last = ''
    })
    this.init()
  }

  private markLost() {
    if (!this.lost) this.lostAt = performance.now()
    this.lost = true
    this.last = ''
  }

  /** Why the most recent create() returned null. */
  static reason = ''

  static create(): GpuTerrain | null {
    GpuTerrain.reason = ''
    if (new URLSearchParams(location.search).get('gfx') === 'raster') {
      GpuTerrain.reason = 'Raster forced by ?gfx=raster'
      return null
    }
    const cv = document.createElement('canvas')
    cv.width = 16
    cv.height = 16
    let gl: WebGL2RenderingContext | null = null
    try {
      gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, failIfMajorPerformanceCaveat: false, powerPreference: 'default' })
    } catch (err) {
      GpuTerrain.reason = String(err)
    }
    if (!gl) {
      GpuTerrain.reason ||= 'WebGL2 context unavailable'
      return null
    }
    try {
      if (gl.isContextLost()) throw new Error('WebGL2 context lost at creation')
      const g = new GpuTerrain(cv, gl)
      g.check()
      return g
    } catch (err) {
      GpuTerrain.reason = err instanceof Error ? err.message : String(err)
      console.warn('Terrain shader unavailable', err)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      cv.width = cv.height = 1
      return null
    }
  }

  status() {
    const gl = this.gl
    const info = this.lost ? null : gl.getExtension('WEBGL_debug_renderer_info')
    return {
      buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      bufferScale: this.scale,
      maxTextureSize: this.maxSide,
      gpu: this.lost ? '' : String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    }
  }

  private init() {
    const gl = this.gl
    const p = program(gl, QUAD_VERT, TERRAIN_FRAG)
    this.prog = p
    this.bakeProgs.clear()
    this.software = isSoftware(gl)
    this.uni.clear()
    gl.useProgram(p)
    this.vao = quad(gl)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    const vp = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array
    this.maxSide = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), vp[0], vp[1])
    if (this.maxSide < 2048) throw new Error(`GPU texture limit ${this.maxSide} too small`)

    const make = (unit: number, name: string, filter: number, wrap: number) => {
      gl.uniform1i(this.u(name), unit)
      return texture(gl, unit, filter, wrap)
    }
    const baked = make(5, 'uBaked', gl.LINEAR, gl.MIRRORED_REPEAT)
    this.tex = [
      make(0, 'uField', gl.LINEAR, gl.CLAMP_TO_EDGE),
      make(1, 'uMat', gl.NEAREST, gl.CLAMP_TO_EDGE),
      make(2, 'uCols', gl.NEAREST, gl.CLAMP_TO_EDGE),
      make(3, 'uNoise', gl.LINEAR, gl.REPEAT),
      make(4, 'uGrain', gl.NEAREST, gl.REPEAT),
      baked,
    ]
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, grainBytes())
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, this.tex[3])
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseBytes())
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex[0])
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.tex[1])
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, W, H)
  }

  /** Throws when the GPU rejected an upload, so the caller can fall back. */
  private check() {
    const err = this.gl.getError()
    if (err !== this.gl.NO_ERROR && !this.gl.isContextLost()) throw new Error(`WebGL error ${err}`)
  }

  private u(name: string) {
    let l = this.uni.get(name)
    if (l === undefined) {
      l = this.gl.getUniformLocation(this.prog, name)
      this.uni.set(name, l)
    }
    return l
  }

  setup(biome: Biome, light: number, seed: number, origin: Float32Array, pristineTop: Int16Array, cols: Columns, ext: (x: number) => number, scenic = false) {
    this.scenic = scenic
    this.biome = biome
    this.light = light
    this.seed = seed
    this.origin = origin
    this.pristineTop = pristineTop
    this.cols = cols
    for (let x = -EXT; x < 0; x++) this.extTop[x + EXT] = ext(x)
    for (let x = W; x < W + EXT; x++) this.extTop[x + EXT] = ext(x)
    this.buildCorrection()
    this.fresh = true
    if (!this.lost) {
      this.uploadStatic()
      this.check()
    }
    this.rev++
    this.full = true
    this.fieldFull = true
  }

  private setLook(u: (name: string) => WebGLUniformLocation | null) {
    const gl = this.gl
    const b = this.biome
    gl.uniform1f(u('uLight'), this.light)
    gl.uniform1f(u('uSeed'), (this.seed % 997) + hash(this.seed, 1, 2))
    const style = { grass: 0, sand: 1, snow: 2, moss: 3, rock: 4 }[b.dressing]
    gl.uniform1i(u('uStyle'), style)
    gl.uniform1i(u('uGeo'), GEOLOGY.indexOf(b.geology))
    gl.uniform1f(u('uEmit'), b.emit)
    const f32 = (cols: RGB[]) => new Float32Array(cols.flatMap(v3))
    gl.uniform3fv(u('uCrust'), f32([b.crustLight, b.crust, b.crustDark]))
    const s = b.soil
    gl.uniform3fv(u('uSoil'), f32([s[0], s[1], s[2], s[3], lerp(s[2], b.stone, 0.3)]))
    gl.uniform3fv(u('uRock'), f32([b.rock]))
    gl.uniform3fv(u('uDeep'), f32([b.deep]))
    gl.uniform3fv(u('uStone'), f32([b.stone]))
    gl.uniform3fv(u('uFleck'), f32([b.fleck]))
    gl.uniform3fv(u('uDirt'), f32([b.dirt]))
    gl.uniform3fv(u('uSun'), f32([hex(b.glow)]))
    gl.uniform3fv(u('uSky'), f32([hex(b.sky[1])]))
    gl.uniform2f(u('uColRange'), this.cols.x0, this.cols.count)
  }

  private uploadStatic() {
    const gl = this.gl
    gl.useProgram(this.prog)
    this.setLook((n) => this.u(n))
    gl.uniform1i(this.u('uScenic'), this.scenic ? 1 : 0)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.tex[2])
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.cols.count, 1, 0, gl.RGBA, gl.FLOAT, this.cols.data)
    this.colSnap = this.cols.data.slice()
    this.bake()
    this.full = true
    this.fieldFull = true
  }

  /**
   * Sculpts and lights the cross-section once per match. Everything that never changes
   * lives in this image, so re-shading a crater costs a single lookup per pixel.
   */
  private bake() {
    const gl = this.gl
    const b = this.biome
    const geo = GEOLOGY.indexOf(b.geology)
    const prog = (key: number, src: () => string) => {
      let p = this.bakeProgs.get(key)
      if (!p) this.bakeProgs.set(key, (p = program(gl, QUAD_VERT, src())))
      return p
    }
    const sculpt = prog(geo, () => sculptFrag(geo))
    const light = prog(-1, () => LIGHT_FRAG)
    const pad = this.scenic ? 240 : 0
    const x0 = -pad
    const ww = W + pad * 2
    let top = H
    for (let x = x0; x < W + pad; x++) top = Math.min(top, this.cols.data[(x - this.cols.x0) * 4])
    const y0 = Math.max(0, Math.floor(top) - 8)
    const wh = (this.scenic ? H + 120 : H) - y0
    const budget = this.software ? 1_200_000 : this.scenic ? 1_800_000 : 2_400_000
    const k = Math.min(3, Math.sqrt(budget / (ww * wh)), this.maxSide / ww)
    const tw = Math.ceil(ww * k)
    const th = Math.ceil(wh * k)

    const target = (unit: number) => {
      const t = texture(gl, unit, gl.NEAREST, gl.CLAMP_TO_EDGE)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, tw, th)
      return t
    }
    const albedo = target(6)
    const relief = target(7)
    gl.deleteTexture(this.tex[5])
    this.tex[5] = texture(gl, 5, gl.LINEAR, gl.MIRRORED_REPEAT)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, tw, th)
    const fb = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.disable(gl.SCISSOR_TEST)
    gl.viewport(0, 0, tw, th)
    gl.bindVertexArray(this.vao)
    const use = (p: WebGLProgram) => {
      gl.useProgram(p)
      const u = (n: string) => gl.getUniformLocation(p, n)
      this.setLook(u)
      gl.uniform1i(u('uCols'), 2)
      gl.uniform1i(u('uNoise'), 3)
      gl.uniform1i(u('uGrain'), 4)
      gl.uniform3f(u('uBake'), x0, y0, k)
      return u
    }
    // Drawn in bands so no single draw runs long on a slow GPU.
    const pass = () => {
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error('Terrain bake target incomplete')
      gl.enable(gl.SCISSOR_TEST)
      for (let y = 0; y < th; y += 256) {
        gl.scissor(0, y, tw, Math.min(256, th - y))
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      gl.disable(gl.SCISSOR_TEST)
    }
    // The baking passes read smoothed grain; the runtime shader wants it crisp.
    const grain = (f: number) => {
      gl.activeTexture(gl.TEXTURE4)
      gl.bindTexture(gl.TEXTURE_2D, this.tex[4])
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f)
    }
    try {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, albedo, 0)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, relief, 0)
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
      grain(gl.LINEAR)
      use(sculpt)
      pass()
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, null, 0)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex[5], 0)
      gl.drawBuffers([gl.COLOR_ATTACHMENT0])
      const u = use(light)
      gl.uniform1i(u('uAlbedo'), 6)
      gl.uniform1i(u('uRelief'), 7)
      gl.uniform2i(u('uSize'), tw, th)
      const sky = hex(b.sky[1])
      const peak = Math.max(sky[0], sky[1], sky[2], 1)
      gl.uniform3f(u('uShade'), sky[0] / peak, sky[1] / peak, sky[2] / peak)
      const [exposure, falloff] = EXPOSURE[b.id]
      gl.uniform1f(u('uExposure'), exposure)
      gl.uniform1f(u('uFalloff'), falloff)
      pass()
    } finally {
      grain(gl.NEAREST)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.deleteFramebuffer(fb)
      gl.deleteTexture(albedo)
      gl.deleteTexture(relief)
      gl.useProgram(this.prog)
    }
    gl.uniform4f(this.u('uBakeRect'), x0, y0, tw / k, th / k)
  }

  /** Marks a world rectangle for re-shading, padded by how far the shader samples. */
  private mark(x0: number, y0: number, x1: number, y1: number) {
    if (this.field2d && !this.fieldFull) {
      if (this.fieldDirty.length >= 8) {
        const q = this.fieldDirty[0]
        q[0] = Math.min(q[0], x0)
        q[1] = Math.min(q[1], y0)
        q[2] = Math.max(q[2], x1)
        q[3] = Math.max(q[3], y1)
      } else this.fieldDirty.push([x0, y0, x1, y1])
    }
    if (this.full) return
    // Past the edges the shader repeats the border texels.
    const r: [number, number, number, number] = [x0 <= 0 ? -1e5 : x0, y0 <= 0 ? -1e5 : y0, x1 >= W - 1 ? 1e5 : x1, y1 >= H - 1 ? 1e5 : y1]
    for (const q of this.dirty) {
      if (r[0] <= q[2] + 8 && r[2] >= q[0] - 8 && r[1] <= q[3] + 8 && r[3] >= q[1] - 8) {
        q[0] = Math.min(q[0], r[0])
        q[1] = Math.min(q[1], r[1])
        q[2] = Math.max(q[2], r[2])
        q[3] = Math.max(q[3], r[3])
        return
      }
    }
    if (this.dirty.length >= 6) {
      const q = this.dirty[0]
      q[0] = Math.min(q[0], r[0])
      q[1] = Math.min(q[1], r[1])
      q[2] = Math.max(q[2], r[2])
      q[3] = Math.max(q[3], r[3])
      return
    }
    this.dirty.push(r)
  }

  uploadCols() {
    const d = this.cols.data
    const snap = this.colSnap
    if (snap.length !== d.length) this.full = true
    // The world image needs the same column changes even when the screen image is due a full redraw.
    const screenFull = this.full
    if (screenFull && this.field2d && !this.fieldFull && snap.length === d.length) this.full = false
    if (!this.full) {
      let any = false
      const count = this.cols.count
      const ox = this.cols.x0
      // Columns are grouped into runs so a change re-shades only the rows it can reach.
      let i = 0
      while (i < count) {
        const o = i * 4
        if (d[o] === snap[o] && d[o + 1] === snap[o + 1] && d[o + 2] === snap[o + 2] && d[o + 3] === snap[o + 3]) {
          i++
          continue
        }
        any = true
        const a = i
        let crust = false
        let wall = false
        let top = Infinity
        let low = -Infinity
        let wallTop = Infinity
        let gap = 0
        let b = i
        while (i < count && gap < 12) {
          const q = i * 4
          if (d[q] !== snap[q] || d[q + 1] !== snap[q + 1]) {
            this.full = true
            break
          }
          const cb = d[q + 2] !== snap[q + 2]
          const ca = d[q + 3] !== snap[q + 3]
          if (cb || ca) {
            gap = 0
            b = i
            if (cb) crust = true
            if (ca) {
              wall = true
              wallTop = Math.min(wallTop, d[q + 3], snap[q + 3])
            }
            snap[q + 2] = d[q + 2]
            snap[q + 3] = d[q + 3]
          } else gap++
          i++
        }
        if (this.full) break
        const l = Math.max(0, a - 11)
        const r = Math.min(count - 1, b + 11)
        let steep = 1
        for (let j = l; j <= r; j++) {
          const t = d[j * 4]
          if (t < top) top = t
          if (t > low) low = t
          const sl = Math.abs(d[Math.min(count - 1, j + 2) * 4] - d[Math.max(0, j - 2) * 4]) / 4
          steep = Math.max(steep, Math.sqrt(1 + sl * sl))
        }
        let y0 = Infinity
        let y1 = -Infinity
        if (crust) {
          y0 = top - 6 * steep - 2
          y1 = low + 36 * steep + 2
        }
        if (wall) {
          // The back wall only shows where the ground in front of it is open.
          const wa = Math.max(0, l + ox)
          const wb = Math.min(W - 1, r + ox)
          let deep = -1
          for (let y = H - 1; y >= 0 && deep < 0; y--) {
            const row = y * W
            for (let x = wa; x <= wb; x++) {
              if (this.field[(row + x) * 4] < 200) {
                deep = y
                break
              }
            }
          }
          if (deep >= 0) {
            y0 = Math.min(y0, Math.max(top, wallTop) - 3)
            y1 = Math.max(y1, deep + 3)
          }
        }
        if (y1 > y0) {
          this.mark(l + ox, y0, r + ox, y1)
        }
      }
      if (this.full) {
        snap.set(d)
        this.fieldFull = true
      } else if (!any) {
        this.full = screenFull
        return
      }
      if (screenFull) this.full = true
    } else if (snap.length === d.length) snap.set(d)
    this.rev++
    if (this.lost) return
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.tex[2])
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.cols.count, 1, gl.RGBA, gl.FLOAT, this.cols.data)
  }

  /** Refresh the fields around cells that changed inside a dirty world rectangle. */
  update(src: Uint8Array, x0: number, y0: number, x1: number, y1: number) {
    if (src.length !== W * H) throw new RangeError('Unexpected terrain size')
    if (this.fresh) {
      this.fresh = false
      this.refresh(src, 0, 0, W - 1, H - 1)
      return
    }
    const r = worldRect(x0, y0, x1, y1)
    if (!r) return
    ;({ x0, y0, x1, y1 } = r)
    // Find runs of tiles that really changed, since one dirty rect can span the field.
    const T = 32
    const tx0 = Math.floor(x0 / T)
    const tx1 = Math.floor(x1 / T)
    const ty0 = Math.floor(y0 / T)
    const ty1 = Math.floor(y1 / T)
    let rects: [number, number, number, number][] = []
    let area = 0
    for (let ty = ty0; ty <= ty1; ty++) {
      let start = -1
      for (let tx = tx0; tx <= tx1 + 1; tx++) {
        let hit = false
        if (tx <= tx1) {
          const ya = Math.max(y0, ty * T)
          const yb = Math.min(y1, ty * T + T - 1)
          const xa = Math.max(x0, tx * T)
          const xb = Math.min(x1, tx * T + T - 1)
          scan: for (let y = ya; y <= yb; y++)
            for (let x = xa, o = y * W + xa; x <= xb; x++, o++)
              if (src[o] !== this.mat[o]) {
                hit = true
                break scan
              }
        }
        if (hit && start < 0) start = tx
        else if (!hit && start >= 0) {
          const r: [number, number, number, number] = [start * T, ty * T, Math.min(W - 1, tx * T - 1), Math.min(H - 1, ty * T + T - 1)]
          const above = rects.find((q) => q[0] === r[0] && q[2] === r[2] && q[3] === r[1] - 1)
          if (above) above[3] = r[3]
          else rects.push(r)
          area += (r[2] - r[0] + 2 * REACH) * (T + 2 * REACH)
          start = -1
        }
      }
    }
    if ((x1 - x0 + 2 * REACH) * (y1 - y0 + 2 * REACH) <= area) rects = rects.length ? [[x0, y0, x1, y1]] : rects
    for (const [a, b, c, d] of rects) this.refresh(src, a, b, c, d)
  }

  private refresh(src: Uint8Array, x0: number, y0: number, x1: number, y1: number) {
    const ox0 = Math.max(0, x0 - REACH)
    const oy0 = Math.max(0, y0 - REACH)
    const ox1 = Math.min(W - 1, x1 + REACH)
    const oy1 = Math.min(H - 1, y1 + REACH)
    const R = REACH + 2
    const sx0 = ox0 - R
    const sy0 = oy0 - R
    const sw = ox1 - ox0 + 1 + 2 * R
    const sh = oy1 - oy0 + 1 + 2 * R
    const n = sw * sh
    if (this.scratch.n < n) {
      const buf = () => new Float32Array(n)
      this.scratch = { n, mask: new Uint8Array(n), sd: buf(), tmp: buf(), dist: buf(), scorch: buf(), loose: buf(), solid: buf(), fine: buf() }
    }
    const { mask, sd, tmp, dist, scorch, loose, solid, fine } = this.scratch
    let anyScorch = false
    let anyLoose = false
    let anyDist = false
    const top = this.pristineTop

    for (let y = 0; y < sh; y++) {
      const wy = sy0 + y
      const row = y * sw
      for (let x = 0; x < sw; x++) {
        const wx = sx0 + x
        const i = row + x
        let s: number
        dist[i] = 0
        scorch[i] = 0
        loose[i] = 0
        if (wy >= H) s = 1
        else if (wy < 0) s = 0
        else if (this.scenic && (wx < 0 || wx >= W)) s = wy + 0.5 >= this.extTop[wx + EXT] ? 1 : 0
        else {
          // Past the sides, the edge column stands in so edge craters filter cleanly.
          const sx = wx < 0 ? 0 : wx >= W ? W - 1 : wx
          const v = src[wy * W + sx]
          s = v === EMPTY ? 0 : 1
          if (s !== (wy >= top[sx] ? 1 : 0)) {
            dist[i] = 1
            anyDist = true
          }
          if (v > SOIL) {
            if (v === SCORCH) {
              scorch[i] = 1
              anyScorch = true
            } else {
              loose[i] = 1
              anyLoose = true
            }
          }
        }
        mask[i] = s
        solid[i] = s
      }
    }
    signedDistance(mask, sw, sh, sd, COARSE + 4)
    for (let i = 0; i < n; i++) {
      const v = sd[i]
      fine[i] = v > 5 ? 5 : v < -5 ? -5 : v
    }
    blur(fine, tmp, sw, sh, 1)
    blur(fine, tmp, sw, sh, 1)
    blur(sd, tmp, sw, sh, 2)
    blur(sd, tmp, sw, sh, 2)
    if (anyDist) {
      blur(dist, tmp, sw, sh, 3)
      blur(dist, tmp, sw, sh, 2)
    }
    if (anyScorch) {
      blur(scorch, tmp, sw, sh, 4)
      blur(scorch, tmp, sw, sh, 3)
    }
    if (anyLoose) {
      blur(loose, tmp, sw, sh, 1)
      blur(solid, tmp, sw, sh, 1)
      // Normalise by coverage so the silhouette of a pile keeps its material.
      tmp.fill(0, 0, n)
      for (let i = 0; i < n; i++) {
        const sv = solid[i]
        tmp[i] = sv > 0.01 ? loose[i] / sv : -1
      }
      for (let pass = 0; pass < 2; pass++) {
        const from = pass ? loose : tmp
        const to = pass ? tmp : loose
        for (let y = 0; y < sh; y++)
          for (let x = 0, i = y * sw; x < sw; x++, i++) {
            let v = from[i]
            if (v < 0 && x > 0 && x < sw - 1 && y > 0 && y < sh - 1) v = Math.max(from[i - 1], from[i + 1], from[i - sw], from[i + sw])
            to[i] = v
          }
      }
      loose.set(tmp.subarray(0, n))
    }

    const field = this.field
    const corr = this.corr
    const corrC = this.corrC
    let cx0 = W
    let cy0 = H
    let cx1 = -1
    let cy1 = -1
    const mat = this.mat
    for (let wy = oy0; wy <= oy1; wy++) {
      const row = (wy - sy0) * sw - sx0
      const srow = wy * W
      for (let wx = ox0; wx <= ox1; wx++) {
        const i = row + wx
        const o = srow + wx
        let keep = 1
        if (anyDist) {
          keep = 1 - dist[i] * 8
          if (keep < 0) keep = 0
        }
        const q = o << 2
        const f0 = byte((fine[i] + corr[o] * keep) / (FINE * 2) + 0.5) | 0
        const f1 = byte((sd[i] + corrC[o] * keep) / (COARSE * 2) + 0.5) | 0
        const f2 = anyScorch ? byte(scorch[i] * 3.2) | 0 : 0
        const f3 = anyLoose ? byte(loose[i]) | 0 : 0
        const m = src[o]
        if (field[q] === f0 && field[q + 1] === f1 && field[q + 2] === f2 && field[q + 3] === f3 && mat[o] === m) continue
        field[q] = f0
        field[q + 1] = f1
        field[q + 2] = f2
        field[q + 3] = f3
        mat[o] = m
        if (wx < cx0) cx0 = wx
        if (wx > cx1) cx1 = wx
        if (wy < cy0) cy0 = wy
        cy1 = wy
      }
    }
    if (cx1 < 0) return
    this.mark(cx0 - 5, cy0 - 5, cx1 + 5, cy1 + 5)
    this.rev++
    if (!this.lost) this.uploadField(cx0, cy0, cx1, cy1)
  }

  /** Offset that turns the blocky generated hillside into a smooth curve. */
  private buildCorrection() {
    const R = REACH + 2
    const sw = W + 2 * R
    const sh = H + 2 * R
    const n = sw * sh
    const mask = new Uint8Array(n)
    for (let y = 0; y < sh; y++) {
      const wy = y - R
      for (let x = 0; x < sw; x++) {
        const wx = x - R
        const t = wx >= 0 && wx < W ? this.pristineTop[wx] : this.scenic ? this.extTop[wx + EXT] - 0.5 : this.pristineTop[wx < 0 ? 0 : W - 1]
        mask[y * sw + x] = wy >= H || (wy >= 0 && wy >= t) ? 1 : 0
      }
    }
    const sd = new Float32Array(n)
    const fine = new Float32Array(n)
    const tmp = new Float32Array(n)
    signedDistance(mask, sw, sh, sd, COARSE + 4)
    for (let i = 0; i < n; i++) fine[i] = clamp(sd[i], -5, 5)
    blur(fine, tmp, sw, sh, 1)
    blur(fine, tmp, sw, sh, 1)
    blur(sd, tmp, sw, sh, 2)
    blur(sd, tmp, sw, sh, 2)
    for (let x = 0; x < W; x++) {
      const s = (this.origin[Math.min(W - 1, x + 2)] - this.origin[Math.max(0, x - 2)]) / 4
      const k = 1 / Math.sqrt(1 + s * s)
      for (let y = 0; y < H; y++) {
        const i = (y + R) * sw + x + R
        const o = y * W + x
        const pd = (y + 0.5 - this.origin[x]) * k
        this.corr[o] = clamp(pd, -5, 5) - fine[i]
        this.corrC[o] = clamp(pd, -COARSE - 4, COARSE + 4) - sd[i]
      }
    }
  }

  setTop(row: number) {
    this.topRow = row
  }

  private uploadField(x0: number, y0: number, x1: number, y1: number) {
    const gl = this.gl
    const w = x1 - x0 + 1
    const h = y1 - y0 + 1
    if (!(w > 0 && h > 0)) return
    // Upload tightly packed rows, which avoids driver quirks with skip and row-length unpacking.
    let field: Uint8Array
    let mat: Uint8Array
    if (w === W) {
      field = this.field.subarray(y0 * W * 4, (y1 + 1) * W * 4)
      mat = this.mat.subarray(y0 * W, (y1 + 1) * W)
    } else {
      const n = w * h
      if (this.patch.length < n * 5) this.patch = new Uint8Array(Math.max(n * 5, this.patch.length * 2))
      field = this.patch.subarray(0, n * 4)
      mat = this.patch.subarray(n * 4, n * 5)
      for (let y = 0; y < h; y++) {
        const o = (y0 + y) * W + x0
        field.set(this.field.subarray(o * 4, (o + w) * 4), y * w * 4)
        mat.set(this.mat.subarray(o, o + w), y * w)
      }
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex[0])
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, field)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.tex[1])
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RED, gl.UNSIGNED_BYTE, mat)
    if (this.uploads++ === 0) this.check()
  }

  /** Device rectangles re-shaded since they were last taken. */
  shaded: [number, number, number, number][] = []
  /** Whether the whole buffer was re-shaded since `shaded` was last taken. */
  shadedAll = true

  /** Terrain shaded once in world space, so a panning camera only shades what it uncovers. */
  private field2d: HTMLCanvasElement | null = null
  private fieldK = 0
  private fieldPx = 0
  private fieldPy = 0
  /** Set by the caller while the zoom is changing. */
  zooming = false
  private fieldTop = 0
  private fieldRev = -1
  /** Which columns of tiles of the world image hold current shading. */
  private held = new Uint8Array(0)
  private heldN = 0
  private fieldDirty: [number, number, number, number][] = []
  private fieldFull = true

  /** Whether the world image can serve a view at this scale. */
  private fieldFits(k: number, cw: number) {
    if (this.scenic) return false
    const w = Math.ceil(W * k)
    const h = Math.ceil((H - Math.max(0, this.topRow - 4)) * k)
    return w <= 4096 && h <= 4096 && w * h <= 8_000_000 && w > cw + 1
  }

  /**
   * Brings the world image up to date for the columns a view shows and returns it
   * with the device position of its origin, or null when it cannot serve the view.
   */
  world(cw: number, ch: number, m: DOMMatrix): { cv: HTMLCanvasElement; x: number; y: number } | null {
    if (this.lost) return null
    if (this.gl.isContextLost()) {
      this.markLost()
      return null
    }
    const k = m.a
    if (!(k > 0) || !Number.isFinite(k + m.e + m.f)) return null
    const T = 64
    const scale = k
    if (this.zooming) return null
    if (!this.fieldFits(scale, cw)) {
      if (this.field2d) {
        this.field2d.width = this.field2d.height = 0
        this.field2d = null
        this.fieldDirty.length = 0
      }
      return null
    }
    const top = Math.max(0, Math.floor((this.topRow - 4) * scale))
    const w = Math.ceil(W * scale) + 1
    const h = Math.ceil(H * scale) + 1 - top
    if (h <= 0) return null
    const px = m.e - Math.floor(m.e)
    const py = m.f - Math.floor(m.f)
    if (!this.field2d || scale !== this.fieldK || px !== this.fieldPx || py !== this.fieldPy || top < this.fieldTop || this.fieldFull) {
      this.fieldPx = px
      this.fieldPy = py
      const cv = (this.field2d ??= document.createElement('canvas'))
      if (cv.width !== w) cv.width = w
      if (cv.height !== h) cv.height = h
      this.fieldK = scale
      this.fieldTop = top
      this.heldN = Math.ceil(w / T)
      this.held = new Uint8Array(this.heldN)
      this.fieldFull = false
      this.fieldDirty.length = 0
      this.fieldRev = this.rev
    }
    const cv = this.field2d
    const g = cv.getContext('2d')!
    const x = Math.floor(m.e)
    const y = Math.floor(m.f) + this.fieldTop
    // Columns of the world image the view shows, with a margin for screen shake.
    const c0 = clamp(Math.floor((-x - 48) / T), 0, this.heldN)
    const c1 = clamp(Math.ceil((cw - x + 48) / T), 0, this.heldN)
    if (this.fieldRev !== this.rev) {
      this.fieldRev = this.rev
      for (const [x0, y0, x1, y1] of this.fieldDirty) {
        const l = clamp(Math.floor(x0 * scale) - 2, 0, w)
        const r = clamp(Math.ceil((x1 + 1) * scale) + 2, 0, w)
        const t = clamp(Math.floor(y0 * scale) - 2 - this.fieldTop, 0, cv.height)
        const b = clamp(Math.ceil((y1 + 1) * scale) + 2 - this.fieldTop, 0, cv.height)
        if (r <= l || b <= t) continue
        const ta = Math.floor(l / T)
        const tb = Math.ceil(r / T)
        for (let i = ta; i < tb; i++) if (i < c0 || i >= c1) this.held[i] = 0
        const va = Math.max(l, c0 * T)
        const vb = Math.min(r, c1 * T)
        if (vb > va) {
          this.fillField(g, va, t, vb, b)
          this.changed(va + x, t + y, vb + x, b + y, cw, ch)
        }
      }
      this.fieldDirty.length = 0
    }
    for (let i = c0; i < c1; ) {
      if (this.held[i]) {
        i++
        continue
      }
      let j = i
      // Shade a little past the view so a pan does not refill every few frames.
      if (i === c0) while (i > 0 && i > c0 - 3 && !this.held[i - 1]) this.held[--i] = 1
      while (j < this.heldN && !this.held[j] && (j < c1 || j < c1 + 3)) this.held[j++] = 1
      const l = i * T
      const r = Math.min(w, j * T)
      this.fillField(g, l, 0, r, cv.height)
      this.changed(l + x, y, r + x, y + cv.height, cw, ch)
      i = j
    }
    return { cv, x, y }
  }

  private changed(x0: number, y0: number, x1: number, y1: number, cw: number, ch: number) {
    if (this.shadedAll) return
    if (this.shaded.length > 16) this.shadedAll = true
    else this.shaded.push([clamp(Math.floor(x0), 0, cw), clamp(Math.floor(y0), 0, ch), clamp(Math.ceil(x1), 0, cw), clamp(Math.ceil(y1), 0, ch)])
  }

  /** Shades a rectangle of the world image through the drawing buffer. */
  private fillField(g: CanvasRenderingContext2D, l: number, t: number, r: number, b: number) {
    const gl = this.gl
    const cv = this.canvas
    // A drawing buffer near the size of the patch keeps the copy out of it cheap.
    const bw = Math.min(this.maxSide, Math.max(256, Math.ceil((r - l) / 256) * 256))
    const bh = Math.min(this.maxSide, Math.max(256, Math.ceil((b - t) / 256) * 256))
    if (cv.width < bw || cv.height < bh || cv.width * cv.height > bw * bh * 4) {
      cv.width = bw
      cv.height = bh
      if (gl.drawingBufferWidth !== bw || gl.drawingBufferHeight !== bh) throw new Error('WebGL drawing buffer too small')
    }
    // The screen-sized image is gone now.
    this.last = ''
    this.view = ''
    this.size = ''
    this.full = true
    this.dirty.length = 0
    const W0 = cv.width
    const H0 = cv.height
    gl.viewport(0, 0, W0, H0)
    gl.useProgram(this.prog)
    gl.uniform2f(this.u('uRes'), W0, H0)
    gl.enable(gl.SCISSOR_TEST)
    gl.clearColor(0, 0, 0, 0)
    for (let y = t; y < b; y += H0) {
      for (let x = l; x < r; x += W0) {
        const w = Math.min(W0, r - x)
        const h = Math.min(H0, b - y)
        gl.uniform3f(this.u('uView'), this.fieldPx - x, this.fieldPy - (y + this.fieldTop), this.fieldK)
        gl.scissor(0, H0 - h, w, h)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        g.clearRect(x, y, w, h)
        g.drawImage(cv, 0, 0, w, h, x, y, w, h)
      }
    }
  }

  /** `rest` is the unshaken view: during a screen shake the image shaded for it is only shifted. */
  draw(c: CanvasRenderingContext2D, rest?: DOMMatrix) {
    if (this.lost) return
    if (this.gl.isContextLost()) {
      this.markLost()
      return
    }
    const target = c.canvas
    const cw = target.width
    const ch = target.height
    const now = c.getTransform()
    const m = rest ?? now
    const img = this.world(cw, ch, m)
    if (img) {
      c.save()
      try {
        c.setTransform(1, 0, 0, 1, 0, 0)
        if (rest && now.a !== m.a) {
          const f = now.a / m.a
          c.imageSmoothingQuality = 'low'
          c.drawImage(img.cv, now.e - this.fieldPx * f, now.f + (this.fieldTop - this.fieldPy) * f, img.cv.width * f, img.cv.height * f)
        } else {
          c.imageSmoothingEnabled = false
          const ix = Math.round(now.e - this.fieldPx)
          const iy = Math.round(now.f - this.fieldPy) + this.fieldTop
          const l = clamp(-ix, 0, img.cv.width)
          const r = clamp(cw - ix, 0, img.cv.width)
          const t = clamp(-iy, 0, img.cv.height)
          const b = clamp(ch - iy, 0, img.cv.height)
          if (r > l && b > t) c.drawImage(img.cv, l, t, r - l, b - t, ix + l, iy + t, r - l, b - t)
        }
      } finally {
        c.restore()
      }
      return
    }
    const top = this.shade(cw, ch, m)
    if (top < 0) return
    const w = this.canvas.width
    const h = this.canvas.height
    c.save()
    try {
      c.setTransform(1, 0, 0, 1, 0, 0)
      if (rest) {
        const f = now.a / m.a
        const dx = now.e - m.e * f
        const dy = now.f - m.f * f
        const ky = ch / h
        const st = Math.floor(top / ky)
        const x = dx
        const y = dy + st * ky * f
        const dw = cw * f
        const dh = (h - st) * ky * f
        c.imageSmoothingQuality = 'low'
        c.drawImage(this.canvas, 0, st, w, h - st, x, y, dw, dh)
        // Extend the outermost pixels over any edge the shake uncovers.
        if (x > 0) c.drawImage(this.canvas, 0, st, 1, h - st, 0, y, x + 1, dh)
        if (x + dw < cw) c.drawImage(this.canvas, w - 1, st, 1, h - st, x + dw - 1, y, cw - x - dw + 1, dh)
        if (y + dh < ch) c.drawImage(this.canvas, 0, h - 1, w, 1, Math.min(0, x), y + dh - 1, Math.max(cw, dw) + Math.abs(x), ch - y - dh + 1)
      } else if (w === cw && h === ch) {
        c.imageSmoothingEnabled = false
        c.drawImage(this.canvas, 0, top, w, h - top, 0, top, w, h - top)
      } else {
        const st = Math.floor((top * h) / ch)
        c.drawImage(this.canvas, 0, st, w, h - st, 0, (st * ch) / h, cw, ch - (st * ch) / h)
      }
    } finally {
      c.restore()
    }
  }

  /** Shades the buffer for a view and returns the first device row it covers, or -1. */
  shade(cw: number, ch: number, m: DOMMatrix) {
    if (this.lost) return -1
    if (this.gl.isContextLost()) {
      this.markLost()
      return -1
    }
    if (cw <= 0 || ch <= 0 || !(m.a > 0) || !Number.isFinite(m.a + m.e + m.f)) return -1
    const view = `${cw},${ch},${m.a.toFixed(4)},${m.e.toFixed(1)},${m.f.toFixed(1)}`
    const key = `${view},${this.rev}`
    const top = clamp(Math.floor(m.f + (this.topRow - 4) * m.a), 0, ch)
    if (top >= ch) return -1
    if (key !== this.last && this.last && view === this.view && !this.full && top >= this.shadedTop) {
      this.last = key
      const gl = this.gl
      const w = this.canvas.width
      const h = this.canvas.height
      const kx = w / cw
      const ky = h / ch
      const floorTop = h - clamp(h - Math.floor(top * ky) + 1, 1, h)
      gl.viewport(0, 0, w, h)
      gl.useProgram(this.prog)
      gl.enable(gl.SCISSOR_TEST)
      gl.clearColor(0, 0, 0, 0)
      const s = m.a * kx
      const ex = m.e * kx
      const ey = m.f * ky
      for (const [x0, y0, x1, y1] of this.dirty) {
        const l = clamp(Math.floor(ex + x0 * s) - 2, 0, w)
        const r = clamp(Math.ceil(ex + (x1 + 1) * s) + 2, 0, w)
        const t = clamp(Math.floor(ey + y0 * s) - 2, floorTop, h)
        const b = clamp(Math.ceil(ey + (y1 + 1) * s) + 2, floorTop, h)
        if (r <= l || b <= t) continue
        gl.scissor(l, h - b, r - l, b - t)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        this.changed(l / kx, t / ky, r / kx, b / ky, cw, ch)
      }
      this.dirty.length = 0
    } else if (key !== this.last) {
      this.last = key
      this.view = view
      this.full = false
      this.dirty.length = 0
      this.shadedTop = top
      this.shadedAll = true
      this.shaded.length = 0
      const gl = this.gl
      if (this.size !== `${cw}x${ch}`) {
        this.size = `${cw}x${ch}`
        this.scale = 1
      }
      let k = Math.min(this.scale, this.maxSide / cw, this.maxSide / ch)
      for (let tries = 0; ; tries++) {
        const w = Math.max(1, Math.round(cw * k))
        const h = Math.max(1, Math.round(ch * k))
        if (this.canvas.width !== w) this.canvas.width = w
        if (this.canvas.height !== h) this.canvas.height = h
        if (gl.drawingBufferWidth === w && gl.drawingBufferHeight === h) break
        // The browser capped the drawing buffer, so render smaller and stretch.
        if (tries >= 3 || k < 0.3) {
          this.last = ''
          throw new Error('WebGL drawing buffer too small')
        }
        k = Math.min(k * 0.75, (k * Math.min(gl.drawingBufferWidth / w, gl.drawingBufferHeight / h)) || k * 0.75)
        this.scale = k
      }
      const w = this.canvas.width
      const h = this.canvas.height
      const kx = w / cw
      const ky = h / ch
      gl.viewport(0, 0, w, h)
      gl.useProgram(this.prog)
      gl.uniform2f(this.u('uRes'), w, h)
      gl.uniform3f(this.u('uView'), m.e * kx, m.f * ky, m.a * kx)
      gl.disable(gl.SCISSOR_TEST)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(0, 0, w, clamp(h - Math.floor(top * ky) + 1, 1, h))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    return top
  }

  dispose() {
    this.disposed = true
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
    // Release the backing store at once; iOS keeps a tight budget for canvas memory.
    this.canvas.width = 1
    this.canvas.height = 1
    if (this.field2d) this.field2d.width = this.field2d.height = 0
    this.field2d = null
  }
}
