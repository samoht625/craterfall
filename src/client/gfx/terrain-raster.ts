import type { GameState } from '../../shared/game'
import { Rng, clamp } from '../../shared/math'
import { CANDY, DIRT, EMPTY, GLUE, H, ICE, LEAF, METAL, RUBBER, SCORCH, SOIL, TAR, W, generateTerrain, worldRect } from '../../shared/terrain'
import { canvas, fbm, fbmTile, hash, hex, noise, rgb, sample, type Biome, type RGB } from './biome'

export const PAD_X = 360
export const PAD_B = 320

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

  /** Raster pixels per world unit. */
  private readonly S: number
  private readonly px: number
  private readonly pb: number
  private readonly TW: number
  private readonly TH: number

  constructor(private readonly scenic = false) {
    // The battlefield itself is painted at double resolution so fallback edges stay sharp on dense screens.
    this.S = scenic ? 1 : 2
    this.px = scenic ? PAD_X : 8
    this.pb = scenic ? PAD_B : 8
    this.TW = (W + this.px * 2) * this.S
    this.TH = (H + this.pb) * this.S
    ;[this.canvas, this.ctx] = canvas(this.TW, this.TH)
    this.img = this.ctx.createImageData(this.TW, this.TH)
    this.base = new Uint8ClampedArray(this.TW * this.TH * 4)
  }

  dispose() {
    this.canvas.width = this.canvas.height = 0
  }

  setup(state: GameState, biome: Biome, lightDir = -1) {
    const { TW, TH } = this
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
    if (this.scenic) {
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
          if (depth < ch + 10) {
            this.shadeCrust(d, o, depth, ch, x, y)
            if (depth < 2) this.rim(d, o, depth === 0 ? 0.5 : 0.15)
          }
        }
      }
      this.ctx.putImageData(this.img, 0, 0)
    }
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
    const { TW, TH, S, px } = this
    const [gc, g] = canvas(TW, TH)
    const im = g.createImageData(TW, TH)
    const out = im.data
    const WW = TW / S
    const WH = TH / S
    // Low-resolution warp field in world units.
    const step = 4
    const fw = Math.ceil(WW / step) + 2
    const fh = Math.ceil(WH / step) + 2
    const warp = new Float32Array(fw * fh)
    const grain = new Float32Array(fw * fh)
    for (let j = 0; j < fh; j++)
      for (let i = 0; i < fw; i++) {
        warp[j * fw + i] = fbm((i + (360 - px) / 4) * 0.018, j * 0.03, s, 3)
        grain[j * fw + i] = fbm((i + (360 - px) / 4) * 0.12, j * 0.16, s + 5, 2)
      }
    const top = new Float32Array(TW)
    for (let tx = 0; tx < TW; tx++) {
      const x = Math.floor(tx / S) - px
      top[tx] = x >= 0 && x < W ? this.origin[x] : this.scenic ? this.extTop(x) : this.origin[clamp(x, 0, W - 1)]
    }
    const layers = b.soil
    const R = this.relief
    const F = this.fineTile
    const L = this.lightDir
    const sun = this.sunCol
    const geo = b.geology
    const thick = { granite: 28, sandstone: 20, slate: 10, ice: 18, basalt: 60, coral: 30, mossySlate: 14, limestone: 22, ochre: 20, alien: 40 }[geo]
    const tilt = geo === 'slate' ? 0.32 : geo === 'mossySlate' ? 0.12 : geo === 'basalt' || geo === 'limestone' ? 0.02 : 0.08
    const warpAmt = geo === 'basalt' || geo === 'limestone' ? 30 : geo === 'sandstone' ? 110 : 200
    // Slope shading: faces turned toward the sun catch light.
    const face = new Float32Array(TW)
    for (let tx = 0; tx < TW; tx++) {
      const a = top[Math.max(0, tx - 10 * S)]
      const z = top[Math.min(TW - 1, tx + 10 * S)]
      face[tx] = clamp(((z - a) / 20) * L * 1.8, -0.6, 0.6)
    }
    const veins = (geo === 'basalt' && b.emit > 0.5) || geo === 'alien' || geo === 'slate' || geo === 'ice'
    let maxTop = H
    for (let tx = 0; tx < TW; tx++) maxTop = Math.min(maxTop, top[tx])
    const startRow = this.scenic ? 0 : Math.max(0, Math.floor((maxTop - 120) * S))
    for (let ty = 0; ty < TH; ty++) {
      const y = ty / S
      if (ty < startRow) {
        for (let tx = 0; tx < TW; tx++) {
          const o = (ty * TW + tx) * 4
          out[o] = b.soil[0][0]
          out[o + 1] = b.soil[0][1]
          out[o + 2] = b.soil[0][2]
          out[o + 3] = 255
        }
        continue
      }
      const j = (y / 4) | 0
      const fy = y / 4 - j
      for (let tx = 0; tx < TW; tx++) {
        const x = tx / S
        const wx = x - px
        const i = (x / 4) | 0
        const fx = x / 4 - i
        const k = j * fw + i
        const w0 = warp[k] + (warp[k + 1] - warp[k]) * fx
        const w1 = warp[k + fw] + (warp[k + fw + 1] - warp[k + fw]) * fx
        const wv = w0 + (w1 - w0) * fy
        const g0 = grain[k] + (grain[k + 1] - grain[k]) * fx
        const g1 = grain[k + fw] + (grain[k + fw + 1] - grain[k + fw]) * fx
        const gv = g0 + (g1 - g0) * fy
        const depth = Math.max(0, y - top[tx])
        const band = y * 0.55 + depth * 0.45 + (wv - 0.5) * warpAmt + (gv - 0.5) * 4 + wx * tilt
        const li = Math.floor(band / thick)
        const lf = band / thick - li
        const c = layers[Math.floor(hash(li, 3, s) * layers.length)]
        const n = layers[Math.floor(hash(li + 1, 3, s) * layers.length)]
        const blend = lf * lf * 0.35
        const fromTop = lf * thick
        const fromBot = thick - fromTop
        const seam = fromTop < 1.4 ? 1.22 : fromBot < 2 ? 0.74 : 1.06 - lf * 0.16
        const tone = 0.84 + hash(li, 8, s) * 0.32
        const rockT = clamp((depth - 24) / 50 + (wv - 0.5) * 1.2, 0, 1)
        const deepT = clamp((depth - 100) / 480, 0, 0.8)
        const fine = (hash(tx, ty, s) - 0.5) * 14
        const topsoil = depth < 30 ? 0.74 + depth * 0.0087 : 1
        const rx = (wx * 1.5) | 0
        const ry = (y * 1.5) | 0
        const h0 = sample(R, rx, ry)
        const h1 = sample(R, rx + L * 2, ry - 2)
        const bump = clamp((h0 - h1) * 6 + (sample(F, (wx * 2) | 0, (y * 2) | 0) - 0.5) * 0.2, -0.18, 0.18) * (0.5 + rockT * 0.5)
        const slopeLight = face[tx] * 0.5 * clamp(1 - depth / 180, 0, 1)
        let shade = seam * tone * topsoil * (0.9 + gv * 0.22) * (1 + bump + slopeLight) * (1 - clamp(depth / 400, 0, 0.3))
        let glow = 0
        let tintAmt = 0
        let tc = b.fleck
        if (geo === 'basalt') {
          const cx = (wx + Math.sin(y * 0.02) * 6 + 2000) / 16
          const cf = cx - Math.floor(cx)
          const side = L < 0 ? cf : 1 - cf
          shade = (side < 0.3 ? 1.4 : side < 0.7 ? 1.05 : 0.78) * (0.85 + hash(cx | 0, 4, s) * 0.3) * (1 + bump) * (cf < 0.06 ? 0.6 : 1)
        } else if (geo === 'limestone' || geo === 'slate' || geo === 'mossySlate') {
          const bw = geo === 'limestone' ? 40 : geo === 'slate' ? 54 : 38
          const bh = geo === 'limestone' ? 22 : geo === 'slate' ? 18 : 28
          const by = y + wx * tilt + (wv - 0.5) * warpAmt * 0.5 + 2000
          const row = Math.floor(by / bh)
          const bx = (wx + 2000 + hash(row, 2, s) * bw) / bw
          const col = Math.floor(bx)
          const lx = (bx - col) * bw
          const ly = by - row * bh
          const e = Math.min(lx, bw - lx, ly, bh - ly)
          const litSide = L < 0 ? lx : bw - lx
          shade = (0.86 + hash(col, row, s) * 0.3) * (1 + bump) * topsoil * (e < 0.9 ? 0.45 : ly < 2.4 || litSide < 2.2 ? 1.25 : bh - ly < 2.8 ? 0.8 : 1)
          if (geo === 'limestone' && hash(row, 9, s) > 0.6 && Math.abs(Math.max(Math.abs(lx - bw / 2) - 13, Math.abs(ly - bh / 2) - 6)) < 0.7) shade *= 0.6
          if (geo === 'mossySlate' && ly < 6 && sample(R, (wx * 3) | 0, (y * 3) | 0) + (1 - Math.min(1, depth / 160)) * 0.15 > 0.6) tintAmt = 0.75
        } else if (geo === 'coral') {
          const hole = sample(F, (wx * 1.2) | 0, (y * 1.2) | 0)
          if (hole > 0.66) shade *= 0.7
        } else if (geo === 'granite' && rockT > 0.5) {
          const sp = hash(tx, ty, 41)
          if (sp > 0.95) {
            tintAmt = 0.5
            tc = sp > 0.975 ? b.fleck : b.deep
          }
        } else if (geo === 'ice') {
          shade += Math.sin((wx + y * 0.7) * 0.06 + wv * 3) > 0.85 ? 0.12 : 0
        }
        if (veins && depth > 16) {
          const v = sample(R, ((wx + (gv - 0.5) * 40) * 0.8) | 0, ((y + (wv - 0.5) * 60) * 1.1) | 0)
          const vd = Math.abs(v - 0.5)
          const on = geo === 'basalt' ? clamp((wv - 0.36) * 5, 0, 1) : geo === 'alien' ? 0.9 : geo === 'slate' ? clamp((wv - 0.5) * 6, 0, 1) : 0.4
          const core = geo === 'basalt' ? 0.018 : 0.01
          glow = (vd < core ? 1 : clamp(1 - (vd - core) / 0.05, 0, 1) * 0.4 * b.emit) * on
        }
        const warm = Math.max(0, slopeLight) * 0.6
        const o = (ty * TW + tx) * 4
        const rockMix = geo === 'sandstone' || geo === 'ice' ? 0.45 : 0.75
        for (let q = 0; q < 3; q++) {
          let v = c[q] + (n[q] - c[q]) * blend
          v += (b.rock[q] * tone - v) * rockT * rockMix
          if (tintAmt) v += (tc[q] - v) * tintAmt
          v += (b.deep[q] - v) * deepT
          v += (sun[q] - v) * warm
          v = v * shade + fine
          if (glow) v += (b.fleck[q] * (glow > 0.9 ? 1.1 : 0.9) - v) * glow
          out[o + q] = v
        }
        out[o + 3] = 255
      }
    }
    g.putImageData(im, 0, 0)
    // Overlay details are drawn in world units.
    g.scale(S, S)
    const topAt = (x: number) => top[clamp(Math.floor(x * S), 0, TW - 1)]
    const area = WW / 1680
    const rng = new Rng(this.seed * 31 + 7)
    const stones = geo === 'granite' || geo === 'sandstone' || geo === 'ochre' || geo === 'mossySlate' || geo === 'coral'
    if (stones || geo === 'alien' || geo === 'ice') {
      // Rock facets.
      for (let i = 0; i < 150 * area; i++) {
        const tx = rng.range(0, WW)
        const dep = rng.range(36, 520)
        const y = topAt(tx) + dep
        if (y > WH) continue
        const r = rng.range(8, 24)
        const fade = clamp(1 - dep / 600, 0.2, 1)
        const nn = 6 + rng.int(3)
        const pts: [number, number][] = []
        for (let p = 0; p < nn; p++) {
          const a = (p / nn) * Math.PI * 2
          pts.push([tx + Math.cos(a) * r * rng.range(0.8, 1.5), y + Math.sin(a) * r * rng.range(0.45, 0.75)])
        }
        g.beginPath()
        pts.forEach(([qx, qy], p) => (p ? g.lineTo(qx, qy) : g.moveTo(qx, qy)))
        g.closePath()
        if (geo === 'coral') g.fillStyle = rgb(b.fleck, 0.35 * fade)
        else if (geo === 'alien') g.fillStyle = rgb(b.soil[2], 0.25)
        else if (geo === 'ice') g.fillStyle = rgb(b.fleck, 0.1 * fade)
        else g.fillStyle = rgb(rng.next() < 0.5 ? b.stone : b.deep, 0.16 * fade)
        g.fill()
        g.strokeStyle = geo === 'ice' || geo === 'alien' ? rgb(b.fleck, (geo === 'alien' ? 0.7 : 0.4) * fade) : rgb(b.deep, 0.4 * fade)
        g.lineWidth = 1
        g.stroke()
        g.strokeStyle = rgb(b.stone, 0.35 * fade)
        g.beginPath()
        const a0 = pts[nn - 2]
        g.moveTo(a0[0], a0[1] + 1)
        g.lineTo(pts[nn - 1][0], pts[nn - 1][1] + 1)
        g.stroke()
      }
    }
    // Embedded stones in loose clusters.
    if (stones) for (let cl = 0; cl < 80 * area; cl++) {
      const cx = rng.range(0, WW)
      const cd = rng.range(22, 300)
      const count = 2 + rng.int(5)
      for (let i = 0; i < count; i++) {
        const tx = clamp(cx + rng.range(-30, 30), 0, WW - 1)
        const dep = cd + rng.range(-12, 12)
        const y = topAt(tx) + dep
        if (y > WH) continue
        const r = rng.next() < 0.15 ? rng.range(4, 7) : rng.range(1.2, 3)
        const fade = clamp(1 - dep / 480, 0.2, 1)
        const st = [0, 1, 2].map((q) => (b.stone[q] * 0.6 + b.rock[q] * 0.4) * fade + b.deep[q] * (1 - fade)) as RGB
        const pts: [number, number][] = []
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * Math.PI * 2 + rng.range(-0.3, 0.3)
          const rr = r * rng.range(0.8, 1.15)
          pts.push([tx + Math.cos(a) * rr * 1.3, y + Math.sin(a) * rr * 0.8])
        }
        const poly = (dx: number, dy: number) => {
          g.beginPath()
          pts.forEach(([qx, qy], k) => (k ? g.lineTo(qx + dx, qy + dy) : g.moveTo(qx + dx, qy + dy)))
          g.closePath()
        }
        g.fillStyle = rgb(b.deep, 0.45 * fade)
        poly(-L * 0.7, 1.1)
        g.fill()
        g.fillStyle = rgb(st, 0.85)
        poly(0, 0)
        g.fill()
        g.fillStyle = `rgba(255,255,255,${0.18 * fade})`
        g.beginPath()
        g.ellipse(tx + L * r * 0.3, y - r * 0.35, r * 0.6, r * 0.2, 0, 0, Math.PI * 2)
        g.fill()
      }
    }
    // Mineral flecks.
    for (let i = 0; i < 800 * area; i++) {
      const tx = rng.range(0, WW)
      const dep = rng.range(20, 500)
      const y = topAt(tx) + dep
      g.fillStyle = rgb(b.fleck, rng.range(0.15, 0.3 + b.emit * 0.5) * clamp(1 - dep / 600, 0.25, 1))
      g.fillRect(tx, y, rng.range(0.6, 1.6), rng.range(0.6, 1.2))
    }
    // Cracks through deeper rock.
    g.lineCap = 'round'
    for (let i = 0; i < 70 * area; i++) {
      let x = rng.range(0, WW)
      const dep = rng.range(40, 400)
      let y = topAt(x) + dep
      const fade = clamp(1 - dep / 520, 0.2, 1)
      g.beginPath()
      g.moveTo(x, y)
      for (let k = 0; k < 6; k++) {
        x += rng.range(-6, 6)
        y += rng.range(2, 8)
        g.lineTo(x, y)
      }
      g.strokeStyle = rgb(b.deep, 0.35 * fade)
      g.lineWidth = 0.8
      g.stroke()
    }
    if (b.emit >= 0.35) {
      for (let i = 0; i < 24 * area; i++) {
        const tx = rng.range(0, WW)
        const dep = rng.range(60, 360)
        const y = topAt(tx) + dep
        const r = rng.range(3, 5.5)
        const gl = g.createRadialGradient(tx, y, 0, tx, y, r * 4)
        gl.addColorStop(0, rgb(b.fleck, 0.35 * b.emit + 0.1))
        gl.addColorStop(1, rgb(b.fleck, 0))
        g.fillStyle = gl
        g.fillRect(tx - r * 4, y - r * 4, r * 8, r * 8)
        for (let k = -1; k <= 1; k++) {
          const len = r * (k ? 1.2 : 1.8)
          const ex = tx + k * r * 0.9
          g.fillStyle = rgb(b.fleck, k ? 0.6 : 0.85)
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
      g.strokeStyle = rgb(b.deep, 0.3)
      g.lineWidth = 0.7
      for (let i = 0; i < 240 * area; i++) {
        const tx = rng.range(0, WW)
        let x = tx
        let y = topAt(tx) + 6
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
    gc.width = gc.height = 0
  }

  private shadeCrust(d: Uint8ClampedArray, o: number, depth: number, ch: number, x: number, y: number) {
    const b = this.biome
    if (depth >= ch) {
      // Occlusion tucked under the crust.
      const u = depth - ch
      const f = clamp(1 - u / 10, 0, 1)
      const k = 1 - f * f * 0.45 - (u < 1 ? 0.2 : 0)
      d[o] *= k
      d[o + 1] *= k
      d[o + 2] *= k
      return
    }
    const t = depth / ch
    const n = (hash(x * 2, y * 2, 99) - 0.5) * 12 + (sample(this.fineTile, (x * 2) | 0, (y * 2) | 0) - 0.5) * 40
    const blade = b.dressing === 'grass' || b.dressing === 'moss' ? hash(x, 0, 98) * 0.35 : 0
    const tt = clamp(t - blade * 0.4, 0, 1)
    const c0 = tt < 0.3 ? b.crustLight : b.crust
    const c1 = tt < 0.3 ? b.crust : b.crustDark
    const f = tt < 0.3 ? tt / 0.3 : (tt - 0.3) / 0.7
    for (let q = 0; q < 3; q++) d[o + q] = c0[q] + (c1[q] - c0[q]) * f + n
  }

  paint(state: GameState, x0: number, y0: number, x1: number, y1: number) {
    const M = 12
    const r = x0 <= x1 ? worldRect(x0 - M, y0 - M, x1 + M, H - 1) : null
    if (!r || !Number.isFinite(y1) || state.terrain.data.length !== W * H) return
    // Cavities below a change may open to the sky, so repaint to the bottom.
    ;({ x0, y0, x1, y1 } = r)
    const { TW, S, px } = this
    const src = state.terrain.data
    const out = this.img.data
    const base = this.base
    const b = this.biome
    const L = this.lightDir
    const solid = (x: number, y: number) => y >= H || (y >= 0 && src[y * W + clamp(x, 0, W - 1)] !== EMPTY)
    for (let x = x0; x <= x1; x++) this.surface[x] = state.terrain.surface(x)
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x
        const o0 = (y * S * TW + (x + px) * S) * 4
        const v = src[i]
        if (v === EMPTY) {
          const into = y - this.origin[x]
          const floorGap = this.surface[x] - y
          let sh = 0
          let alpha = 0
          if (into > 0 && y > this.surface[x]) {
            // Enclosed tunnels read as dark earth behind the cut.
            sh = 0.3
            alpha = 255
          } else if (into > 2) {
            // Fresh craters show a receding back wall of earth.
            const wall = clamp(1 - floorGap / 50, 0, 1) * clamp(into / 18, 0, 1)
            if (wall > 0.02) {
              sh = 0.3 + wall * 0.24 - clamp(1 - floorGap / 8, 0, 1) * 0.12 + (sample(this.relief, x, y) - 0.5) * 0.18
              alpha = 255 * clamp(wall * 1.8, 0, 1)
            }
          }
          for (let sy = 0; sy < S; sy++)
            for (let sx = 0; sx < S; sx++) {
              const o = o0 + (sy * TW + sx) * 4
              if (alpha) {
                out[o] = base[o] * sh + b.deep[0] * 0.28
                out[o + 1] = base[o + 1] * sh + b.deep[1] * 0.28
                out[o + 2] = base[o + 2] * sh + b.deep[2] * 0.28
              }
              out[o + 3] = alpha
            }
          continue
        }
        const depth = y - this.origin[x]
        const ch = this.crustH[x]
        let mr = -1
        let mg = 0
        let mb = 0
        let kr = 1
        let kg = 1
        let kb = 1
        const crust = v === SOIL && depth >= 0 && depth < ch + 10 && src[this.origin[x] * W + x] === SOIL
        if (v >= RUBBER) {
          const m = this.material(v, x, y)
          mr = m[0]
          mg = m[1]
          mb = m[2]
        } else if (v === DIRT) {
          const h0 = sample(this.relief, x * 2, y * 2)
          const n = h0 * 0.4 + 0.75 + (h0 - sample(this.relief, x * 2 + L * 2, y * 2 - 2)) * 4 + (hash(x, y, 5) - 0.5) * 0.1
          mr = b.dirt[0] * n
          mg = b.dirt[1] * n
          mb = b.dirt[2] * n
        } else if (v === SCORCH) {
          const n = 0.24 + hash(x, y, 8) * 0.14
          mr = base[o0] * n + 14
          mg = base[o0 + 1] * n + 10
          mb = base[o0 + 2] * n + 10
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
        const cut = v === SOIL && depth > 3 && this.surface[x] > this.origin[x]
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
            kr *= f
            kg *= f * 0.97
            kb *= f * 0.95
          }
        }
        let light = 0
        if (up <= 5 && v !== SCORCH) {
          light = [0, 0.5, 0.24, 0.13, 0.07, 0.03][up]
        } else if (side <= 6 && v !== SCORCH) {
          const lit = !solid(x + L * side, y)
          const k = lit ? 1.35 - side * 0.05 : 0.66 + side * 0.05
          kr *= k
          kg *= k
          kb *= k
        } else if (down <= 4 && v !== SCORCH) {
          kr *= 0.7 + down * 0.05
          kg *= 0.7 + down * 0.05
          kb *= 0.73 + down * 0.05
        }
        const raw = cut && near < 9 ? (1 - near / 9) * 0.4 : 0
        // Warm key light near the surface fading into cool sky-tinted shadow.
        const fromTop = y - this.surface[x]
        let tr = 0
        let tg = 0
        let tb = 0
        let ta = 0
        if (fromTop < 120 && fromTop >= 0) {
          ta = (1 - fromTop / 120) * 0.06
          tr = this.sunCol[0]
          tg = this.sunCol[1]
          tb = this.sunCol[2]
        } else if (fromTop > 120) {
          ta = Math.min(0.1, (fromTop - 120) / 1400)
          tr = this.skyCol[0] * 0.4
          tg = this.skyCol[1] * 0.4
          tb = this.skyCol[2] * 0.5
        }
        // Soften stair-stepped silhouettes.
        let alpha = 255
        if (near === 1) {
          let n = 0
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (solid(x + dx, y + dy)) n++
          if (n < 6) alpha = 160 + n * 17
        }
        for (let sy = 0; sy < S; sy++)
          for (let sx = 0; sx < S; sx++) {
            const o = o0 + (sy * TW + sx) * 4
            let r = mr >= 0 ? mr : base[o]
            let g = mr >= 0 ? mg : base[o + 1]
            let bl = mr >= 0 ? mb : base[o + 2]
            const sub = sy / S
            if (crust) {
              out[o] = r
              out[o + 1] = g
              out[o + 2] = bl
              this.shadeCrust(out, o, depth + sub, ch, x + sx / S, y + sub)
              r = out[o]
              g = out[o + 1]
              bl = out[o + 2]
            }
            if (raw) {
              const jit = 0.9 + hash(x * 2 + sx, y * 2 + sy, 6) * 0.2
              r += (b.dirt[0] * jit - r) * raw
              g += (b.dirt[1] * jit - g) * raw
              bl += (b.dirt[2] * jit - bl) * raw
            }
            r *= kr
            g *= kg
            bl *= kb
            if (light) {
              // A crisp sunlit lip on the very top row.
              const a = up === 1 ? (sy === 0 || S === 1 ? 0.72 : 0.4) : light
              r += (this.sunCol[0] - r) * a
              g += (this.sunCol[1] - g) * a
              bl += (this.sunCol[2] - bl) * a
            }
            out[o] = r + (tr - r) * ta
            out[o + 1] = g + (tg - g) * ta
            out[o + 2] = bl + (tb - bl) * ta
            out[o + 3] = alpha
          }
      }
    }
    const dx0 = (x0 + px) * S
    const dy0 = y0 * S
    const dw = (x1 - x0 + 1) * S
    const dh = (y1 - y0 + 1) * S
    if (this.scenic) {
      this.ctx.putImageData(this.img, 0, 0, dx0, dy0, dw, dh)
      return
    }
    // Pad the edges with real edge pixels so filtering shows no seam.
    const buf = new Uint32Array(out.buffer, out.byteOffset, out.length >> 2)
    const pad = 4
    const left = px * S
    const right = (px + W) * S
    for (let y = dy0; y < dy0 + dh; y++) {
      const row = y * TW
      if (x0 === 0) buf.fill(buf[row + left], row + left - pad, row + left)
      if (x1 === W - 1) buf.fill(buf[row + right - 1], row + right, row + right + pad)
    }
    const last = (H * S - 1) * TW
    for (let k = 0; k < pad; k++) buf.copyWithin((H * S + k) * TW + dx0 - pad, last + dx0 - pad, last + dx0 + dw + pad)
    this.ctx.putImageData(this.img, 0, 0, dx0 - pad, dy0, dw + pad * 2, dh + pad)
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
    const { TW, TH, S } = this
    if (!this.scenic) {
      c.drawImage(this.canvas, this.px * S, 0, W * S, H * S, 0, 0, W, H)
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
