import type { GameState } from '../../shared/game'
import { Rng, clamp } from '../../shared/math'
import { CANDY, DIRT, EMPTY, GLUE, H, ICE, LEAF, METAL, RUBBER, SCORCH, SOIL, TAR, W, generateTerrain } from '../../shared/terrain'
import { canvas, fbm, fbmTile, hash, hex, mix, noise, rgb, rgba, sample, type Biome, type RGB } from './biome'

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

interface Prop {
  x: number
  y: number
  img: HTMLCanvasElement
  s: number
  k: number
}

/** Paints the destructible terrain plus decorative extensions beyond the playfield. */
export class RasterTerrain {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private img: ImageData
  private base: Uint8ClampedArray
  private origin = new Int16Array(W)
  private crustH = new Uint8Array(W)
  private biome!: Biome
  private tufts: Tuft[] = []
  private edgeTop = [0, 0]
  private props: Prop[] = []
  private relief = fbmTile(11, 8, 3)
  private fineTile = fbmTile(23, 64, 2)
  private lightDir = -1
  private sunCol: RGB = [255, 240, 210]
  private skyCol: RGB = [120, 160, 220]
  private seed = 0
  private data: Uint8Array = new Uint8Array(0)
  /** Live top surface per column. */
  readonly surface = new Int16Array(W)

  constructor() {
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
        if (depth < ch + 6) {
          this.shadeCrust(d, o, depth, ch, x, y)
          if (depth < 2) this.rim(d, o, depth === 0 ? 0.3 : 0.12)
        }
      }
    }
    this.ctx.putImageData(this.img, 0, 0)
    this.data = state.terrain.data
    this.paint(state, 0, 0, W - 1, H - 1)
    this.tufts = []
    for (let x = -PAD_X; x < W + PAD_X; x += 2) {
      const r = hash(x, 7, this.seed)
      const clump = noise(x * 0.05, 3, this.seed)
      if (r < (biome.dressing === 'sand' ? 0.8 : biome.dressing === 'snow' ? 0.6 : 0.15)) continue
      const y = x >= 0 && x < W ? this.origin[x] : this.extTop(x)
      this.tufts.push({ x, y, h: 2 + clump * 4 + hash(x, 9, this.seed) * 3.5, k: hash(x, 11, this.seed) })
    }
    const sprites = [0, 1, 2, 3].map((i) => this.propSprite(i))
    this.props = []
    const rng = new Rng(this.seed + 401)
    for (let x = -PAD_X + 10; x < W + PAD_X; x += rng.int(46) + 22) {
      if (noise(x * 0.012, 21, this.seed) < 0.42 && rng.next() < 0.7) continue
      // Keep the spawn zones clear so props never hide a tank.
      if ((x > 70 && x < 210) || (x > W - 210 && x < W - 70)) continue
      const y = x >= 0 && x < W ? this.origin[x] : this.extTop(x)
      const l = x - 8 >= 0 && x + 8 < W ? Math.abs(this.origin[x - 8] - this.origin[x + 8]) : 0
      if (l > 11) continue
      const small = x > 0 && x < W
      this.props.push({ x, y, img: sprites[l > 7 ? 2 + rng.int(2) : rng.int(sprites.length)], s: (small ? 0.95 : 1.1) * rng.range(0.75, 1.2) * (l > 7 ? 0.8 : 1), k: rng.next() })
    }
  }

  private rim(d: Uint8ClampedArray, o: number, a: number) {
    const sun = this.sunCol
    d[o] += (sun[0] - d[o]) * a
    d[o + 1] += (sun[1] - d[o + 1]) * a
    d[o + 2] += (sun[2] - d[o + 2]) * a
  }

  /** A small scenery sprite that stands behind the terrain line. */
  private propSprite(i: number): HTMLCanvasElement {
    const b = this.biome
    const S = 2
    const [cv, g] = canvas(48 * S, 64 * S)
    g.scale(S, S)
    g.translate(24, 62)
    const rng = new Rng(this.seed + i * 77)
    const L = this.lightDir
    const lit = (h: string) => mix(h, b.glow, 0.35)
    const dim = (h: string) => mix(h, '#10131f', 0.45)
    const toHex = (c: RGB) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
    const leaf = toHex(b.crustDark)
    const trunk = toHex(b.deep)
    const stone = toHex(b.stone)
    const blob = (x: number, y: number, r: number, col: string) => {
      const gr = g.createRadialGradient(x + L * r * 0.45, y - r * 0.45, r * 0.1, x, y, r * 1.1)
      gr.addColorStop(0, lit(col))
      gr.addColorStop(0.55, col)
      gr.addColorStop(1, dim(col))
      g.fillStyle = gr
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
      g.fill()
    }
    const rock = (w: number, h: number) => {
      g.beginPath()
      g.moveTo(-w, 2)
      g.lineTo(-w * 0.8, -h * 0.55)
      g.lineTo(-w * 0.2, -h)
      g.lineTo(w * 0.55, -h * 0.8)
      g.lineTo(w, -h * 0.3)
      g.lineTo(w, 2)
      g.closePath()
      const gr = g.createLinearGradient(L * w, -h, -L * w, 0)
      gr.addColorStop(0, lit(stone))
      gr.addColorStop(1, dim(stone))
      g.fillStyle = gr
      g.fill()
      g.fillStyle = rgba(b.glow, 0.25)
      g.beginPath()
      g.moveTo(-w * 0.2 * -L, -h)
      g.lineTo(L * w * 0.6, -h * 0.7)
      g.lineTo(L * w * 0.1, -h * 0.4)
      g.fill()
      if (b.dressing === 'snow') {
        g.fillStyle = rgba(b.snow ?? '#ffffff', 0.9)
        g.beginPath()
        g.ellipse(0, -h * 0.85, w * 0.5, h * 0.18, 0, 0, Math.PI * 2)
        g.fill()
      }
    }
    if (i === 3 || (b.dressing === 'sand' && i >= 2)) {
      rock(rng.range(5, 9), rng.range(5, 10))
    } else if (b.dressing === 'sand') {
      const gc = mix(leaf, '#5f7a48', 0.6)
      g.lineCap = 'round'
      const arm = (pts: number[][], w: number) => {
        for (const [c, ww, dx] of [[dim(gc), w, -L * 0.8], [gc, w * 0.75, 0], [lit(gc), w * 0.25, L * w * 0.25]] as [string, number, number][]) {
          g.strokeStyle = c
          g.lineWidth = ww
          g.beginPath()
          pts.forEach(([x, y], k) => (k ? g.lineTo(x + dx, y) : g.moveTo(x + dx, y)))
          g.stroke()
        }
      }
      const h = rng.range(16, 26)
      arm([[0, -h * 0.45], [-6, -h * 0.45], [-6, -h * 0.8]], 3.4)
      arm([[0, -h * 0.6], [5, -h * 0.6], [5, -h * 0.9]], 3)
      arm([[0, 1], [0, -h]], 5)
    } else if (b.dressing === 'snow' || (b.dressing === 'moss' && i < 2) || (b.dressing === 'grass' && i === 1)) {
      // Conifer.
      const h = rng.range(24, 36)
      const pine = b.dressing === 'snow' ? '#2f5a5c' : mix(leaf, '#1d4a3a', 0.5)
      g.fillStyle = trunk
      g.fillRect(-1.3, -6, 2.6, 8)
      for (let t = 0; t < 4; t++) {
        const y0 = -4 - t * h * 0.2
        const w = 9 - t * 1.8
        const top = y0 - h * 0.38
        g.beginPath()
        g.moveTo(0, top)
        g.lineTo(w, y0)
        g.lineTo(-w, y0)
        g.closePath()
        g.fillStyle = dim(pine)
        g.fill()
        g.beginPath()
        g.moveTo(0, top)
        g.lineTo(L * w, y0)
        g.lineTo(0, y0)
        g.closePath()
        g.fillStyle = lit(pine)
        g.fill()
        if (b.dressing === 'snow') {
          g.fillStyle = 'rgba(240,248,255,0.9)'
          g.beginPath()
          g.moveTo(0, top)
          g.lineTo(w * 0.5, top + (y0 - top) * 0.5)
          g.lineTo(-w * 0.5, top + (y0 - top) * 0.5)
          g.fill()
        }
      }
    } else if (i === 2) {
      blob(-4, -3, 5, leaf)
      blob(4, -3, 4.5, leaf)
      blob(0, -6, 6, mix(leaf, toHex(b.crust), 0.4))
      if (b.dressing === 'grass') for (let f = 0; f < 5; f++) {
        g.fillStyle = f % 2 ? '#ffe28a' : '#ffb3c7'
        g.fillRect(rng.range(-7, 7), rng.range(-11, -2), 1.3, 1.3)
      }
    } else {
      const h = rng.range(14, 20)
      g.strokeStyle = trunk
      g.lineWidth = 2.6
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(0, 2)
      g.quadraticCurveTo(1.5, -h * 0.5, 0, -h)
      g.moveTo(0.5, -h * 0.6)
      g.lineTo(5, -h * 0.95)
      g.stroke()
      const col = b.dressing === 'moss' ? mix(leaf, '#4b3a7a', 0.5) : mix(leaf, toHex(b.crust), 0.35)
      blob(-6, -h - 2, 7, col)
      blob(6, -h - 1, 6.5, col)
      blob(0, -h - 7, 8, col)
      blob(L * 3, -h - 9, 4.5, mix(col, b.glow, 0.15))
    }
    return cv
  }

  /** Scenery drawn before the terrain so the ground overlaps its base. */
  drawBackProps(c: CanvasRenderingContext2D, x0: number, x1: number, time: number, wind: number, tanks: readonly { x: number }[]) {
    const b = this.biome
    for (const p of this.props) {
      if (p.x < x0 - 30 || p.x > x1 + 30) continue
      if (p.x >= 0 && p.x < W && (this.surface[p.x] !== p.y || this.data[p.y * W + p.x] !== SOIL)) continue
      // Fade scenery near tanks to keep them readable.
      let near = 99
      for (const t of tanks) near = Math.min(near, Math.abs(t.x - p.x))
      c.globalAlpha = clamp((near - 18) / 30, 0.25, 1)
      const sway = b.dressing === 'sand' ? 0 : Math.sin(time * 0.03 + p.k * 6) * 0.015 + wind * 0.006
      const w = 48 * p.s
      const h = 64 * p.s
      c.save()
      c.translate(p.x, p.y + 2)
      c.transform(1, 0, sway, 1, 0, 0)
      c.drawImage(p.img, -w / 2, -h + 2 * p.s, w, h)
      c.restore()
    }
    c.globalAlpha = 1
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
    this.ctx.putImageData(this.img, 0, 0, x0 + PAD_X, y0, x1 - x0 + 1, y1 - y0 + 1)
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
      // Flowers and glinting moss.
      const flowerA = new Path2D()
      const flowerB = new Path2D()
      for (const t of this.tufts) {
        if (t.k < 0.93 || t.x < x0 - 10 || t.x > x1 + 10) continue
        if (t.x >= 0 && t.x < W && (this.surface[t.x] !== t.y || this.data[t.y * W + t.x] !== SOIL)) continue
        const p = t.k > 0.965 ? flowerA : flowerB
        p.moveTo(t.x + sway + 1, t.y - t.h)
        p.arc(t.x + sway, t.y - t.h, 1.05, 0, Math.PI * 2)
      }
      c.fillStyle = b.dressing === 'moss' ? '#a5f3fc' : '#fff2a8'
      c.fill(flowerA)
      c.fillStyle = b.dressing === 'moss' ? '#d8b4fe' : '#ffb4c8'
      c.fill(flowerB)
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
