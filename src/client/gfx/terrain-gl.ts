import { clamp } from '../../shared/math'
import { EMPTY, H, SCORCH, SOIL, W, worldRect } from '../../shared/terrain'
import { GEOLOGY, fbmTile, hash, hex, type Biome, type RGB } from './biome'
import { TERRAIN_FRAG, TERRAIN_VERT } from './terrain-shader'

const FINE = 8
const COARSE = 16
/** Reach of the filters applied to the occupancy grid. */
const REACH = 22
const EXT = 40

const v3 = (c: RGB) => [c[0] / 255, c[1] / 255, c[2] / 255]
const lerp = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

let noiseData: Uint8Array | null = null
function noiseBytes() {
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
function grainBytes() {
  if (grainData) return grainData
  grainData = new Uint8Array(256 * 256 * 4)
  for (let i = 0; i < grainData.length; i++) grainData[i] = Math.floor(hash(i & 1023, i >> 10, 77) * 256)
  return grainData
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
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
      return s
    }
    const p = gl.createProgram()!
    gl.attachShader(p, compile(gl.VERTEX_SHADER, TERRAIN_VERT))
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, TERRAIN_FRAG))
    gl.bindAttribLocation(p, 0, 'aPos')
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link')
    this.prog = p
    this.uni.clear()
    gl.useProgram(p)
    gl.bindVertexArray(gl.createVertexArray())
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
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
      const t = gl.createTexture()!
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 0)
      gl.uniform1i(this.u(name), unit)
      return t
    }
    this.tex = [
      make(0, 'uField', gl.LINEAR, gl.CLAMP_TO_EDGE),
      make(1, 'uMat', gl.NEAREST, gl.CLAMP_TO_EDGE),
      make(2, 'uCols', gl.NEAREST, gl.CLAMP_TO_EDGE),
      make(3, 'uNoise', gl.LINEAR, gl.REPEAT),
      make(4, 'uGrain', gl.NEAREST, gl.REPEAT),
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
  }

  private uploadStatic() {
    const gl = this.gl
    const b = this.biome
    gl.useProgram(this.prog)
    gl.uniform1f(this.u('uLight'), this.light)
    gl.uniform1f(this.u('uSeed'), (this.seed % 997) + hash(this.seed, 1, 2))
    const style = { grass: 0, sand: 1, snow: 2, moss: 3, rock: 4 }[b.dressing]
    gl.uniform1i(this.u('uStyle'), style)
    gl.uniform1i(this.u('uGeo'), GEOLOGY.indexOf(b.geology))
    gl.uniform1f(this.u('uEmit'), b.emit)
    const f32 = (cols: RGB[]) => new Float32Array(cols.flatMap(v3))
    gl.uniform3fv(this.u('uCrust'), f32([b.crustLight, b.crust, b.crustDark]))
    const s = b.soil
    gl.uniform3fv(this.u('uSoil'), f32([s[0], s[1], s[2], s[3], lerp(s[2], b.stone, 0.3)]))
    gl.uniform3fv(this.u('uRock'), f32([b.rock]))
    gl.uniform3fv(this.u('uDeep'), f32([b.deep]))
    gl.uniform3fv(this.u('uStone'), f32([b.stone]))
    gl.uniform3fv(this.u('uFleck'), f32([b.fleck]))
    gl.uniform3fv(this.u('uDirt'), f32([b.dirt]))
    gl.uniform3fv(this.u('uSun'), f32([hex(b.glow)]))
    gl.uniform3fv(this.u('uSky'), f32([hex(b.sky[1])]))
    gl.uniform1i(this.u('uScenic'), this.scenic ? 1 : 0)
    gl.uniform2f(this.u('uColRange'), this.cols.x0, this.cols.count)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.tex[2])
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.cols.count, 1, 0, gl.RGBA, gl.FLOAT, this.cols.data)
  }

  uploadCols() {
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
        field[q] = byte((fine[i] + corr[o] * keep) / (FINE * 2) + 0.5)
        field[q + 1] = byte((sd[i] + corrC[o] * keep) / (COARSE * 2) + 0.5)
        field[q + 2] = anyScorch ? byte(scorch[i] * 3.2) : 0
        field[q + 3] = anyLoose ? byte(loose[i]) : 0
        this.mat[o] = src[o]
      }
    }
    this.rev++
    if (!this.lost) this.uploadField(ox0, oy0, ox1, oy1)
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
    if (cw <= 0 || ch <= 0 || !(m.a > 0) || !Number.isFinite(m.a + m.e + m.f)) return
    const key = `${cw},${ch},${m.a.toFixed(4)},${m.e.toFixed(1)},${m.f.toFixed(1)},${this.rev}`
    const top = clamp(Math.floor(m.f + (this.topRow - 4) * m.a), 0, ch)
    if (top >= ch) return
    if (key !== this.last) {
      this.last = key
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

  dispose() {
    this.disposed = true
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
    // Release the backing store at once; iOS keeps a tight budget for canvas memory.
    this.canvas.width = 1
    this.canvas.height = 1
  }
}
