import type { GameState } from '../../shared/game'
import { Rng, clamp } from '../../shared/math'
import { DIRT, EMPTY, H, SCORCH, SOIL, W, generateTerrain } from '../../shared/terrain'
import { canvas, fbm, hash, noise, rgb, type Biome, type RGB } from './biome'

export const PAD_X = 360
export const PAD_B = 320
const TW = W + PAD_X * 2
const TH = H + PAD_B

interface Tuft {
  x: number
  y: number
  h: number
  k: number
}

/** Paints the destructible terrain plus decorative extensions beyond the playfield. */
export class TerrainLayer {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private img: ImageData
  private base: Uint8ClampedArray
  private origin = new Int16Array(W)
  private crustH = new Uint8Array(W)
  private biome!: Biome
  private tufts: Tuft[] = []
  private edgeTop = [0, 0]
  private seed = 0
  private data: Uint8Array = new Uint8Array(0)
  /** Live top surface per column. */
  readonly surface = new Int16Array(W)

  constructor() {
    ;[this.canvas, this.ctx] = canvas(TW, TH)
    this.img = this.ctx.createImageData(TW, TH)
    this.base = new Uint8ClampedArray(TW * TH * 4)
  }

  setup(state: GameState, biome: Biome) {
    this.biome = biome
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
    for (let tx = 0; tx < TW; tx++) {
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
        if (depth < ch + 6) this.shadeCrust(d, o, depth, ch, x, y)
      }
    }
    this.ctx.putImageData(this.img, 0, 0)
    this.data = state.terrain.data
    this.paint(state, 0, 0, W - 1, H - 1)
    this.tufts = []
    for (let x = -PAD_X; x < W + PAD_X; x += 3) {
      const r = hash(x, 7, this.seed)
      if (r < (biome.dressing === 'sand' ? 0.82 : biome.dressing === 'snow' ? 0.7 : 0.35)) continue
      const y = x >= 0 && x < W ? this.origin[x] : this.extTop(x)
      this.tufts.push({ x, y, h: 2.5 + hash(x, 9, this.seed) * 4.5, k: hash(x, 11, this.seed) })
    }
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
        const seam = lf < 0.04 ? 0.86 : lf > 0.9 ? 1.06 : 1
        const rockT = clamp((depth - 30) / 240 + (wv - 0.5) * 1.2, 0, 1)
        const deepT = clamp((depth - 90) / 460, 0, 0.9)
        const fine = (hash(tx, y, s) - 0.5) * 10
        const topsoil = depth < 22 ? 0.82 + depth * 0.008 : 1
        const shade = seam * topsoil * (0.9 + gv * 0.22) * (1 - clamp(depth / 360, 0, 0.32))
        const o = (y * TW + tx) * 4
        for (let q = 0; q < 3; q++) {
          let v = c[q] + (n[q] - c[q]) * blend
          v += (b.rock[q] - v) * rockT * 0.7
          v += (b.deep[q] - v) * deepT
          out[o + q] = v * shade + fine
        }
        out[o + 3] = 255
      }
    }
    g.putImageData(im, 0, 0)

    const rng = new Rng(this.seed * 31 + 7)
    // Rock facets.
    for (let i = 0; i < 260; i++) {
      const tx = rng.range(0, TW)
      const y = top[Math.floor(tx)] + rng.range(30, 520)
      if (y > TH) continue
      const r = rng.range(8, 26)
      const fade = clamp(1 - (y - top[Math.floor(tx)]) / 600, 0.2, 1)
      g.fillStyle = rgb(b.deep, 0.16 * fade)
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
      g.fillStyle = rgb(b.fleck, rng.range(0.15, 0.5) * clamp(1 - depth / 600, 0.2, 1))
      g.fillRect(tx, y, rng.range(0.8, 1.8), rng.range(0.8, 1.4))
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
    const n = (hash(x, y, 99) - 0.5) * 16
    const c0 = t < 0.3 ? b.crustLight : b.crust
    const c1 = t < 0.3 ? b.crust : b.crustDark
    const f = t < 0.3 ? t / 0.3 : (t - 0.3) / 0.7
    for (let q = 0; q < 3; q++) d[o + q] = c0[q] + (c1[q] - c0[q]) * f + n
  }

  paint(state: GameState, x0: number, y0: number, x1: number, y1: number) {
    const M = 10
    x0 = Math.max(0, x0 - M)
    y0 = Math.max(0, y0 - M)
    x1 = Math.min(W - 1, x1 + M)
    // Cavities below a change may open to the sky, so repaint to the bottom.
    y1 = Math.max(H - 1, y1)
    const src = state.terrain.data
    this.data = src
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
        } else if (v === DIRT) {
          const n = noise(x * 0.25, y * 0.25, 4) * 0.3 + 0.82 + (hash(x, y, 5) - 0.5) * 0.12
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
        if (up <= 2 && v !== SCORCH) {
          const k = up === 1 ? 1.28 : 1.12
          r = r * k + 8
          g = g * k + 8
          bl = bl * k + 8
        } else if (side <= 2 && v !== SCORCH) {
          const lit = !solid(x - side, y)
          const k = lit ? 1.12 : 0.82
          r *= k
          g *= k
          bl *= k
        } else if (down <= 3 && v !== SCORCH) {
          r *= 0.72
          g *= 0.72
          bl *= 0.75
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
    this.ctx.putImageData(this.img, 0, 0, x0 + PAD_X, y0, x1 - x0 + 1, y1 - y0 + 1)
  }

  draw(c: CanvasRenderingContext2D, view: { x0: number; x1: number; y1: number }) {
    c.drawImage(this.canvas, -PAD_X, 0)
    const right = W + PAD_X
    // Mirror extensions if the viewport reaches past them.
    for (let k = 0; -PAD_X - k * PAD_X > view.x0; k++) {
      c.save()
      c.translate(-PAD_X - k * PAD_X, 0)
      if (k % 2 === 0) c.scale(-1, 1)
      else c.translate(-PAD_X, 0)
      c.drawImage(this.canvas, 0, 0, PAD_X, TH, 0, 0, PAD_X, TH)
      c.restore()
    }
    for (let k = 0; right + k * PAD_X < view.x1; k++) {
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

  drawDressing(c: CanvasRenderingContext2D, x0: number, x1: number, time: number, wind: number) {
    const b = this.biome
    const sway = Math.sin(time * 0.04) * 0.6 + wind * 0.35
    c.lineCap = 'round'
    if (b.dressing === 'grass' || b.dressing === 'moss') {
      const light = new Path2D()
      const dark = new Path2D()
      for (const t of this.tufts) {
        if (t.x < x0 - 10 || t.x > x1 + 10) continue
        if (t.x >= 0 && t.x < W && (this.surface[t.x] !== t.y || this.data[t.y * W + t.x] !== SOIL)) continue
        const p = t.k > 0.5 ? light : dark
        const h = b.dressing === 'moss' ? t.h * 0.6 : t.h
        p.moveTo(t.x, t.y + 1)
        p.quadraticCurveTo(t.x + sway * 0.3, t.y - h * 0.5, t.x + sway + (t.k - 0.5) * 3, t.y - h)
        p.moveTo(t.x + 1.5, t.y + 1)
        p.lineTo(t.x + 2.5 + sway * 0.6, t.y - h * 0.6)
      }
      c.lineWidth = 1.1
      c.strokeStyle = rgb(b.crustDark)
      c.stroke(dark)
      c.strokeStyle = rgb(b.crustLight, 0.9)
      c.stroke(light)
    } else if (b.dressing === 'snow') {
      c.fillStyle = rgb(b.crustLight, 0.95)
      c.beginPath()
      for (const t of this.tufts) {
        if (t.x < x0 - 10 || t.x > x1 + 10) continue
        if (t.x >= 0 && t.x < W && (this.surface[t.x] !== t.y || this.data[t.y * W + t.x] !== SOIL)) continue
        c.moveTo(t.x + 4, t.y + 1)
        c.ellipse(t.x, t.y + 1, 4 + t.k * 3, 1.6 + t.k, 0, Math.PI, 0)
      }
      c.fill()
    } else {
      c.fillStyle = rgb(b.crustDark, 0.9)
      c.strokeStyle = rgb(b.crustDark, 0.8)
      c.lineWidth = 1
      for (const t of this.tufts) {
        if (t.x < x0 - 10 || t.x > x1 + 10) continue
        if (t.x >= 0 && t.x < W && (this.surface[t.x] !== t.y || this.data[t.y * W + t.x] !== SOIL)) continue
        if (t.k > 0.6) {
          c.beginPath()
          c.moveTo(t.x, t.y + 1)
          c.lineTo(t.x - 2 + sway, t.y - t.h * 0.8)
          c.moveTo(t.x, t.y + 1)
          c.lineTo(t.x + 2 + sway, t.y - t.h)
          c.stroke()
        } else {
          c.beginPath()
          c.ellipse(t.x, t.y + 0.5, 1.5 + t.k * 2, 1 + t.k, 0, 0, Math.PI * 2)
          c.fill()
        }
      }
    }
  }
}
