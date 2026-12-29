import { Rng } from '../../shared/math'
import type { Biome } from './biome'
import { Raster, clamp01, col, fz, lerpC, luma, mat, mulC, nz, rampLut, satC, withMat, type Col, type Mat, type Node3, type Pt } from './art-raster'

export const TAU = Math.PI * 2
export const WHITE: Col = [255, 255, 255]

interface RampO {
  /** How dark the shadows go, 0..1. */
  depth?: number
  /** How far highlights go toward the light color. */
  lift?: number
  /** Extra hue pushed into the shadows. */
  cool?: Col
  warm?: Col
}

/** Shared lighting, palette and brushes for one prop. */
export class Scene {
  readonly r: Raster
  readonly rng: Rng
  readonly L: number
  readonly night: boolean
  readonly glow: Col
  readonly deep: Col
  readonly sky: Col
  readonly stone: Col
  readonly fleck: Col
  readonly f1: Col
  readonly f2: Col
  readonly bark: Col
  readonly crust: Col
  readonly crustDark: Col
  readonly crustLight: Col

  constructor(
    readonly b: Biome,
    L: number,
    seed: number,
    w: number,
    h: number,
    S: number,
  ) {
    this.rng = new Rng(seed)
    this.L = L < 0 ? -1 : 1
    const low = clamp01((b.sunY - 0.2) / 0.35)
    this.r = new Raster(w, h, S, w / 2, h - 2, this.L * (0.62 + low * 0.2), -(0.72 - low * 0.22), 0.5)
    this.r.seed = this.rng.range(0, 12)
    this.night = b.moon
    this.glow = col(b.glow)
    this.deep = col(b.deep)
    this.sky = col(b.sky[1])
    this.stone = this.night ? [b.stone[0] * 0.62, b.stone[1] * 0.68, b.stone[2] * 0.8] : col(b.stone)
    this.fleck = col(b.fleck)
    this.f1 = col(b.foliage[0])
    this.f2 = col(b.foliage[1])
    this.crust = col(b.crust)
    this.crustDark = col(b.crustDark)
    this.crustLight = col(b.crustLight)
    this.bark = lerpC(this.deep, this.night ? [84, 70, 84] : [122, 82, 58], this.night ? 0.55 : 0.62)
    this.r.rimC = lerpC(this.glow, col(b.sun), 0.4)
    this.r.shadeC = lerpC(mulC(this.deep, 0.7), mulC(this.sky, 0.25), 0.3)
  }

  R(a: number, b: number) {
    return this.rng.range(a, b)
  }

  /** Builds a material ramp from one base color under this scene's light. */
  mat(c0: string | Col, o: Partial<Mat> & RampO = {}): Mat {
    const { depth = 0.62, lift = 0.42, cool, warm, ...rest } = o
    const c = col(c0)
    const shadowHue = cool ?? lerpC(this.deep, lerpC(this.sky, [50, 50, 110], 0.5), 0.35)
    const sh = lerpC(satC(mulC(c, 1 - depth * 0.75), 1.25), shadowHue, depth * 0.45)
    const dk = lerpC(satC(mulC(c, 1 - depth * 1.05), 1.2), lerpC(shadowHue, this.deep, 0.6), Math.min(0.9, depth * 0.95))
    const key = warm ?? this.glow
    // Multiply-style light keeps saturated colors from going chalky.
    const kl = Math.max(key[0], key[1], key[2], 1)
    const lit: Col = [c[0] * (0.75 + (0.5 * key[0]) / kl) * 1.12, c[1] * (0.75 + (0.5 * key[1]) / kl) * 1.12, c[2] * (0.75 + (0.5 * key[2]) / kl) * 1.12]
    const hi = lerpC(satC(lit, 1.1), key, lift * 0.7)
    const top = lerpC(hi, lerpC(key, WHITE, 0.35), lift * 0.9)
    const lut = rampLut([
      [0, dk],
      [0.25, sh],
      [0.55, c],
      [0.8, hi],
      [1, top],
    ])
    return mat(lut, { specC: lerpC(this.glow, WHITE, 0.6), ...rest })
  }

  /** A self-lit material. */
  emit(c0: string | Col, o: Partial<Mat> = {}): Mat {
    const c = col(c0)
    const lut = rampLut([
      [0, lerpC(mulC(c, 0.45), this.deep, 0.3)],
      [0.4, mulC(c, 0.85)],
      [0.65, c],
      [1, lerpC(c, WHITE, 0.75)],
    ])
    return mat(lut, { form: 0.5, rim: 0, ...o })
  }

  /** Adapts a fixed color to night scenes. */
  dusk(c0: string | Col, k = 0.45): Col {
    const c = col(c0)
    return this.night ? lerpC(mulC(c, 1 - k * 0.6), this.sky, k * 0.4) : c
  }

  barkMat(c: Col = this.bark) {
    return this.mat(c, { depth: 0.6, lift: 0.35, tex: 0.16, tf: 0.9, bump: 1.2, rim: 0.35 })
  }

  stoneMat(c: Col = this.stone, o: Partial<Mat> & RampO = {}) {
    return this.mat(c, { depth: luma(c) > 0.75 ? 0.5 : 0.6, lift: 0.38, tex: 0.1, tf: 0.4, bump: 0.8, rim: 0.3, wrap: 0.2, ...o })
  }

  leafMat(c: Col, o: Partial<Mat> & RampO = {}) {
    // Warm foliage shades toward crimson or violet, green foliage toward teal.
    const warmish = c[0] > c[1] * 1.05
    const cool: Col = warmish ? (c[2] > c[1] ? [120, 60, 130] : [110, 24, 50]) : lerpC([16, 52, 70], this.deep, 0.4)
    const warm: Col = warmish ? lerpC(this.glow, [255, 236, 190], 0.3) : lerpC(this.glow, [200, 230, 100], this.night ? 0 : 0.4)
    return this.mat(c, { depth: 0.66, lift: this.night ? 0.36 : 0.4, cool: this.night ? undefined : cool, warm, wrap: 0.4, rim: 0.45, ...o })
  }

  // ---------------------------------------------------------------- wood

  /** A tapering, slightly wandering limb. Returns its spine. */
  limb(x: number, y: number, tx: number, ty: number, r0: number, r1: number, m: Mat, bend = 0.15, o: { bias?: number; grad?: number; cast?: number; wob?: number } = {}): Node3[] {
    const dx = tx - x
    const dy = ty - y
    const len = Math.hypot(dx, dy)
    const px = -dy / len
    const py = dx / len
    const wob = o.wob ?? 0.04
    const pts: Node3[] = []
    const n = Math.max(4, Math.ceil(len / 2.5))
    let j = 0
    for (let i = 0; i <= n; i++) {
      const t = i / n
      j = j * 0.5 + this.R(-1, 1) * wob * len * 0.6
      const off = Math.sin(t * Math.PI) * bend * len + (i && i < n ? j : 0)
      pts.push([x + dx * t + px * off, y + dy * t + py * off, r0 + (r1 - r0) * Math.pow(t, 0.8)])
    }
    this.r.tube(pts, m, { streak: r0 > 0.8 ? 0.3 : 0.1, bias: o.bias, grad: o.grad, cast: o.cast, off: 0.8 })
    return pts
  }

  /** Trunk with flared roots. */
  trunk(h: number, r0: number, r1: number, m: Mat, lean = 0, sway = 1): Node3[] {
    const pts: Node3[] = []
    const n = 10
    const ph = this.R(0, 3)
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const y = 3 - (h + 3) * t
      const x = lean * t * t + Math.sin(t * 3.4 + ph) * sway * t
      const flare = Math.max(0, 1 - t / 0.3)
      pts.push([x, y, r0 + (r1 - r0) * t + flare * flare * r0 * 0.55])
    }
    for (const s of [-1, 1]) {
      this.r.tube([[s * r0 * 0.4, -5, r0 * 0.6], [s * r0 * 1.05, -2, r0 * 0.45], [s * (r0 * 1.7 + 0.5), 2, r0 * 0.3]], m, { streak: 0.25, bias: -0.05 })
    }
    this.r.tube(pts, m, { streak: 0.34, grad: -0.3, bias: 0.08 })
    return pts
  }

  // ---------------------------------------------------------------- foliage

  /**
   * One mass of leaves. `pn` is the normal of the larger crown it belongs to,
   * so masses share one light and shadow side.
   */
  clump(x: number, y: number, rx: number, ry: number, m: Mat, o: ClumpO = {}) {
    const r = this.r
    const bias = o.bias ?? 0
    const pn = o.pn ?? [0, 0, 1]
    const pw = o.pw ?? 0.45
    const size = o.size ?? 2.3
    const alt = o.alt ?? m
    const altK = o.altK ?? 0.25
    const round = o.round ?? 0
    const core = this.R(0, 10)
    // Dark core that fills gaps between leaves.
    r.blob(x, y + ry * 0.06, rx * 0.86, ry * 0.84, m, { rough: 0.28, rf: 3, seed: core, bias: bias - (o.star ? 0.26 : 0.2), pn, pw, cast: o.cast ?? 0.5, off: 1.6, soft: 1.2 })
    const count = Math.round(((rx * ry) / (size * size)) * (o.density ?? 5.2))
    const leaves: [number, number, number, number][] = []
    for (let i = 0; i < count; i++) {
      const a = this.R(0, TAU)
      const d = Math.sqrt(this.rng.next()) * 1.02
      const u = Math.cos(a) * d
      const w = Math.sin(a) * d
      const z = Math.sqrt(Math.max(0, 1 - Math.min(1, d * d)))
      const nx = u * (1 - pw) + pn[0] * pw
      const ny = w * (1 - pw) + pn[1] * pw
      const nzz = (z + 0.15) * (1 - pw) + pn[2] * pw
      let v = r.light(nx, ny, nzz, m.wrap) * 0.92 + bias
      v += (nz((x + u * rx) * 0.35 + core, (y + w * ry) * 0.35) - 0.5) * 0.3
      v += this.R(-0.07, 0.07) - Math.max(0, w) * 0.12
      leaves.push([x + u * rx, y + w * ry, v, Math.atan2(w, u)])
    }
    // Dark leaves first, lit leaves on top, like layered brushwork.
    leaves.sort((p, q) => p[2] - q[2])
    const droop = o.droop ?? 0.5
    for (const [lx, ly, v, a] of leaves) {
      const ang = Math.atan2(Math.sin(a) + droop, Math.cos(a)) + this.R(-0.7, 0.7)
      const s = size * this.R(0.75, 1.25)
      const mm = this.rng.next() < altK ? alt : m
      if (o.star) {
        for (let k = -1; k <= 1; k++) r.leaf(lx + Math.cos(ang + k) * s * 0.3, ly + Math.sin(ang + k) * s * 0.3, ang + k * 1.05, s * 1.2, s * 0.66, mm, v + k * 0.02, 0.2)
      } else r.leaf(lx, ly, ang, s * 1.25, s * (round ? 1 : 0.72), mm, v, 0.24, round)
    }
    if (o.bloom) {
      const n = Math.round(count * (o.bloomK ?? 0.3))
      for (let i = 0; i < n; i++) {
        const [lx, ly, v] = leaves[Math.floor(this.R(0.35, 1) * (leaves.length - 1))]
        this.blossom(lx, ly, size * this.R(0.38, 0.55), o.bloom, v + 0.12)
      }
    }
  }

  blossom(x: number, y: number, s: number, m: Mat, v: number, petals = 5) {
    const a0 = this.R(0, TAU)
    for (let k = 0; k < petals; k++) {
      const a = a0 + (k / petals) * TAU
      const cx = Math.cos(a)
      const cy = Math.sin(a)
      this.r.leaf(x + cx * s * 0.55, y + cy * s * 0.55, a, s * 1.15, s * 0.95, m, v + (cx * this.r.lx + cy * this.r.ly) * 0.18, 0.15, 1)
    }
  }

  /** Tufts of grass or moss at the foot of a prop. */
  tuft(x: number, w: number, h: number, n = 10) {
    const b = this.b
    if (b.dressing === 'sand' || b.dressing === 'rock') return
    if (b.dressing === 'snow') {
      this.snowMound(x, w, h * 0.7)
      return
    }
    const m = this.leafMat(lerpC(this.crust, this.crustDark, this.night ? 0.6 : 0.4))
    for (let i = 0; i < n; i++) {
      const px = x + this.R(-w, w)
      const hh = h * this.R(0.45, 0.95)
      const lean = this.R(-0.6, 0.6) + (px - x) * 0.08
      this.r.leaf(px + lean * hh * 0.4, -hh * 0.4 - 1, -Math.PI / 2 + lean, hh * 1.3, 0.9, m, 0.3 + this.R(0, 0.35) + (px - x) * this.L * 0.03, 0.2)
    }
  }

  snowMat() {
    const c = this.b.snow ? col(this.b.snow) : this.crust
    const lut = rampLut([
      [0, lerpC(this.crustDark, this.deep, 0.45)],
      [0.3, lerpC(this.crustDark, [120, 150, 210], 0.3)],
      [0.6, lerpC(c, this.crustDark, 0.25)],
      [0.85, c],
      [1, lerpC(WHITE, this.glow, 0.3)],
    ])
    return mat(lut, { wrap: 0.5, rim: 0.3, tex: 0.06, tf: 0.8, spec: 0.15, shin: 10 })
  }

  snowMound(x: number, w: number, h: number) {
    const m = this.snowMat()
    this.r.blob(x, 0.5, w, h + 1.5, m, { rough: 0.15, rf: 2, bias: 0.1 })
    this.r.blob(x + w * 0.5, 0.8, w * 0.6, h + 0.6, m, { rough: 0.15, bias: 0.1 })
  }

  // ---------------------------------------------------------------- stone

  /**
   * A faceted boulder: a crown plane ringed by side planes, each shaded by its 3D normal.
   */
  boulder(x: number, y: number, w: number, h: number, m: Mat, o: { n?: number; jag?: number; top?: number; cover?: Mat; coverK?: number; strata?: number; cast?: number; bias?: number; cracks?: number } = {}) {
    const n = Math.max(6, o.n ?? 8)
    const jag = o.jag ?? 0.12
    const sq = o.top ?? 0.8
    const bias = o.bias ?? 0
    const gy0 = y - 1.5
    const H = Math.max(1.5, h - 1.5)
    const lean = this.R(-0.3, 0.3)
    const outer: Pt[] = []
    for (let i = 0; i <= n; i++) {
      const end = i === 0 || i === n
      const a = Math.PI * (i / n + (end ? 0 : this.R(-0.22, 0.22) / n))
      const k = end ? 1 : 1 + this.R(-jag, jag * 0.7)
      const ca = -Math.cos(a)
      const ex = Math.sign(ca) * Math.pow(Math.abs(ca), sq)
      const ey = Math.pow(Math.sin(a), sq)
      outer.push([x + (ex * k + lean * ey) * w, gy0 - ey * k * H])
    }
    for (let i = 1; i <= n; i++) outer[i][0] = Math.max(outer[i][0], outer[i - 1][0] + w * 0.03)
    const i0 = Math.max(1, Math.round(n * this.R(0.22, 0.32)))
    const i1 = Math.min(n - 1, Math.round(n * this.R(0.68, 0.78)))
    const ridge: Pt[] = []
    const drop = this.R(0.3, 0.45)
    const slant = this.R(-0.15, 0.15)
    const cnt = i1 - i0
    for (let i = 0; i <= cnt; i++) {
      const [ox, oy] = outer[i0 + i]
      const t = i / cnt
      const inset = 0.7 + 0.15 * Math.sin(t * Math.PI)
      ridge.push([x + (ox - x) * inset + this.R(-0.05, 0.05) * w, Math.min(gy0 - H * 0.25, oy + H * (drop + slant * (t - 0.5) * 2 + Math.sin(t * Math.PI) * 0.12) * this.R(0.85, 1.15))])
    }
    const foot = (px: number): Pt => [px, y + 4]
    const strata = o.strata ?? 0
    const tilt = this.R(-0.25, 0.25)
    const cover = o.cover
    const ck = (o.coverK ?? 0.25) * h
    const seed = this.R(0, 12)
    // Cover depth per column, worked out once.
    const c0 = outer[0][0] - 1
    const cols = cover ? Math.ceil((outer[n][0] - c0 + 1) * 4) + 1 : 0
    const tops = new Float32Array(cols)
    const deps = new Float32Array(cols)
    for (let q = 0; q < cols; q++) {
      const px = c0 + q / 4
      let best = y + 4
      for (let i = 0; i < n; i++) {
        const [ax, ay] = outer[i]
        const [bx, by] = outer[i + 1]
        if (px >= ax && px <= bx) best = Math.min(best, ay + ((by - ay) * (px - ax)) / (bx - ax || 1))
      }
      const drip = Math.sqrt(Math.abs(Math.sin(px * 0.9 + seed + nz(px * 0.5, seed) * 3)))
      tops[q] = best
      deps[q] = ck * (0.3 + nz(px * 0.3 + seed, 2.5) * 1.4) * (0.8 + drip * 0.35 + (fz(px, 7) - 0.5) * 0.15) * clamp01(1.6 - Math.abs(px - x) / w)
    }
    const face = (P: Pt[], nx: number, ny: number, nzz: number, extra = 0) => {
      const gx = P.reduce((s, p) => s + p[0], 0) / P.length
      const gy = P.reduce((s, p) => s + p[1], 0) / P.length
      const pts: Pt[] = P.map((p) => {
        const d = Math.hypot(p[0] - gx, p[1] - gy) || 1
        return [p[0] + ((p[0] - gx) / d) * 0.2, p[1] + ((p[1] - gy) / d) * 0.2]
      })
      this.r.poly(pts, m, {
        n: [nx, ny, nzz],
        bias: bias + extra + this.R(-0.04, 0.04),
        g: [0, -0.25 / h],
        fn: !cover && !strata ? undefined : (s, px, py) => {
          if (cover) {
            const q = Math.max(0, Math.min(cols - 1, Math.round((px - c0) * 4)))
            const depth = deps[q]
            const below = py - tops[q]
            if (below < depth) {
              s.m = cover
              s.ny -= 0.5
              s.v = bias * 0.5 + 0.06 - (below / depth) * 0.3
              return
            }
            if (below < depth + 1.2) s.v -= 0.25 * (1 - (below - depth) / 1.2)
          }
          if (strata) {
            const q = (py + px * tilt) * strata + nz(px * 0.2, py * 0.2) * 1.5
            const f = q - Math.floor(q)
            s.v += f < 0.1 ? -0.14 : Math.sin(Math.floor(q) * 12.9) * 0.06
          }
        },
      })
    }
    this.r.poly([foot(outer[0][0]), ...outer, foot(outer[n][0])], withMat(m, { tex: 0, bump: 0 }), { cast: o.cast, off: 1.2, bias: -0.25 + bias })
    const L = this.L
    const last = cnt
    // Two or three broad front planes.
    const cuts = cnt >= 4 ? [0, Math.round(cnt * this.R(0.3, 0.45)), cnt] : cnt >= 2 ? [0, Math.round(cnt / 2), cnt] : [0, cnt]
    if (cnt >= 4 && w > 8) cuts.splice(2, 0, Math.min(cnt - 1, cuts[1] + Math.max(1, Math.round((cnt - cuts[1]) * 0.6))))
    const feet: Pt[] = ridge.map(([rx]) => [x + (rx - x) * 1.35 + this.R(-0.1, 0.1) * w, gy0 + 0.5])
    const down = (p: Pt): Pt[] => [p, foot(p[0])]
    face([foot(outer[0][0]), ...outer.slice(0, i0 + 1), ridge[0], ...down(feet[0])], -0.8, -0.3, 0.6)
    face([...down(feet[last]).reverse(), ridge[last], ...outer.slice(i1), foot(outer[n][0])], 0.8, -0.3, 0.6)
    for (let c = 0; c < cuts.length - 1; c++) {
      const a = cuts[c]
      const b = cuts[c + 1]
      const t = ((c + 0.5) / (cuts.length - 1)) * 2 - 1
      const nx = t * 0.65 + this.R(-0.15, 0.15)
      const top = ridge.slice(a, b + 1)
      if (H > 6) {
        // A lower chamfer turning under.
        const q = this.R(0.55, 0.75)
        const ma: Pt = [ridge[a][0] + (feet[a][0] - ridge[a][0]) * q, ridge[a][1] + (feet[a][1] - ridge[a][1]) * q]
        const mb: Pt = [ridge[b][0] + (feet[b][0] - ridge[b][0]) * q, ridge[b][1] + (feet[b][1] - ridge[b][1]) * q]
        face([...top, mb, ma], nx, -0.15, 0.85)
        face([ma, mb, ...down(feet[b]), ...down(feet[a]).reverse()], nx, 0.3, 0.85, -0.03)
      } else face([...top, ...down(feet[b]), ...down(feet[a]).reverse()], nx, 0, 0.85)
    }
    // Crown, split once for a less regular top.
    const crown = outer.slice(i0, i1 + 1)
    face([...crown, ...ridge.slice().reverse()], L * 0.2, -0.85, 0.55)
    if (!cover && h > 5) {
      this.r.path(ridge, 0.4, Raster.at(m, 1), 0.4, true)
      const k = L > 0 ? last : 0
      this.r.line(ridge[k][0], ridge[k][1], (ridge[k][0] + feet[k][0]) / 2, (ridge[k][1] + feet[k][1]) / 2, 0.4, Raster.at(m, 0.95), 0.35, 0.1, true)
    }
    const cracks = o.cracks ?? 1
    for (let k = 0; k < cracks; k++) {
      const p = ridge[this.rng.int(ridge.length)]
      this.crack(p[0] + this.R(-1, 1), p[1] + 0.5, Math.PI / 2 + this.R(-0.5, 0.5), h * 0.3, m, 0.35)
    }
    if (cover && h > 5) {
      // Soften the silhouette of the cover.
      for (let i = i0; i < i1; i++) {
        const [ax, ay] = outer[i]
        const [bx, by] = outer[i + 1]
        const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.9)
        for (let q = 0; q < steps; q++) {
          const t = q / steps
          const px = ax + (bx - ax) * t
          const py = ay + (by - ay) * t
          const u = (px - x) / w
          this.r.leaf(px, py + 0.5, this.R(-0.3, 0.3), 2.2, 1.5, cover, this.r.light(u, -0.9, 0.5, 0.4) * 0.9 + bias * 0.5, 0.12, 1)
        }
      }
    }
    return outer
  }

  crack(x: number, y: number, a: number, len: number, m: Mat, w = 0.45) {
    const pts: Pt[] = [[x, y]]
    const n = 4
    for (let i = 0; i < n; i++) {
      a += this.R(-0.5, 0.5)
      x += (Math.cos(a) * len) / n
      y += (Math.sin(a) * len) / n
      pts.push([x, y])
    }
    this.r.path(pts.map(([px, py]) => [px + this.L * 0.3, py + 0.25] as Pt), w, Raster.at(m, 0.9), 0.35, true, 0.3)
    this.r.path(pts, w, Raster.at(m, 0), 0.75, true, 0.3)
  }

  /** A turned solid (urn, column, cap) from a radius profile over height. */
  lathe(cx: number, y0: number, y1: number, maxR: number, prof: (t: number) => number, m: Mat, o: { tilt?: number; cast?: number; fn?: (s: Raster['s'], t: number, u: number, th: number) => void } = {}) {
    const H = y0 - y1
    const tilt = o.tilt ?? 0.18
    const pad = maxR * tilt + 0.5
    this.r.field(cx - maxR - 1, y1 - pad, cx + maxR + 1, y0 + pad, m, (x, y, s) => {
      let t = (y0 - y) / H
      const dx = x - cx
      let rad = prof(clamp01(t))
      const u0 = Math.max(-1, Math.min(1, dx / Math.max(rad, 0.1)))
      // Rings bow downward toward the viewer.
      t = (y0 - (y - Math.sqrt(1 - u0 * u0) * rad * tilt)) / H
      const tt = clamp01(t)
      rad = prof(tt)
      s.d = Math.max(Math.abs(dx) - rad, -t * H, (t - 1) * H)
      if (s.d > 0.5) return
      const u = Math.max(-1, Math.min(1, dx / Math.max(rad, 0.05)))
      const e = 0.02
      const slope = (prof(clamp01(tt + e)) - prof(clamp01(tt - e))) / (2 * e * H)
      const z = Math.sqrt(1 - u * u)
      const th = Math.asin(u)
      s.n(u, slope * 1.1 + 0.05, z + 0.05)
      if (o.fn) o.fn(s, tt, u, th)
    }, { cast: o.cast })
  }

  /** A dressed stone block seen slightly from above. */
  block(x0: number, y0: number, x1: number, y1: number, m: Mat, o: { top?: number; bias?: number; chip?: number; cast?: number; bevel?: number } = {}) {
    const c = o.chip ?? 0.4
    const j = () => this.R(0, c)
    const pts: Pt[] = [[x0 + j(), y0], [x1 - j(), y0], [x1, y0 + j()], [x1, y1 - j() * 0.5], [x1 - j() * 0.5, y1], [x0 + j() * 0.5, y1], [x0, y1 - j() * 0.5], [x0, y0 + j()]]
    this.r.poly(pts, m, { n: [this.L * 0.25, -0.1, 1], bevel: o.bevel ?? 0.7, bevelK: 1.6, bias: o.bias ?? 0, g: [(this.L * 0.25) / Math.max(4, x1 - x0), -0.02], cast: o.cast, off: 1 })
    if (o.top) {
      const t = o.top
      this.r.poly([[x0 + 0.2, y0 + 0.1], [x0 + t, y0 - t], [x1 - t, y0 - t], [x1 - 0.2, y0 + 0.1]], m, { n: [0, -1, 0.5], bias: (o.bias ?? 0) + 0.1 })
    }
  }

  /** Creeping moss or ivy over what is painted. */
  moss(x: number, y: number, rx: number, ry: number, m: Mat, n = 30, v0 = 0.45) {
    for (let i = 0; i < n; i++) {
      const a = this.R(0, TAU)
      const d = Math.sqrt(this.rng.next())
      const px = x + Math.cos(a) * d * rx
      const py = y + Math.sin(a) * d * ry
      const v = v0 + ((px - x) / rx) * this.L * 0.2 - ((py - y) / ry) * 0.2 + this.R(-0.1, 0.1)
      this.r.leaf(px, py, this.R(0, TAU), this.R(1, 1.9), this.R(0.8, 1.3), m, v, 0.2, 1)
    }
  }

  vine(x: number, y: number, len: number, m: Mat, dir = 1) {
    const stem = Raster.at(m, 0.15)
    let px = x
    let py = y
    const ph = this.R(0, 6)
    for (let i = 0; i < len; i += 1) {
      const nx = x + Math.sin(i * 0.45 + ph) * 1.1
      const ny = y + i * dir
      this.r.line(px, py, nx, ny, 0.4, stem)
      px = nx
      py = ny
      if (this.rng.next() < 0.75) {
        const s = this.rng.next() < 0.5 ? -1 : 1
        const k = 1 - (i / len) * 0.5
        this.r.leaf(px + s * 0.7, py, s > 0 ? 0.5 : Math.PI - 0.5, 1.9 * k + 0.4, 1.4 * k + 0.3, m, 0.4 + s * this.L * 0.18 + this.R(-0.1, 0.15), 0.25, 1)
      }
    }
  }
}

export interface ClumpO {
  bias?: number
  pn?: [number, number, number]
  pw?: number
  size?: number
  alt?: Mat
  altK?: number
  round?: number
  density?: number
  cast?: number
  droop?: number
  star?: boolean
  bloom?: Mat
  bloomK?: number
}
