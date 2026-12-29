import { fbmTile, hex, type RGB } from './biome'

/** A small CPU painter that shades lit surfaces into an offscreen sprite. */

export type Col = RGB
export type Pt = [number, number]
/** A point on a tube's spine: x, y, radius. */
export type Node3 = [number, number, number]

export const col = (c: string | Col): Col => (typeof c === 'string' ? hex(c) : [c[0], c[1], c[2]])
export const lerpC = (a: Col, b: Col, t: number): Col => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
export const mulC = (a: Col, k: number): Col => [a[0] * k, a[1] * k, a[2] * k]
export const luma = (c: Col) => (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255
export function satC(c: Col, k: number): Col {
  const l = luma(c) * 255
  return [Math.max(0, l + (c[0] - l) * k), Math.max(0, l + (c[1] - l) * k), Math.max(0, l + (c[2] - l) * k)]
}
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
export const sstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

let NZ: Float32Array | null = null
let FZ: Float32Array | null = null
/** Smooth tileable noise in about 0..1, one feature per unit. */
export function nz(x: number, y: number) {
  const t = NZ!
  return t[(((y * 16) & 255) << 8) | ((x * 16) & 255)]
}
/** Finer grain noise. */
export function fz(x: number, y: number) {
  const t = FZ!
  return t[(((y * 4) & 255) << 8) | ((x * 4) & 255)]
}
function initNoise() {
  if (NZ) return
  const stretch = (t: Float32Array) => {
    let lo = 1
    let hi = 0
    for (let i = 0; i < t.length; i++) {
      if (t[i] < lo) lo = t[i]
      if (t[i] > hi) hi = t[i]
    }
    const o = new Float32Array(t.length)
    for (let i = 0; i < t.length; i++) o[i] = (t[i] - lo) / (hi - lo)
    return o
  }
  NZ = stretch(fbmTile(911, 16, 3))
  FZ = stretch(fbmTile(377, 64, 2))
}

const RN = 64
/** A material: a color ramp from full shadow to full light, plus surface response. */
export interface Mat {
  lut: Float32Array
  /** Specular strength and tightness. */
  spec: number
  shin: number
  specC: Col
  /** Rim light strength on grazing edges. */
  rim: number
  /** Noise amplitude in light units, and its frequency per unit. */
  tex: number
  tf: number
  /** Bump strength from the same noise. */
  bump: number
  /** Wrap of the diffuse term, for soft or translucent stuff. */
  wrap: number
  alpha: number
  /** Constant added to the light value. */
  bias: number
  /** How much the normal matters; 0 is flat. */
  form: number
}

export function rampLut(stops: [number, Col][]) {
  const lut = new Float32Array(RN * 3)
  for (let i = 0; i < RN; i++) {
    const t = i / (RN - 1)
    let k = 0
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++
    const [t0, a] = stops[k]
    const [t1, b] = stops[k + 1]
    const u = clamp01((t - t0) / (t1 - t0 || 1))
    for (let j = 0; j < 3; j++) lut[i * 3 + j] = Math.min(255, Math.max(0, a[j] + (b[j] - a[j]) * u))
  }
  return lut
}

export function mat(lut: Float32Array, o: Partial<Mat> = {}): Mat {
  return { lut, spec: 0, shin: 16, specC: [255, 255, 255], rim: 0.3, tex: 0, tf: 0.5, bump: 0, wrap: 0.25, alpha: 1, bias: 0, form: 1, ...o }
}
export const withMat = (m: Mat, o: Partial<Mat>): Mat => ({ ...m, ...o })

/** One surface sample, filled in by a shape. */
export class Surf {
  /** Signed distance in units, negative inside. */
  d = 0
  nx = 0
  ny = 0
  nz = 1
  /** Added to the light value. */
  v = 0
  /** Multiplies coverage. */
  a = 1
  /** Optional override material for this sample. */
  m: Mat | null = null
  /** Additive glow color weight. */
  e = 0
  er = 0
  eg = 0
  eb = 0
  /** Mix toward a tint. */
  t = 0
  tr = 0
  tg = 0
  tb = 0
  n(x: number, y: number, z: number) {
    this.nx = x
    this.ny = y
    this.nz = z
  }
  glow(c: Col, e: number) {
    this.er = c[0]
    this.eg = c[1]
    this.eb = c[2]
    this.e = e
  }
  tint(c: Col, t: number) {
    this.tr = c[0]
    this.tg = c[1]
    this.tb = c[2]
    this.t = t
  }
}

interface Cast {
  /** Shadow thrown on what lies behind. */
  cast?: number
  /** Offset of that shadow, in units. */
  off?: number
  soft?: number
}

interface BlobO extends Cast {
  /** Edge irregularity as a fraction of the radius, and its frequency. */
  rough?: number
  rf?: number
  seed?: number
  bias?: number
  /** Parent normal blended in. */
  pn?: [number, number, number]
  pw?: number
  /** Cuts the blob flat below this fraction of ry. */
  cut?: number
  fn?: (s: Surf, u: number, w: number, x: number, y: number) => void
}

interface TubeO extends Cast {
  bias?: number
  /** Light change from start to end. */
  grad?: number
  /** Number of ribs around the visible half. */
  ribs?: number
  ribK?: number
  /** V fold along the spine, for leaves. */
  fold?: number
  /** Bark-like streaks along the length. */
  streak?: number
  /** Rings across the length, per unit. */
  rings?: number
  ringK?: number
  /** Squares off the far end. */
  cap1?: boolean
  pn?: [number, number, number]
  pw?: number
  fn?: (s: Surf, t: number, across: number, len: number) => void
}

interface PolyO extends Cast {
  n?: [number, number, number]
  bias?: number
  /** Light gradient across the facet: dx, dy per unit from the centroid. */
  g?: [number, number]
  /** Bevel width in units. */
  bevel?: number
  bevelK?: number
  fn?: (s: Surf, x: number, y: number, edge: number) => void
}

export function spline(pts: Node3[], step = 1): Node3[] {
  if (pts.length < 3) return pts
  const out: Node3[] = []
  const n = pts.length
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[Math.min(n - 1, i + 2)]
    const k = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step))
    for (let j = 0; j < k; j++) {
      const t = j / k
      const t2 = t * t
      const t3 = t2 * t
      const f = (a: number) => 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t3)
      out.push([f(0), f(1), p1[2] + (p2[2] - p1[2]) * t])
    }
  }
  out.push(pts[n - 1])
  return out
}

/** Samples a quadratic curve into a tube spine. */
export function curve(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, r: (t: number) => number, n = 10): Node3[] {
  const out: Node3[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const u = 1 - t
    out.push([u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1, r(t)])
  }
  return out
}

export function bez(p: number[], r: (t: number) => number, n = 16): Node3[] {
  const out: Node3[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const u = 1 - t
    const a = u * u * u
    const b = 3 * u * u * t
    const c = 3 * u * t * t
    const d = t * t * t
    out.push([a * p[0] + b * p[2] + c * p[4] + d * p[6], a * p[1] + b * p[3] + c * p[5] + d * p[7], r(t)])
  }
  return out
}

let pool: { n: number; f: Float32Array[] } | null = null
/** Scratch buffers shared by every sprite of one size; sprites are painted one at a time. */
function buffers(n: number) {
  if (!pool || pool.n !== n) {
    pool = { n, f: [4, 4, 1, 1, 1, 1, 1, 1, 1].map((k) => new Float32Array(n * k)) }
  } else {
    pool.f[0].fill(0)
    pool.f[2].fill(0)
  }
  return pool.f
}

export class Raster {
  readonly W: number
  readonly H: number
  /** Premultiplied color, 0..255, alpha 0..1. */
  readonly buf: Float32Array
  private cov: Float32Array
  private lay: Float32Array
  private tmp: Float32Array
  private sd: Float32Array
  private sa: Float32Array
  private sb: Float32Array
  private sc: Float32Array
  private se: Float32Array
  readonly s = new Surf()
  lx: number
  ly: number
  lz: number
  private hx: number
  private hy: number
  private hz: number
  rimC: Col = [255, 240, 220]
  shadeC: Col = [20, 20, 40]
  seed = 0

  constructor(
    readonly w: number,
    readonly h: number,
    readonly S: number,
    readonly ox: number,
    readonly oy: number,
    lx: number,
    ly: number,
    lz: number,
  ) {
    initNoise()
    this.W = Math.ceil(w * S)
    this.H = Math.ceil(h * S)
    ;[this.buf, this.lay, this.cov, this.tmp, this.sd, this.sa, this.sb, this.sc, this.se] = buffers(this.W * this.H)
    const l = Math.hypot(lx, ly, lz)
    this.lx = lx / l
    this.ly = ly / l
    this.lz = lz / l
    const hl = Math.hypot(this.lx, this.ly, this.lz + 1)
    this.hx = this.lx / hl
    this.hy = this.ly / hl
    this.hz = (this.lz + 1) / hl
  }

  /** Diffuse light value 0..1 for a normal. */
  light(nx: number, ny: number, nz_: number, wrap = 0.25) {
    const l = Math.hypot(nx, ny, nz_) || 1
    const d = (nx * this.lx + ny * this.ly + nz_ * this.lz) / l
    return clamp01((d + wrap) / (1 + wrap))
  }

  private box(x0: number, y0: number, x1: number, y1: number) {
    const S = this.S
    return [
      Math.max(0, Math.floor((x0 + this.ox) * S) - 1),
      Math.max(0, Math.floor((y0 + this.oy) * S) - 1),
      Math.min(this.W, Math.ceil((x1 + this.ox) * S) + 1),
      Math.min(this.H, Math.ceil((y1 + this.oy) * S) + 1),
    ]
  }

  /** Shades the current sample into the layer at pixel i. */
  private shade(i: number, x: number, y: number, m0: Mat, cov: number) {
    const s = this.s
    const m = s.m ?? m0
    let nx = s.nx
    let ny = s.ny
    let nzz = s.nz
    let v = s.v + m.bias
    if (m.tex > 0 || m.bump > 0) {
      const u = x * m.tf + this.seed
      const w = y * m.tf + this.seed * 0.7
      const q = nz(u, w)
      const f = fz(u * 2.5, w * 2.5)
      v += ((q - 0.5) * 1.3 + (f - 0.5) * 0.7) * m.tex
      if (m.bump > 0) {
        const e = 0.12
        nx -= (nz(u + e, w) - q + (fz(u * 2.5 + 0.4, w * 2.5) - f) * 0.5) * m.bump
        ny -= (nz(u, w + e) - q + (fz(u * 2.5, w * 2.5 + 0.4) - f) * 0.5) * m.bump
      }
    }
    const il = 1 / (Math.sqrt(nx * nx + ny * ny + nzz * nzz) || 1)
    nx *= il
    ny *= il
    nzz *= il
    const d = nx * this.lx + ny * this.ly + nzz * this.lz
    let l = (d + m.wrap) / (1 + m.wrap)
    l = l < 0 ? 0 : l > 1 ? 1 : l
    l = 0.5 + (l * 0.92 - 0.5) * m.form + v
    const li = l <= 0 ? 0 : l >= 1 ? RN - 1 : (l * (RN - 1) + 0.5) | 0
    const lut = m.lut
    let r = lut[li * 3]
    let g = lut[li * 3 + 1]
    let b = lut[li * 3 + 2]
    if (s.t > 0) {
      const t = s.t > 1 ? 1 : s.t
      r += (s.tr - r) * t
      g += (s.tg - g) * t
      b += (s.tb - b) * t
    }
    if (m.rim > 0) {
      const side = nx * this.lx + ny * this.ly
      if (side > 0) {
        const e = 1 - nzz
        const k = m.rim * e * e * Math.min(1, side * 1.6) * (v < -0.2 ? 0.4 : 1)
        r += (this.rimC[0] - r) * k
        g += (this.rimC[1] - g) * k
        b += (this.rimC[2] - b) * k
      }
    }
    if (m.spec > 0) {
      const h = nx * this.hx + ny * this.hy + nzz * this.hz
      if (h > 0.5) {
        const k = m.spec * Math.pow(h, m.shin) * (v < -0.25 ? 0.3 : 1)
        r += m.specC[0] * k
        g += m.specC[1] * k
        b += m.specC[2] * k
      }
    }
    if (s.e > 0) {
      r += s.er * s.e
      g += s.eg * s.e
      b += s.eb * s.e
    }
    const a = cov * s.a * m.alpha
    const o = i * 4
    const L = this.lay
    L[o] = (r > 255 ? 255 : r) * a
    L[o + 1] = (g > 255 ? 255 : g) * a
    L[o + 2] = (b > 255 ? 255 : b) * a
    L[o + 3] = a
    this.cov[i] = cov * s.a
  }

  private reset() {
    const s = this.s
    s.v = 0
    s.a = 1
    s.m = null
    s.e = 0
    s.t = 0
    return s
  }

  /** Composites the layer over the buffer, after throwing its shadow. */
  private flush(bx: number[], c: Cast) {
    const [x0, y0, x1, y1] = bx
    const W = this.W
    const buf = this.buf
    const cov = this.cov
    if (c.cast && c.cast > 0) {
      const off = (c.off ?? 1.2) * this.S
      const dx = Math.round(-this.lx * off * 1.1)
      const dy = Math.round(Math.max(0.5, -this.ly) * off * 1.1)
      const rad = Math.max(1, Math.round((c.soft ?? 0.8) * this.S))
      const ax0 = Math.max(0, x0 + Math.min(0, dx) - rad)
      const ax1 = Math.min(W, x1 + Math.max(0, dx) + rad)
      const ay0 = Math.max(0, y0 - rad)
      const ay1 = Math.min(this.H, y1 + dy + rad)
      const tmp = this.tmp
      const inv = 1 / (rad * 2 + 1)
      // Horizontal box blur of the shifted coverage.
      for (let y = ay0; y < ay1; y++) {
        const sy = y - dy
        const row = y * W
        if (sy < y0 || sy >= y1) {
          tmp.fill(0, row + ax0, row + ax1)
          continue
        }
        const srow = sy * W
        let acc = 0
        for (let k = -rad; k <= rad; k++) {
          const sx = ax0 + k - dx
          if (sx >= x0 && sx < x1) acc += cov[srow + sx]
        }
        for (let x = ax0; x < ax1; x++) {
          tmp[row + x] = acc * inv
          const a = x + rad + 1 - dx
          const b = x - rad - dx
          if (a >= x0 && a < x1) acc += cov[srow + a]
          if (b >= x0 && b < x1) acc -= cov[srow + b]
        }
      }
      const k = c.cast
      const [sr, sg, sb] = this.shadeC
      for (let x = ax0; x < ax1; x++) {
        let acc = 0
        for (let j = 0; j <= rad && ay0 + j < ay1; j++) acc += tmp[(ay0 + j) * W + x]
        for (let y = ay0; y < ay1; y++) {
          const q = acc * inv * k
          if (q > 0.004) {
            const o = (y * W + x) * 4
            const a = buf[o + 3]
            if (a > 0) {
              const t = q > 0.9 ? 0.9 : q
              buf[o] += (sr * a - buf[o]) * t
              buf[o + 1] += (sg * a - buf[o + 1]) * t
              buf[o + 2] += (sb * a - buf[o + 2]) * t
            }
          }
          if (y + rad + 1 < ay1) acc += tmp[(y + rad + 1) * W + x]
          if (y - rad >= ay0) acc -= tmp[(y - rad) * W + x]
        }
      }
    }
    const L = this.lay
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = y * W + x
        if (cov[i] <= 0) continue
        const o = i * 4
        const k = 1 - L[o + 3]
        buf[o] = L[o] + buf[o] * k
        buf[o + 1] = L[o + 1] + buf[o + 1] * k
        buf[o + 2] = L[o + 2] + buf[o + 2] * k
        buf[o + 3] = L[o + 3] + buf[o + 3] * k
        cov[i] = 0
      }
  }

  /** Paints any surface described by a signed distance and a normal. */
  field(x0: number, y0: number, x1: number, y1: number, m: Mat, fn: (x: number, y: number, s: Surf) => void, c: Cast = {}) {
    const bx = this.box(x0, y0, x1, y1)
    const S = this.S
    for (let py = bx[1]; py < bx[3]; py++) {
      const y = (py + 0.5) / S - this.oy
      for (let px = bx[0]; px < bx[2]; px++) {
        const x = (px + 0.5) / S - this.ox
        const s = this.reset()
        s.d = 1e9
        s.nx = 0
        s.ny = 0
        s.nz = 1
        fn(x, y, s)
        const cov = 0.5 - s.d * S
        if (cov <= 0 || s.a <= 0) continue
        this.shade(py * this.W + px, x, y, m, cov > 1 ? 1 : cov)
      }
    }
    this.flush(bx, c)
  }

  /** A rounded mass. */
  blob(cx: number, cy: number, rx: number, ry: number, m: Mat, o: BlobO = {}) {
    const rough = o.rough ?? 0
    const rf = o.rf ?? 2.2
    const seed = (o.seed ?? cx * 1.7 + cy * 3.1) % 13
    const ex = rx * (1 + rough)
    const ey = ry * (1 + rough)
    const bx = this.box(cx - ex, cy - ey, cx + ex, cy + ey)
    const S = this.S
    const mr = Math.min(rx, ry)
    const bias = o.bias ?? 0
    const pw = o.pw ?? 0.5
    for (let py = bx[1]; py < bx[3]; py++) {
      const y = (py + 0.5) / S - this.oy
      for (let px = bx[0]; px < bx[2]; px++) {
        const x = (px + 0.5) / S - this.ox
        const dx = x - cx
        const dy = y - cy
        let u = dx / rx
        let w = dy / ry
        let d = Math.sqrt(u * u + w * w)
        if (d > 1 + rough + 0.3 / mr + 0.05) continue
        let edge = 1
        if (rough > 0) edge = 1 + (nz(u * rf * 0.5 + seed + 7, w * rf * 0.5 + seed * 0.6 + 5) - 0.5) * 2 * rough
        let dist = (d - edge) * mr
        if (o.cut !== undefined) dist = Math.max(dist, (w - o.cut) * ry)
        const cov = 0.5 - dist * S
        if (cov <= 0) continue
        u /= edge
        w /= edge
        d /= edge
        if (d > 1) {
          u /= d
          w /= d
          d = 1
        }
        const s = this.reset()
        let nx = u
        let ny = w
        let nzz = Math.sqrt(Math.max(0, 1 - d * d))
        if (o.pn) {
          nx = nx * (1 - pw) + o.pn[0] * pw
          ny = ny * (1 - pw) + o.pn[1] * pw
          nzz = nzz * (1 - pw) + o.pn[2] * pw
        }
        s.nx = nx
        s.ny = ny
        s.nz = nzz
        s.v = bias
        if (o.fn) o.fn(s, u, w, x, y)
        if (s.a <= 0) continue
        this.shade(py * this.W + px, x, y, m, cov > 1 ? 1 : cov)
      }
    }
    this.flush(bx, o)
  }

  /** A tapered tube swept along a spine. */
  tube(pts: Node3[], m: Mat, o: TubeO = {}) {
    const S = this.S
    const W = this.W
    let minx = 1e9
    let miny = 1e9
    let maxx = -1e9
    let maxy = -1e9
    let total = 0
    for (let i = 0; i < pts.length; i++) {
      const [x, y, r] = pts[i]
      minx = Math.min(minx, x - r)
      maxx = Math.max(maxx, x + r)
      miny = Math.min(miny, y - r)
      maxy = Math.max(maxy, y + r)
      if (i) total += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1])
    }
    if (total <= 0) return
    const bx = this.box(minx, miny, maxx, maxy)
    const { sd, sa, sb, sc, se } = this
    for (let y = bx[1]; y < bx[3]; y++) sd.fill(1e9, y * W + bx[0], y * W + bx[2])
    let acc = 0
    const last = pts.length - 2
    const lim = 0.5 / S
    for (let i = 0; i <= last; i++) {
      const [ax, ay, ar] = pts[i]
      const [qx, qy, qr] = pts[i + 1]
      const ex = qx - ax
      const ey = qy - ay
      const len2 = ex * ex + ey * ey
      if (len2 < 1e-9) continue
      const len = Math.sqrt(len2)
      const tx = ex / len
      const ty = ey / len
      const R = Math.max(ar, qr)
      const b = this.box(Math.min(ax, qx) - R, Math.min(ay, qy) - R, Math.max(ax, qx) + R, Math.max(ay, qy) + R)
      const cap1 = o.cap1 && i === last
      const reach = R + lim
      const il2 = 1 / len2
      for (let py = b[1]; py < b[3]; py++) {
        const y = (py + 0.5) / S - this.oy - ay
        // Only the stretch of this row that the segment can reach.
        let px0 = b[0]
        let px1 = b[2]
        if (ey > 1e-6 || ey < -1e-6) {
          let ta = (y - reach) / ey
          let tb = (y + reach) / ey
          if (ta > tb) {
            const q = ta
            ta = tb
            tb = q
          }
          ta = ta < 0 ? 0 : ta > 1 ? 1 : ta
          tb = tb < 0 ? 0 : tb > 1 ? 1 : tb
          const xa = ax + ex * ta + this.ox
          const xb = ax + ex * tb + this.ox
          px0 = Math.max(px0, Math.floor(((xa < xb ? xa : xb) - reach) * S))
          px1 = Math.min(px1, Math.ceil(((xa < xb ? xb : xa) + reach) * S))
        }
        for (let px = px0; px < px1; px++) {
          const x = (px + 0.5) / S - this.ox - ax
          const tr = (x * ex + y * ey) * il2
          const t = tr < 0 ? 0 : tr > 1 ? 1 : tr
          const dx = x - ex * t
          const dy = y - ey * t
          const r = ar + (qr - ar) * t
          const k = py * W + px
          const d2 = dx * dx + dy * dy
          const far = r + (sd[k] < lim ? sd[k] : lim)
          if (far < 0 || d2 >= far * far) continue
          let d = Math.sqrt(d2) - r
          if (cap1 && tr > 0.5) d = Math.max(d, (tr - 1) * len)
          if (d < sd[k]) {
            sd[k] = d
            const rr = r > 0.05 ? r : 0.05
            let ux = dx / rr
            let uy = dy / rr
            const ul = Math.sqrt(ux * ux + uy * uy)
            if (ul > 1) {
              ux /= ul
              uy /= ul
            }
            sa[k] = ux
            sb[k] = uy
            sc[k] = acc + t * len
            const side = -ty * ux + tx * uy
            se[k] = side
          }
        }
      }
      acc += len
    }
    const bias = o.bias ?? 0
    const grad = o.grad ?? 0
    const fold = o.fold ?? 0
    const ribs = o.ribs ?? 0
    const ribK = o.ribK ?? 0.5
    const streak = o.streak ?? 0
    const rings = o.rings ?? 0
    const ringK = o.ringK ?? 0.2
    const pw = o.pw ?? 0.5
    for (let py = bx[1]; py < bx[3]; py++) {
      const y = (py + 0.5) / S - this.oy
      for (let px = bx[0]; px < bx[2]; px++) {
        const k = py * W + px
        const cov = 0.5 - sd[k] * S
        if (cov <= 0) continue
        const x = (px + 0.5) / S - this.ox
        const s = this.reset()
        const ux = sa[k]
        const uy = sb[k]
        const len = sc[k]
        const t = len / total
        const ac = se[k]
        const ul = Math.sqrt(ux * ux + uy * uy)
        let nx = ux
        let ny = uy
        let nzz = Math.sqrt(Math.max(0, 1 - ul * ul)) + 0.05
        s.v = bias + grad * t
        if (fold !== 0) {
          const f = (ac > 0 ? 1 : -1) * fold * Math.min(1, Math.abs(ac) * 6)
          const inv = ul > 1e-3 ? 1 / ul : 0
          const sg = ac > 0 ? 1 : -1
          nx = ux * 0.4 + ux * inv * sg * f
          ny = uy * 0.4 + uy * inv * sg * f
          nzz = 1
        }
        if (ribs > 0) {
          const th = Math.asin(Math.max(-1, Math.min(1, ac)))
          const ph = th * ribs * 2
          const q = Math.sin(ph) * ribK
          const inv = Math.abs(ac) > 1e-3 ? 1 / ac : 0
          nx += ux * inv * q
          ny += uy * inv * q
          s.v -= (0.5 - 0.5 * Math.cos(ph)) * ribK * 0.35
        }
        if (streak > 0) {
          const q = nz(ac * 2.2 + 3.3 + this.seed, len * 0.12 + this.seed)
          s.v += (q - 0.5) * streak
          if (q < 0.36) s.v -= streak * 0.5
        }
        if (rings > 0) {
          const ph = (len * rings + ac * ac * 0.25) % 1
          s.v += (ph < 0.22 ? -ringK : (ph - 0.5) * ringK * 0.8)
          const tilt = (ph - 0.5) * ringK * 3
          ny += tilt
        }
        if (o.pn) {
          const il = 1 / Math.sqrt(nx * nx + ny * ny + nzz * nzz)
          nx = nx * il * (1 - pw) + o.pn[0] * pw
          ny = ny * il * (1 - pw) + o.pn[1] * pw
          nzz = nzz * il * (1 - pw) + o.pn[2] * pw
        }
        s.nx = nx
        s.ny = ny
        s.nz = nzz
        if (o.fn) o.fn(s, t, ac, len)
        if (s.a <= 0) continue
        this.shade(k, x, y, m, cov > 1 ? 1 : cov)
      }
    }
    this.flush(bx, o)
  }

  /** A flat or beveled facet. */
  poly(pts: Pt[], m: Mat, o: PolyO = {}) {
    const S = this.S
    let minx = 1e9
    let miny = 1e9
    let maxx = -1e9
    let maxy = -1e9
    let cx = 0
    let cy = 0
    let area = 0
    const n = pts.length
    for (let i = 0; i < n; i++) {
      const [x, y] = pts[i]
      const [x2, y2] = pts[(i + 1) % n]
      minx = Math.min(minx, x)
      maxx = Math.max(maxx, x)
      miny = Math.min(miny, y)
      maxy = Math.max(maxy, y)
      cx += x / n
      cy += y / n
      area += x * y2 - x2 * y
    }
    const wind = area > 0 ? 1 : -1
    const bx = this.box(minx, miny, maxx, maxy)
    const [n0, n1, n2] = o.n ?? [0, 0, 1]
    const nl = Math.hypot(n0, n1, n2)
    const bevel = o.bevel ?? 0
    const bk = o.bevelK ?? 0.9
    const bias = o.bias ?? 0
    const gx = o.g ? o.g[0] : 0
    const gy = o.g ? o.g[1] : 0
    const E = new Float32Array(n * 5)
    for (let i = 0; i < n; i++) {
      const [ax, ay] = pts[i]
      const [qx, qy] = pts[(i + 1) % n]
      E[i * 5] = ax
      E[i * 5 + 1] = ay
      E[i * 5 + 2] = qx - ax
      E[i * 5 + 3] = qy - ay
      E[i * 5 + 4] = 1 / ((qx - ax) ** 2 + (qy - ay) ** 2 || 1)
    }
    const fn = o.fn
    const lim = 0.5 / S
    const need = fn ? 1e9 : Math.max(bevel, lim)
    const N0 = n0 / nl
    const N1 = n1 / nl
    const N2 = n2 / nl
    const X = new Float64Array(n)
    const near = new Int32Array(n)
    for (let py = bx[1]; py < bx[3]; py++) {
      const y = (py + 0.5) / S - this.oy
      // Crossings of this row, and the edges close enough to matter.
      let nc = 0
      let nn = 0
      let lo = 1e9
      let hi = -1e9
      for (let i = 0; i < n; i++) {
        const e = i * 5
        const ax = E[e]
        const ay = E[e + 1]
        const ex = E[e + 2]
        const ey = E[e + 3]
        const by = ay + ey
        if (ay > y !== by > y) {
          const cxr = ax + (ex * (y - ay)) / ey
          let j = nc++
          while (j > 0 && X[j - 1] > cxr) {
            X[j] = X[j - 1]
            j--
          }
          X[j] = cxr
        }
        const ylo = (ay < by ? ay : by) - y
        const yhi = (ay < by ? by : ay) - y
        if (ylo > need || yhi < -need) continue
        near[nn++] = e
        if (ylo > lim || yhi < -lim) continue
        const bx2 = ax + ex
        lo = Math.min(lo, ax, bx2)
        hi = Math.max(hi, ax, bx2)
      }
      if (nc) {
        lo = Math.min(lo, X[0])
        hi = Math.max(hi, X[nc - 1])
      }
      if (hi < lo) continue
      const px0 = Math.max(bx[0], Math.floor((lo - lim + this.ox) * S))
      const px1 = Math.min(bx[2], Math.ceil((hi + lim + this.ox) * S))
      let ci = 0
      for (let px = px0; px < px1; px++) {
        const x = (px + 0.5) / S - this.ox
        while (ci < nc && X[ci] <= x) ci++
        const inside = (ci & 1) === 1
        let best = need < 1e9 ? need * need : 1e18
        let bi = 0
        for (let q = 0; q < nn; q++) {
          const e = near[q]
          const wx = x - E[e]
          const wy = y - E[e + 1]
          const ex = E[e + 2]
          const ey = E[e + 3]
          let t = (wx * ex + wy * ey) * E[e + 4]
          t = t < 0 ? 0 : t > 1 ? 1 : t
          const dx = wx - ex * t
          const dy = wy - ey * t
          const d2 = dx * dx + dy * dy
          if (d2 < best) {
            best = d2
            bi = e
          }
        }
        const dist = Math.sqrt(best)
        const cov = 0.5 + (inside ? dist : -dist) * S
        if (cov <= 0) continue
        const s = this.reset()
        s.nx = N0
        s.ny = N1
        s.nz = N2
        s.v = bias + gx * (x - cx) + gy * (y - cy)
        if (bevel > 0 && dist < bevel) {
          const ex = E[bi + 2]
          const ey = E[bi + 3]
          const el = Math.sqrt(ex * ex + ey * ey) || 1
          const k = (1 - dist / bevel) * bk
          s.nx += ((ey * wind) / el) * k
          s.ny += ((-ex * wind) / el) * k
        }
        if (fn) fn(s, x, y, dist)
        if (s.a <= 0) continue
        this.shade(py * this.W + px, x, y, m, cov > 1 ? 1 : cov)
      }
    }
    this.flush(bx, o)
  }

  /** A cheap small leaf, painted straight into the buffer with a given light value. */
  leaf(x: number, y: number, ang: number, len: number, wid: number, m: Mat, v: number, spread = 0.22, round = 0) {
    const S = this.S
    const ca = Math.cos(ang)
    const sa = Math.sin(ang)
    const hl = len / 2
    const hw = wid / 2
    const ex = Math.abs(ca) * hl + Math.abs(sa) * hw
    const ey = Math.abs(sa) * hl + Math.abs(ca) * hw
    const cx = (x + this.ox) * S
    const cy = (y + this.oy) * S
    const W = this.W
    const x0 = Math.max(0, Math.floor(cx - ex * S))
    const x1 = Math.min(W, Math.ceil(cx + ex * S))
    const y0 = Math.max(0, Math.floor(cy - ey * S))
    const y1 = Math.min(this.H, Math.ceil(cy + ey * S))
    // Which side of the leaf faces the light.
    const side = -sa * this.lx + ca * this.ly
    const along = ca * this.lx + sa * this.ly
    const buf = this.buf
    const lut = m.lut
    v += m.bias
    const ku = ca / (hl * S)
    const kv = sa / (hl * S)
    const kw = -sa / (hw * S)
    const kz = ca / (hw * S)
    const sw = side * 1.2 * spread
    const su = along * 0.6 * spread
    const sp = (side > 0 ? 0.25 : -0.25) * spread
    const aa = hw * S
    for (let py = y0; py < y1; py++) {
      const dy = py + 0.5 - cy
      const dx = x0 + 0.5 - cx
      let u = dx * ku + dy * kv
      let w = dx * kw + dy * kz
      for (let px = x0; px < x1; px++, u += ku, w += kw) {
        const q = 1 - u * u
        if (q <= 0) continue
        const prof = round ? Math.sqrt(q) : q * (1.15 - 0.3 * u)
        const cov = 0.5 + (prof - (w < 0 ? -w : w)) * aa
        if (cov <= 0) continue
        const l = v + w * sw + u * su + (w > 0 ? sp : -sp)
        const li = (l <= 0 ? 0 : l >= 1 ? RN - 1 : (l * (RN - 1)) | 0) * 3
        const o = (py * W + px) * 4
        if (cov >= 1) {
          buf[o] = lut[li]
          buf[o + 1] = lut[li + 1]
          buf[o + 2] = lut[li + 2]
          buf[o + 3] = 1
        } else {
          const a = cov
          const k = 1 - a
          buf[o] = lut[li] * a + buf[o] * k
          buf[o + 1] = lut[li + 1] * a + buf[o + 1] * k
          buf[o + 2] = lut[li + 2] * a + buf[o + 2] * k
          buf[o + 3] = a + buf[o + 3] * k
        }
      }
    }
  }

  /** A flat antialiased line in one color. */
  line(x0: number, y0: number, x1: number, y1: number, w0: number, c: Col, a = 1, w1 = w0, atop = false) {
    const S = this.S
    const R = Math.max(w0, w1) / 2
    const bx = this.box(Math.min(x0, x1) - R, Math.min(y0, y1) - R, Math.max(x0, x1) + R, Math.max(y0, y1) + R)
    const ex = x1 - x0
    const ey = y1 - y0
    const il = 1 / (ex * ex + ey * ey || 1)
    const buf = this.buf
    for (let py = bx[1]; py < bx[3]; py++) {
      const y = (py + 0.5) / S - this.oy - y0
      for (let px = bx[0]; px < bx[2]; px++) {
        const x = (px + 0.5) / S - this.ox - x0
        let t = (x * ex + y * ey) * il
        t = t < 0 ? 0 : t > 1 ? 1 : t
        const dx = x - ex * t
        const dy = y - ey * t
        const hw = (w0 + (w1 - w0) * t) / 2
        let cov = 0.5 + (hw - Math.sqrt(dx * dx + dy * dy)) * S
        const thin = hw * 2 * S
        if (thin < 1) cov = Math.min(cov, thin)
        if (cov <= 0) continue
        const o = (py * this.W + px) * 4
        const al = (cov > 1 ? 1 : cov) * a
        if (atop) {
          const A = buf[o + 3]
          buf[o] += (c[0] * A - buf[o]) * al
          buf[o + 1] += (c[1] * A - buf[o + 1]) * al
          buf[o + 2] += (c[2] * A - buf[o + 2]) * al
        } else {
          const k = 1 - al
          buf[o] = c[0] * al + buf[o] * k
          buf[o + 1] = c[1] * al + buf[o + 1] * k
          buf[o + 2] = c[2] * al + buf[o + 2] * k
          buf[o + 3] = al + buf[o + 3] * k
        }
      }
    }
  }

  dot(x: number, y: number, r: number, c: Col, a = 1, atop = false) {
    this.line(x, y, x, y, r * 2, c, a, r * 2, atop)
  }

  path(pts: Pt[], w: number, c: Col, a = 1, atop = false, taper = 1) {
    for (let i = 0; i < pts.length - 1; i++) {
      const t0 = 1 + ((taper - 1) * i) / (pts.length - 1)
      const t1 = 1 + ((taper - 1) * (i + 1)) / (pts.length - 1)
      this.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w * t0, c, a, w * t1, atop)
    }
  }

  /** Soft tint over what is already painted. */
  wash(cx: number, cy: number, rx: number, ry: number, c: Col, a: number, add = false) {
    const bx = this.box(cx - rx, cy - ry, cx + rx, cy + ry)
    const S = this.S
    const buf = this.buf
    for (let py = bx[1]; py < bx[3]; py++) {
      const dy = ((py + 0.5) / S - this.oy - cy) / ry
      for (let px = bx[0]; px < bx[2]; px++) {
        const o = (py * this.W + px) * 4
        const A = buf[o + 3]
        if (A <= 0) continue
        const dx = ((px + 0.5) / S - this.ox - cx) / rx
        const d = 1 - dx * dx - dy * dy
        if (d <= 0) continue
        const k = d * d * a
        if (add) {
          buf[o] = Math.min(255 * A, buf[o] + c[0] * k * A)
          buf[o + 1] = Math.min(255 * A, buf[o + 1] + c[1] * k * A)
          buf[o + 2] = Math.min(255 * A, buf[o + 2] + c[2] * k * A)
        } else {
          const t = k > 1 ? 1 : k
          buf[o] += (c[0] * A - buf[o]) * t
          buf[o + 1] += (c[1] * A - buf[o + 1]) * t
          buf[o + 2] += (c[2] * A - buf[o + 2]) * t
        }
      }
    }
  }

  /** A soft halo. `behind` tucks it under what is painted. */
  glow(cx: number, cy: number, r: number, c: Col, a: number, behind = false, sy = 1) {
    // Keep halos inside the sprite so they never end in a hard edge.
    r = Math.min(r, this.w - this.ox - cx, cx + this.ox, (cy + this.oy) / sy)
    if (r <= 0.5) return
    const bx = this.box(cx - r, cy - r * sy, cx + r, cy + r * sy)
    const S = this.S
    const buf = this.buf
    for (let py = bx[1]; py < bx[3]; py++) {
      const dy = ((py + 0.5) / S - this.oy - cy) / (r * sy)
      for (let px = bx[0]; px < bx[2]; px++) {
        const dx = ((px + 0.5) / S - this.ox - cx) / r
        const d2 = dx * dx + dy * dy
        if (d2 >= 1) continue
        const f = 1 - Math.sqrt(d2)
        const k = f * f * (0.4 + 0.6 * f) * a
        const o = (py * this.W + px) * 4
        const A = buf[o + 3]
        if (behind) {
          const q = k * (1 - A)
          buf[o] += c[0] * q
          buf[o + 1] += c[1] * q
          buf[o + 2] += c[2] * q
          buf[o + 3] = A + q
        } else {
          const q = k * (1 - A)
          buf[o] = Math.min(255, buf[o] + c[0] * k * (0.6 + 0.4 * (1 - A)))
          buf[o + 1] = Math.min(255, buf[o + 1] + c[1] * k * (0.6 + 0.4 * (1 - A)))
          buf[o + 2] = Math.min(255, buf[o + 2] + c[2] * k * (0.6 + 0.4 * (1 - A)))
          buf[o + 3] = A + q
        }
      }
    }
  }

  /** Darkens toward the ground. */
  groundAO(h: number, a: number) {
    const y0 = Math.max(0, Math.floor((this.oy - h) * this.S))
    const buf = this.buf
    const [sr, sg, sb] = this.shadeC
    for (let py = y0; py < this.H; py++) {
      const y = (py + 0.5) / this.S - this.oy
      const f = clamp01((y + h) / h)
      const t = f * f * a
      for (let px = 0; px < this.W; px++) {
        const o = (py * this.W + px) * 4
        const A = buf[o + 3]
        if (A <= 0) continue
        buf[o] += (sr * A - buf[o]) * t
        buf[o + 1] += (sg * A - buf[o + 1]) * t
        buf[o + 2] += (sb * A - buf[o + 2]) * t
      }
    }
  }

  /** Lights the silhouette edges that face the light, and deepens the far ones. */
  edgeLight(width: number, a: number, dark = 0) {
    const { W, H, buf, tmp } = this
    for (let i = 0; i < W * H; i++) tmp[i] = buf[i * 4 + 3]
    const l = Math.hypot(this.lx, this.ly)
    const ux = this.lx / l
    const uy = this.ly / l
    const n = Math.max(1, Math.round(width * this.S))
    const ox = new Int32Array(n)
    const oy = new Int32Array(n)
    for (let k = 1; k <= n; k++) {
      ox[k - 1] = Math.round(ux * k)
      oy[k - 1] = Math.round(uy * k)
    }
    const [rr, rg, rb] = this.rimC
    const [sr, sg, sb] = this.shadeC
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x
        const A = tmp[i]
        if (A < 0.05) continue
        const o = i * 4
        let e = 0
        let f = 0
        for (let k = 0; k < n; k++) {
          let xi = x + ox[k]
          let yi = y + oy[k]
          e += 1 - (xi < 0 || yi < 0 || xi >= W ? 0 : yi >= H ? 1 : tmp[yi * W + xi])
          if (dark > 0) {
            xi = x - ox[k]
            yi = y - oy[k]
            f += 1 - (xi < 0 || yi < 0 || xi >= W ? 0 : yi >= H ? 1 : tmp[yi * W + xi])
          }
        }
        if (e > 0) {
          const t = (e / n) * a
          buf[o] += (rr * A - buf[o]) * t
          buf[o + 1] += (rg * A - buf[o + 1]) * t
          buf[o + 2] += (rb * A - buf[o + 2]) * t
        }
        if (f > 0) {
          const t = (f / n) * dark
          buf[o] += (sr * A - buf[o]) * t
          buf[o + 1] += (sg * A - buf[o + 1]) * t
          buf[o + 2] += (sb * A - buf[o + 2]) * t
        }
      }
  }

  /** Erases an upright opening: a rectangle from y0 down, capped by a half circle. */
  clearArch(cx: number, y0: number, rad: number) {
    const bx = this.box(cx - rad, y0 - rad, cx + rad, this.h - this.oy)
    const buf = this.buf
    for (let py = bx[1]; py < bx[3]; py++) {
      const y = Math.min(0, (py + 0.5) / this.S - this.oy - y0)
      for (let px = bx[0]; px < bx[2]; px++) {
        const x = (px + 0.5) / this.S - this.ox - cx
        const k = 1 - clamp01(0.5 + (rad - Math.sqrt(x * x + y * y)) * this.S)
        const o = (py * this.W + px) * 4
        for (let j = 0; j < 4; j++) buf[o + j] *= k
      }
    }
  }

  /** Color of a material at a light value. */
  static at(m: Mat, v: number): Col {
    const i = Math.round(clamp01(v) * (RN - 1)) * 3
    return [m.lut[i], m.lut[i + 1], m.lut[i + 2]]
  }

  toCanvas(cv: HTMLCanvasElement, g: CanvasRenderingContext2D) {
    const img = g.createImageData(this.W, this.H)
    const d = img.data
    const buf = this.buf
    for (let i = 0; i < buf.length; i += 4) {
      const a = buf[i + 3]
      if (a <= 0.002) continue
      // Additive light beyond coverage raises coverage so it survives.
      if (a >= 0.999) {
        d[i] = buf[i]
        d[i + 1] = buf[i + 1]
        d[i + 2] = buf[i + 2]
        d[i + 3] = 255
        continue
      }
      const mx = Math.max(buf[i], buf[i + 1], buf[i + 2]) / 255
      const A = Math.min(1, Math.max(a, mx))
      const k = 1 / A
      d[i] = buf[i] * k
      d[i + 1] = buf[i + 1] * k
      d[i + 2] = buf[i + 2] * k
      d[i + 3] = A * 255
    }
    g.putImageData(img, 0, 0)
    return cv
  }
}
