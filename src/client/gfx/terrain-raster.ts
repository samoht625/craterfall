import type { GameState } from '../../shared/game'
import { Rng, clamp } from '../../shared/math'
import { CANDY, DIRT, EMPTY, GLUE, H, ICE, LEAF, METAL, RUBBER, SCORCH, SOIL, TAR, W, generateTerrain, worldRect } from '../../shared/terrain'
import { canvas, fbm, fbmTile, hash, hex, noise, rgb, sample, type Biome, type RGB } from './biome'

export const PAD_X = 360
export const PAD_B = 320
const TW = W + PAD_X * 2
const TH = H + PAD_B

/** Raster terrain used when WebGL2 is unavailable. */
export class RasterTerrain {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private img: ImageData
  private base: Uint8ClampedArray
  private origin = new Int16Array(W)
  private crustH = new Uint8Array(W)
  private biome!: Biome
  private edgeTop = [0, 0]
  private relief = fbmTile(11, 8, 3)
  private fineTile = fbmTile(23, 64, 2)
  private lightDir = -1
  private sunCol: RGB = [255, 240, 210]
  private skyCol: RGB = [120, 160, 220]
  private seed = 0
  /** Live top surface per column. */
  readonly surface = new Int16Array(W)

  constructor(private readonly scenic = false) {
    ;[this.canvas, this.ctx] = canvas(TW, TH)
    this.img = this.ctx.createImageData(TW, TH)
    this.base = new Uint8ClampedArray(TW * TH * 4)
  }

  setup(state: GameState, biome: Biome, lightDir = -1) {
    this.biome = biome
    this.lightDir = lightDir
    this.sunCol = hex(biome.glow)
    this.skyCol = hex(biome.sky[1])
    this.seed = state.seed & 0xffff
    const pristine = generateTerrain(state.options.terrain, new Rng(state.seed))
    for (let x = 0; x < W; x++) {
      this.origin[x] = pristine.surface(x)
      this.crustH[x] = Math.round((biome.dressing === 'snow' ? 9 : biome.dressing === 'sand' ? 5 : 7) + noise(x * 0.08, 1, this.seed) * 5)
    }
    this.edgeTop = [this.origin[0], this.origin[W - 1]]
    this.paintGeology()
    this.img.data.set(this.base)
    // Carve the sky out of the extensions.
    const d = this.img.data
    for (let tx = 0; this.scenic && tx < TW; tx++) {
      const x = tx - PAD_X
      if (x >= 0 && x < W) continue
      const top = this.extTop(x)
      for (let y = 0; y < TH; y++) {
        const o = (y * TW + tx) * 4
        if (y < top) {
          d[o + 3] = 0
          continue
        }
        const depth = y - top
        const ch = 6 + noise(x * 0.08, 1, this.seed) * 5
        if (depth < ch + 6) {
          this.shadeCrust(d, o, depth, ch, x, y)
          if (depth < 2) this.rim(d, o, depth === 0 ? 0.3 : 0.12)
        }
      }
    }
    this.ctx.putImageData(this.img, 0, 0)
    this.paint(state, 0, 0, W - 1, H - 1)
  }

  private rim(d: Uint8ClampedArray, o: number, a: number) {
    const sun = this.sunCol
    d[o] += (sun[0] - d[o]) * a
    d[o + 1] += (sun[1] - d[o + 1]) * a
    d[o + 2] += (sun[2] - d[o + 2]) * a
  }

  private extTop(x: number) {
    const left = x < 0
    const e = left ? this.edgeTop[0] : this.edgeTop[1]
    const dist = left ? -x : x - W + 1
    const slope = left ? (this.origin[0] - this.origin[30]) / 30 : (this.origin[W - 1] - this.origin[W - 31]) / 30
    const ease = Math.min(1, dist / 120)
    const wob = (noise(dist * 0.012, left ? 3 : 8, this.seed) - 0.5) * 70 * ease
    return Math.round(clamp(e + slope * dist * 0.6 * (1 - ease * 0.5) + wob - ease * 10, 120, H - 60))
  }

  private paintGeology() {
    const b = this.biome
    const s = this.seed
    const [gc, g] = canvas(TW, TH)
    const im = g.createImageData(TW, TH)
    const out = im.data
    // Low-resolution warp field.
    const step = 4
    const fw = Math.ceil(TW / step) + 2
    const fh = Math.ceil(TH / step) + 2
    const warp = new Float32Array(fw * fh)
    const grain = new Float32Array(fw * fh)
    for (let j = 0; j < fh; j++)
      for (let i = 0; i < fw; i++) {
        warp[j * fw + i] = fbm(i * 0.018, j * 0.03, s, 3)
        grain[j * fw + i] = fbm(i * 0.12, j * 0.16, s + 5, 2)
      }
    const top = new Float32Array(TW)
    for (let tx = 0; tx < TW; tx++) {
      const x = tx - PAD_X
      top[tx] = x >= 0 && x < W ? this.origin[x] : this.extTop(x)
    }
    const layers = b.soil
    const R = this.relief
    const F = this.fineTile
    const L = this.lightDir
    const sun = this.sunCol
    // Slope shading: faces turned toward the sun catch light.
    const face = new Float32Array(TW)
    for (let tx = 0; tx < TW; tx++) {
      const a = top[Math.max(0, tx - 10)]
      const z = top[Math.min(TW - 1, tx + 10)]
      face[tx] = clamp(((z - a) / 20) * L * 1.6, -0.5, 0.5)
    }
    for (let y = 0; y < TH; y++) {
      const j = y >> 2
      const fy = (y & 3) / 4
      for (let tx = 0; tx < TW; tx++) {
        const i = tx >> 2
        const fx = (tx & 3) / 4
        const k = j * fw + i
        const w0 = warp[k] + (warp[k + 1] - warp[k]) * fx
        const w1 = warp[k + fw] + (warp[k + fw + 1] - warp[k + fw]) * fx
        const wv = w0 + (w1 - w0) * fy
        const g0 = grain[k] + (grain[k + 1] - grain[k]) * fx
        const g1 = grain[k + fw] + (grain[k + fw + 1] - grain[k + fw]) * fx
        const gv = g0 + (g1 - g0) * fy
        const depth = Math.max(0, y - top[tx])
        const band = y * 0.55 + depth * 0.45 + (wv - 0.5) * 220 + (gv - 0.5) * 10 + tx * 0.08
        const thick = 46
        const li = Math.floor(band / thick)
        const lf = band / thick - li
        const c = layers[Math.floor(hash(li, 3, s) * layers.length)]
        const n = layers[Math.floor(hash(li + 1, 3, s) * layers.length)]
        const blend = lf * lf * (3 - 2 * lf) * 0.6
        const seam = lf < 0.05 ? 0.8 : lf > 0.92 ? 1.1 : 0.96 + lf * 0.08
        const tone = 0.9 + hash(li, 8, s) * 0.2
        const rockT = clamp((depth - 30) / 240 + (wv - 0.5) * 1.2, 0, 1)
        const deepT = clamp((depth - 90) / 460, 0, 0.9)
        const fine = (hash(tx, y, s) - 0.5) * 8
        const topsoil = depth < 22 ? 0.82 + depth * 0.008 : 1
        const h0 = sample(R, tx, y)
        const h1 = sample(R, tx + L, y - 1)
        const bump = clamp((h0 - h1) * 5 + (sample(F, tx, y) - 0.5) * 0.12, -0.12, 0.12) * (0.4 + rockT * 0.6)
        const strata = Math.sin(band * 0.9) * 0.025
        const slopeLight = face[tx] * 0.45 * clamp(1 - depth / 160, 0, 1)
        const shade = seam * tone * topsoil * (0.92 + gv * 0.18) * (1 + bump + strata + slopeLight) * (1 - clamp(depth / 360, 0, 0.36))
        const warm = Math.max(0, slopeLight) * 0.6
        const o = (y * TW + tx) * 4
        for (let q = 0; q < 3; q++) {
          let v = c[q] + (n[q] - c[q]) * blend
          v += (b.rock[q] - v) * rockT * 0.7
          v += (b.deep[q] - v) * deepT
          v += (sun[q] - v) * warm
          out[o + q] = v * shade + fine
        }
        out[o + 3] = 255
      }
    }
    g.putImageData(im, 0, 0)

    const rng = new Rng(this.seed * 31 + 7)
    // Rock facets.
    for (let i = 0; i < 120; i++) {
      const tx = rng.range(0, TW)
      const y = top[Math.floor(tx)] + rng.range(30, 520)
      if (y > TH) continue
      const r = rng.range(8, 26)
      const fade = clamp(1 - (y - top[Math.floor(tx)]) / 600, 0.2, 1)
      g.fillStyle = rgb(b.deep, 0.12 * fade)
      g.beginPath()
      const n = 5 + rng.int(3)
      const pts: [number, number][] = []
      for (let p = 0; p < n; p++) {
        const a = (p / n) * Math.PI * 2
        pts.push([tx + Math.cos(a) * r * rng.range(0.8, 1.5), y + Math.sin(a) * r * rng.range(0.4, 0.7)])
      }
      pts.forEach(([px, py], p) => (p ? g.lineTo(px, py) : g.moveTo(px, py)))
      g.closePath()
      g.fill()
      g.strokeStyle = rgb(b.stone, 0.12 * fade)
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(pts[Math.floor(n / 2)][0], pts[Math.floor(n / 2)][1])
      for (let p = Math.floor(n / 2) + 1; p < n; p++) g.lineTo(pts[p][0], pts[p][1])
      g.stroke()
    }
    // Embedded stones in loose clusters.
    for (let cl = 0; cl < 70; cl++) {
      const cx = rng.range(0, TW)
      const cd = rng.range(24, 420)
      const count = 2 + rng.int(5)
      for (let i = 0; i < count; i++) {
        const tx = clamp(cx + rng.range(-30, 30), 0, TW - 1)
        const depth = cd + rng.range(-12, 12)
        const y = top[Math.floor(tx)] + depth
        if (y > TH) continue
        const r = rng.next() < 0.15 ? rng.range(4, 7) : rng.range(1.2, 3)
        const fade = clamp(1 - depth / 480, 0.2, 1)
        const st = [0, 1, 2].map((q) => (b.stone[q] * 0.6 + b.rock[q] * 0.4) * fade + b.deep[q] * (1 - fade)) as RGB
        const pts: [number, number][] = []
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + rng.range(-0.3, 0.3)
          const rr = r * rng.range(0.7, 1.2)
          pts.push([tx + Math.cos(a) * rr * 1.3, y + Math.sin(a) * rr * 0.8])
        }
        const poly = (dx: number, dy: number) => {
          g.beginPath()
          pts.forEach(([px, py], k) => (k ? g.lineTo(px + dx, py + dy) : g.moveTo(px + dx, py + dy)))
          g.closePath()
        }
        g.fillStyle = rgb(b.deep, 0.3 * fade)
        poly(0.7, 1)
        g.fill()
        g.fillStyle = rgb(st, 0.6)
        poly(0, 0)
        g.fill()
        g.fillStyle = `rgba(255,255,255,${0.1 * fade})`
        g.fillRect(tx - r * 0.5, y - r * 0.5, r * 0.8, Math.max(0.6, r * 0.25))
      }
    }
    // Mineral flecks.
    for (let i = 0; i < 700; i++) {
      const tx = rng.range(0, TW)
      const depth = rng.range(20, 500)
      const y = top[Math.floor(tx)] + depth
      g.fillStyle = rgb(b.fleck, rng.range(0.08, 0.3) * clamp(1 - depth / 600, 0.2, 1))
      g.fillRect(tx, y, rng.range(0.8, 1.8), rng.range(0.8, 1.4))
    }
    // Cracks and veining through deeper rock.
    g.lineCap = 'round'
    for (let i = 0; i < 90; i++) {
      let x = rng.range(0, TW)
      const depth = rng.range(40, 400)
      let y = top[Math.floor(x)] + depth
      const fade = clamp(1 - depth / 520, 0.2, 1)
      const vein = rng.next() < 0.2
      const pts: [number, number][] = [[x, y]]
      for (let k = 0; k < 6; k++) {
        x += rng.range(-6, 6)
        y += rng.range(2, 8)
        pts.push([x, y])
      }
      g.beginPath()
      pts.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py)))
      g.strokeStyle = vein ? rgb(b.fleck, 0.22 * fade) : rgb(b.deep, 0.3 * fade)
      g.lineWidth = vein ? 1.2 : 1
      g.stroke()
    }
    if (b.id === 'twilight' || b.id === 'arctic') {
      for (let i = 0; i < 16; i++) {
        const tx = rng.range(0, TW)
        const depth = rng.range(90, 360)
        const y = top[Math.floor(tx)] + depth
        const r = rng.range(3, 5.5)
        const gl = g.createRadialGradient(tx, y, 0, tx, y, r * 4)
        gl.addColorStop(0, rgb(b.fleck, 0.25))
        gl.addColorStop(1, rgb(b.fleck, 0))
        g.fillStyle = gl
        g.fillRect(tx - r * 4, y - r * 4, r * 8, r * 8)
        for (let k = -1; k <= 1; k++) {
          const len = r * (k ? 1.2 : 1.8)
          const ex = tx + k * r * 0.9
          g.fillStyle = rgb(b.fleck, k ? 0.4 : 0.6)
          g.beginPath()
          g.moveTo(tx + k * r * 0.3 - r * 0.25, y + r * 0.5)
          g.lineTo(ex, y - len)
          g.lineTo(tx + k * r * 0.3 + r * 0.25, y + r * 0.5)
          g.fill()
        }
      }
    }
    // Roots under the crust.
    if (b.dressing === 'grass' || b.dressing === 'moss') {
      g.strokeStyle = rgb(b.deep, 0.25)
      g.lineWidth = 0.8
      for (let i = 0; i < 220; i++) {
        const tx = rng.range(0, TW)
        let x = tx
        let y = top[Math.floor(tx)] + 6
        g.beginPath()
        g.moveTo(x, y)
        for (let k = 0; k < 4; k++) {
          x += rng.range(-3, 3)
          y += rng.range(2, 5)
          g.lineTo(x, y)
        }
        g.stroke()
      }
    }
    this.base.set(g.getImageData(0, 0, gc.width, gc.height).data)
  }

  private shadeCrust(d: Uint8ClampedArray, o: number, depth: number, ch: number, x: number, y: number) {
    const b = this.biome
    if (depth >= ch) {
      // Underside shadow.
      const f = 1 - (depth - ch) / 6
      const k = 1 - f * 0.35
      d[o] *= k
      d[o + 1] *= k
      d[o + 2] *= k
      return
    }
    const t = depth / ch
    const n = (hash(x, y, 99) - 0.5) * 12 + (sample(this.fineTile, x, y) - 0.5) * 40
    const blade = b.dressing === 'grass' || b.dressing === 'moss' ? hash(x, 0, 98) * 0.35 : 0
    const tt = clamp(t - blade * 0.4, 0, 1)
    const c0 = tt < 0.3 ? b.crustLight : b.crust
    const c1 = tt < 0.3 ? b.crust : b.crustDark
    const f = tt < 0.3 ? tt / 0.3 : (tt - 0.3) / 0.7
    for (let q = 0; q < 3; q++) d[o + q] = c0[q] + (c1[q] - c0[q]) * f + n
  }

  paint(state: GameState, x0: number, y0: number, x1: number, y1: number) {
    const M = 10
    const r = x0 <= x1 ? worldRect(x0 - M, y0 - M, x1 + M, H - 1) : null
    if (!r || !Number.isFinite(y1) || state.terrain.data.length !== W * H) return
    // Cavities below a change may open to the sky, so repaint to the bottom.
    ;({ x0, y0, x1, y1 } = r)
    const src = state.terrain.data
    const out = this.img.data
    const base = this.base
    const b = this.biome
    const solid = (x: number, y: number) => y >= H || (y >= 0 && src[y * W + clamp(x, 0, W - 1)] !== EMPTY)
    for (let x = x0; x <= x1; x++) this.surface[x] = state.terrain.surface(x)
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x
        const o = (y * TW + x + PAD_X) * 4
        const v = src[i]
        if (v === EMPTY) {
          if (y > this.origin[x] && y > this.surface[x]) {
            // Enclosed tunnels read as dark earth behind the cut.
            out[o] = base[o] * 0.3 + b.deep[0] * 0.3
            out[o + 1] = base[o + 1] * 0.3 + b.deep[1] * 0.3
            out[o + 2] = base[o + 2] * 0.3 + b.deep[2] * 0.3
            out[o + 3] = 255
          } else if (y > this.origin[x] + 2) {
            // Fresh craters show a receding back wall of earth.
            const into = y - this.origin[x]
            const floorGap = this.surface[x] - y
            const wall = clamp(1 - floorGap / 46, 0, 1) * clamp(into / 20, 0, 1)
            if (wall > 0.02) {
              const sh = 0.28 + wall * 0.22 + (sample(this.relief, x, y) - 0.5) * 0.15
              out[o] = base[o] * sh + b.deep[0] * 0.25
              out[o + 1] = base[o + 1] * sh + b.deep[1] * 0.25
              out[o + 2] = base[o + 2] * sh + b.deep[2] * 0.25
              out[o + 3] = 255 * clamp(wall * 1.6, 0, 1)
            } else out[o + 3] = 0
          } else out[o + 3] = 0
          continue
        }
        let r = base[o]
        let g = base[o + 1]
        let bl = base[o + 2]
        const depth = y - this.origin[x]
        const ch = this.crustH[x]
        if (v === SOIL && depth >= 0 && depth < ch + 6 && src[this.origin[x] * W + x] === SOIL) {
          out[o] = r
          out[o + 1] = g
          out[o + 2] = bl
          this.shadeCrust(out, o, depth, ch, x, y)
          r = out[o]
          g = out[o + 1]
          bl = out[o + 2]
        } else if (v >= RUBBER) {
          const m = this.material(v, x, y)
          r = m[0]
          g = m[1]
          bl = m[2]
        } else if (v === DIRT) {
          const h0 = sample(this.relief, x * 2, y * 2)
          const n = h0 * 0.4 + 0.75 + (h0 - sample(this.relief, x * 2 + this.lightDir * 2, y * 2 - 2)) * 4 + (hash(x, y, 5) - 0.5) * 0.1
          r = b.dirt[0] * n
          g = b.dirt[1] * n
          bl = b.dirt[2] * n
        } else if (v === SCORCH) {
          const n = 0.22 + hash(x, y, 8) * 0.12
          r = r * n + 14
          g = g * n + 10
          bl = bl * n + 10
        }
        // Distance to open air in four directions for bevel and scorch falloff.
        let up = 9
        let side = 9
        let down = 9
        const interior = y > this.surface[x] + 8 && solid(x, y - 8) && solid(x, y + 8) && solid(x - 8, y) && solid(x + 8, y) && solid(x, y - 4) && solid(x, y + 4) && solid(x - 4, y) && solid(x + 4, y)
        if (!interior) for (let k = 1; k <= 8; k++) {
          if (up === 9 && !solid(x, y - k)) up = k
          if (down === 9 && !solid(x, y + k)) down = k
          if (side === 9 && (!solid(x - k, y) || !solid(x + k, y))) side = k
          if (up < 9 && side < 9 && down < 9) break
        }
        const near = Math.min(up, side, down)
        if (v === SOIL && near < 9 && depth >= ch) {
          // Charred falloff next to scorched rims.
          let charred = false
          for (let k = 1; k < near && !charred; k++) {
            if (up === near && src[(y - k) * W + x] === SCORCH) charred = true
            else if (side === near && (src[y * W + Math.max(0, x - k)] === SCORCH || src[y * W + Math.min(W - 1, x + k)] === SCORCH)) charred = true
            else if (down === near && y + k < H && src[(y + k) * W + x] === SCORCH) charred = true
          }
          if (charred) {
            const f = 0.35 + (near / 9) * 0.65
            r *= f
            g *= f * 0.97
            bl *= f * 0.95
          }
        }
        if (up <= 4 && v !== SCORCH) {
          const a = up === 1 ? 0.4 : up === 2 ? 0.2 : up === 3 ? 0.1 : 0.05
          r = r + (this.sunCol[0] - r) * a
          g = g + (this.sunCol[1] - g) * a
          bl = bl + (this.sunCol[2] - bl) * a
        } else if (side <= 3 && v !== SCORCH) {
          const lit = !solid(x + this.lightDir * side, y)
          const k = lit ? 1.22 - side * 0.04 : 0.76 + side * 0.05
          r *= k
          g *= k
          bl *= k
        } else if (down <= 3 && v !== SCORCH) {
          r *= 0.72
          g *= 0.72
          bl *= 0.75
        }
        // Warm key light near the surface fading into cool sky-tinted shadow.
        const fromTop = y - this.surface[x]
        if (fromTop < 120 && fromTop >= 0) {
          const a = (1 - fromTop / 120) * 0.07
          r += (this.sunCol[0] - r) * a
          g += (this.sunCol[1] - g) * a
          bl += (this.sunCol[2] - bl) * a
        } else if (fromTop > 120) {
          const a = Math.min(0.12, (fromTop - 120) / 1200)
          r += (this.skyCol[0] * 0.4 - r) * a
          g += (this.skyCol[1] * 0.4 - g) * a
          bl += (this.skyCol[2] * 0.5 - bl) * a
        }
        out[o] = r
        out[o + 1] = g
        out[o + 2] = bl
        // Soften stair-stepped silhouettes.
        let alpha = 255
        if (near === 1) {
          let n = 0
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (solid(x + dx, y + dy)) n++
          if (n < 6) alpha = 150 + n * 18
        }
        out[o + 3] = alpha
      }
    }
    if (this.scenic) {
      this.ctx.putImageData(this.img, 0, 0, x0 + PAD_X, y0, x1 - x0 + 1, y1 - y0 + 1)
      return
    }
    // Pad the edges with real edge pixels so filtering shows no seam.
    const copy = (to: number, from: number) => {
      out[to] = out[from]
      out[to + 1] = out[from + 1]
      out[to + 2] = out[from + 2]
      out[to + 3] = out[from + 3]
    }
    for (let y = y0; y <= y1; y++) {
      const row = y * TW * 4
      if (x0 === 0) for (let k = 1; k <= 4; k++) copy(row + (PAD_X - k) * 4, row + PAD_X * 4)
      if (x1 === W - 1) for (let k = 0; k < 4; k++) copy(row + (PAD_X + W + k) * 4, row + (PAD_X + W - 1) * 4)
    }
    const last = (H - 1) * TW * 4
    for (let k = 0; k < 4; k++) out.copyWithin((H + k) * TW * 4 + (PAD_X + x0 - 4) * 4, last + (PAD_X + x0 - 4) * 4, last + (PAD_X + x1 + 5) * 4)
    this.ctx.putImageData(this.img, 0, 0, x0 + PAD_X - 4, y0, x1 - x0 + 9, y1 - y0 + 5)
  }

  private mat: RGB = [0, 0, 0]
  private material(v: number, x: number, y: number): RGB {
    const m = this.mat
    const n = sample(this.relief, x, y)
    let r = 0
    let g = 0
    let b = 0
    switch (v) {
      case RUBBER: {
        const stripe = ((x + y) >> 3) & 1 ? 1 : 0.9
        r = 236 * stripe; g = 98 * stripe; b = 160 * stripe
        break
      }
      case GLUE: {
        const bubble = sample(this.fineTile, x, y) > 0.68 ? 1.15 : 1
        r = 196 * bubble; g = 206 * bubble; b = 96 * bubble
        break
      }
      case ICE: {
        const facet = (sample(this.relief, x * 3, y) - 0.5) * 80 + (((x - y * 2) & 31) < 2 ? 40 : 0)
        r = 150 + facet; g = 210 + facet * 0.6; b = 245 + facet * 0.3
        break
      }
      case TAR:
        r = 34; g = 30; b = 34
        break
      case METAL: {
        const px = x % 16
        const py = y % 10
        const rivet = (px === 2 || px === 13) && (py === 2 || py === 7) ? 40 : 0
        const edge = px === 0 || py === 0 ? -40 : px === 1 || py === 1 ? 20 : 0
        const k = 128 + edge + rivet + (hash(x >> 4, Math.floor(y / 10), 3) - 0.5) * 24
        r = k; g = k + 6; b = k + 16
        break
      }
      case LEAF: {
        const k = sample(this.fineTile, x, y)
        r = 40 + k * 70; g = 110 + k * 100; b = 50 + k * 30
        break
      }
      case CANDY: {
        const st = ((x + y) >> 2) & 1
        r = 250; g = st ? 236 : 110; b = st ? 240 : 160
        break
      }
      default:
        r = this.biome.dirt[0]; g = this.biome.dirt[1]; b = this.biome.dirt[2]
    }
    const sh = 0.82 + n * 0.36 + (n - sample(this.relief, x + this.lightDir, y - 1)) * 5
    m[0] = r * sh
    m[1] = g * sh
    m[2] = b * sh
    return m
  }

  draw(c: CanvasRenderingContext2D, view: { x0: number; x1: number; y1: number }) {
    if (!this.scenic) {
      c.drawImage(this.canvas, PAD_X, 0, W, H, 0, 0, W, H)
      return
    }
    c.drawImage(this.canvas, -PAD_X, 0)
    const right = W + PAD_X
    // Mirror extensions if the viewport reaches past them.
    for (let k = 0; k < 16 && -PAD_X - k * PAD_X > view.x0; k++) {
      c.save()
      c.translate(-PAD_X - k * PAD_X, 0)
      if (k % 2 === 0) c.scale(-1, 1)
      else c.translate(-PAD_X, 0)
      c.drawImage(this.canvas, 0, 0, PAD_X, TH, 0, 0, PAD_X, TH)
      c.restore()
    }
    for (let k = 0; k < 16 && right + k * PAD_X < view.x1; k++) {
      c.save()
      c.translate(right + k * PAD_X, 0)
      if (k % 2 === 0) {
        c.translate(PAD_X, 0)
        c.scale(-1, 1)
      }
      c.drawImage(this.canvas, TW - PAD_X, 0, PAD_X, TH, 0, 0, PAD_X, TH)
      c.restore()
    }
    if (view.y1 > TH) {
      c.fillStyle = rgb(this.biome.deep)
      c.fillRect(view.x0 - 10, TH - 1, view.x1 - view.x0 + 20, view.y1 - TH + 20)
    }
  }
}
