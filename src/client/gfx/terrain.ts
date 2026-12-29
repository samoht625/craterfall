import type { GameState } from '../../shared/game'
import { Rng, clamp } from '../../shared/math'
import { H, SOIL, W, generateTerrain, worldRect } from '../../shared/terrain'
import { canvas, hash, mix, noise, rgb, rgba, type Biome, type RGB } from './biome'
import { GpuTerrain, type Columns } from './terrain-gl'
import { RasterTerrain } from './terrain-raster'

const PAD_X = 480

interface Tuft {
  x: number
  y: number
  h: number
  k: number
}

interface Prop {
  x: number
  y: number
  top: number
  img: HTMLCanvasElement
  s: number
  k: number
}

function smooth1d(a: Float32Array, r: number, passes = 1): Float32Array {
  let cur = a.slice()
  const n = a.length
  for (let p = 0; p < passes; p++) {
    const out = new Float32Array(n)
    let acc = 0
    for (let i = -r; i <= r; i++) acc += cur[clamp(i, 0, n - 1)]
    for (let i = 0; i < n; i++) {
      out[i] = acc / (2 * r + 1)
      acc += cur[Math.min(n - 1, i + r + 1)] - cur[Math.max(0, i - r)]
    }
    cur = out
  }
  return cur
}

const toHex = (c: RGB) => '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')
const tint = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** Paints the destructible terrain. Only the scenic backdrop extends past the playfield. */
export class TerrainLayer {
  private gpu: GpuTerrain | null = GpuTerrain.create()
  private raster: RasterTerrain | null = null
  private state: GameState | null = null
  private biome!: Biome
  private lightDir = -1
  private seed = 0
  private origin = new Int16Array(W)
  private edgeTop = [0, 0]
  private cols: Columns
  private smooth: Float32Array = new Float32Array(W + PAD_X * 2)
  private tufts: Tuft[] = []
  private props: Prop[] = []
  private data: Uint8Array = new Uint8Array(0)
  scenic = false
  /** Live top surface per column. */
  readonly surface = new Int16Array(W)

  constructor() {
    this.cols = { x0: -PAD_X, count: W + PAD_X * 2, data: new Float32Array((W + PAD_X * 2) * 4) }
  }

  dispose() {
    this.gpu?.dispose()
    this.gpu = null
  }

  setup(state: GameState, biome: Biome, lightDir = -1) {
    this.state = state
    this.biome = biome
    this.lightDir = lightDir
    this.seed = state.seed & 0xffff
    this.data = state.terrain.data
    const pristine = generateTerrain(state.options.terrain, new Rng(state.seed))
    for (let x = 0; x < W; x++) {
      this.origin[x] = pristine.surface(x)
      this.surface[x] = state.terrain.surface(x)
    }
    this.edgeTop = [this.origin[0], this.origin[W - 1]]

    const n = this.cols.count
    const raw = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const x = i - PAD_X
      raw[i] = x >= 0 && x < W ? this.origin[x] : this.scenic ? this.extTop(x) : this.origin[clamp(x, 0, W - 1)]
    }
    // Remove the one-pixel stair steps of the generated hillside.
    const sm = smooth1d(raw, 3, 2)
    for (let i = 0; i < n; i++) sm[i] = clamp(sm[i], raw[i] - 1, raw[i] + 1)
    this.smooth = sm
    const bed = smooth1d(raw, 30, 3)
    for (let i = 0; i < n; i++) {
      this.cols.data[i * 4] = sm[i]
      this.cols.data[i * 4 + 1] = bed[i]
    }
    this.refreshCols()
    const ok = this.onGpu((g) => {
      this.raster = null
      g.setup(biome, lightDir, this.seed, sm.slice(PAD_X, PAD_X + W), this.origin, this.cols, (x) => this.smooth[clamp(x, -PAD_X, W + PAD_X - 1) + PAD_X], this.scenic)
      g.update(this.data, 0, 0, W - 1, H - 1)
      this.updateTop()
    })
    if (!ok) this.useRaster()
    this.dress()
  }

  /** Runs GPU work and retires the GPU path if it fails. */
  private onGpu(fn: (g: GpuTerrain) => void) {
    const g = this.gpu
    if (!g) return false
    try {
      fn(g)
      return true
    } catch (err) {
      console.warn('Switching to raster terrain', err)
      this.dispose()
      return false
    }
  }

  private useRaster() {
    this.raster ??= new RasterTerrain(this.scenic)
    this.raster.setup(this.state!, this.biome, this.lightDir)
  }

  private updateTop() {
    let top = H
    for (let x = 0; x < W; x++) top = Math.min(top, this.surface[x], this.origin[x])
    for (let i = 0; i < this.smooth.length; i += 4) top = Math.min(top, this.smooth[i])
    this.gpu?.setTop(top)
  }

  private topAt(x: number) {
    const f = clamp(x + PAD_X - 0.5, 0, this.smooth.length - 1.001)
    const i = Math.floor(f)
    return this.smooth[i] + (this.smooth[i + 1] - this.smooth[i]) * (f - i)
  }

  /** Crust integrity and the recessed wall behind fresh craters. */
  private refreshCols() {
    const n = this.cols.count
    const intact = new Float32Array(n).fill(1)
    const cut = new Float32Array(n)
    const d = this.data
    for (let x = this.scenic ? 0 : -PAD_X, end = this.scenic ? W : W + PAD_X; x < end; x++) {
      const sx = clamp(x, 0, W - 1)
      const o = this.origin[sx]
      let ok = true
      for (let k = 0; k < 6 && o + k < H; k++) if (d[(o + k) * W + sx] !== SOIL) ok = false
      intact[x + PAD_X] = ok ? 1 : 0
      cut[x + PAD_X] = Math.max(0, this.surface[sx] - o)
    }
    // Taper the crust off beside a blast.
    const taper = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      let m = 1
      for (let k = -3; k <= 3; k++) m = Math.min(m, intact[clamp(i + k, 0, n - 1)])
      taper[i] = m
    }
    const integ = smooth1d(taper, 2, 2)
    const depthCut = smooth1d(cut, 6, 2)
    const walls = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const x = i - PAD_X
      const top = this.smooth[i]
      const floor = Math.max(top, x >= 0 && x < W ? this.surface[x] : this.scenic ? top : this.surface[clamp(x, 0, W - 1)])
      const c = depthCut[i]
      this.cols.data[i * 4 + 2] = integ[i]
      // The wall sits below the old skyline inside a cut and hides behind intact ground.
      walls[i] = Math.min(floor + 2, c > 0.5 ? top + Math.max(4, c * 0.45) : Infinity)
    }
    const ws = smooth1d(walls, 3, 2)
    for (let i = 0; i < n; i++) this.cols.data[i * 4 + 3] = Math.max(ws[i], this.smooth[i] + 1.5)
  }

  /** Repaints everything when the state carries a different terrain buffer. */
  sync(state: GameState) {
    if (this.data !== state.terrain.data) {
      state.terrain.dirty = null
      this.paint(state, 0, 0, W - 1, H - 1)
    }
  }

  paint(state: GameState, x0: number, y0: number, x1: number, y1: number) {
    // A new buffer, as after a resync, replaces the whole field.
    const r = state.terrain.data !== this.data ? { x0: 0, y0: 0, x1: W - 1, y1: H - 1 } : worldRect(x0, y0, x1, y1)
    this.state = state
    this.data = state.terrain.data
    if (!r || this.data.length !== W * H) return
    ;({ x0, y0, x1, y1 } = r)
    for (let x = Math.max(0, x0 - 1); x <= Math.min(W - 1, x1 + 1); x++) this.surface[x] = state.terrain.surface(x)
    this.raster?.paint(state, x0, y0, x1, y1)
    this.onGpu((g) => {
      g.update(this.data, x0, y0, x1, y1)
      this.refreshCols()
      g.uploadCols()
      this.updateTop()
    })
  }

  draw(c: CanvasRenderingContext2D, view: { x0: number; x1: number; y1: number }) {
    if (!this.state) return
    if (this.gpu && !this.gpu.lost) {
      c.save()
      const ok = this.onGpu((g) => g.draw(c))
      c.restore()
      if (ok && !this.gpu?.lost) {
        this.raster = null
        return
      }
    }
    if (!this.raster) this.useRaster()
    this.raster!.draw(c, view)
  }

  private extTop(x: number) {
    const left = x < 0
    const e = left ? this.edgeTop[0] : this.edgeTop[1]
    const dist = left ? -x : x - W + 1
    const slope = left ? (this.origin[0] - this.origin[30]) / 30 : (this.origin[W - 1] - this.origin[W - 31]) / 30
    const ease = Math.min(1, dist / 120)
    const wob = (noise(dist * 0.012, left ? 3 : 8, this.seed) - 0.5) * 70 * ease
    return clamp(e + slope * dist * 0.6 * (1 - ease * 0.5) + wob - ease * 10, 120, H - 60)
  }

  private intactAt(x: number) {
    const xi = Math.floor(x)
    if (xi < 0 || xi >= W) return true
    const o = this.origin[xi]
    return this.surface[xi] === o && this.data[o * W + xi] === SOIL && this.cols.data[(xi + PAD_X) * 4 + 2] > 0.8
  }

  private dress() {
    const b = this.biome
    this.tufts = []
    for (let x = -PAD_X; x < W + PAD_X; x += 1.3) {
      const r = hash(x * 10, 7, this.seed)
      const skip = b.dressing === 'sand' ? 0.9 : b.dressing === 'snow' ? 0.78 : b.dressing === 'moss' ? 0.4 : 0.18
      if (r < skip) continue
      const clump = noise(x * 0.04, 3, this.seed)
      this.tufts.push({ x, y: this.topAt(x), h: 1.2 + clump * clump * 5.5 + hash(x * 10, 9, this.seed) * 2.2, k: hash(x * 10, 11, this.seed) })
    }
    const sprites = [0, 1, 2, 3].map((i) => this.propSprite(i))
    this.props = []
    const rng = new Rng(this.seed + 401)
    for (let x = -PAD_X + 10; x < W + PAD_X; x += rng.int(46) + 22) {
      if (noise(x * 0.012, 21, this.seed) < 0.42 && rng.next() < 0.7) continue
      // Keep the spawn zones clear so props never hide a tank.
      if ((x > 70 && x < 210) || (x > W - 210 && x < W - 70)) continue
      const inside = x >= 0 && x < W
      const l = x - 8 >= 0 && x + 8 < W ? Math.abs(this.origin[x - 8] - this.origin[x + 8]) : 0
      if (l > 11) continue
      const small = x > 0 && x < W
      this.props.push({
        x,
        y: Math.max(this.topAt(x - 3), this.topAt(x + 3)),
        top: inside ? this.origin[x] : 0,
        img: sprites[l > 7 ? 2 + rng.int(2) : rng.int(sprites.length)],
        s: (small ? 0.95 : 1.1) * rng.range(0.75, 1.2) * (l > 7 ? 0.8 : 1),
        k: rng.next(),
      })
    }
    if (!this.scenic) {
      this.tufts = this.tufts.filter((t) => t.x >= 0 && t.x < W)
      this.props = this.props.filter((p) => p.x >= 0 && p.x < W)
    }
  }

  /** Scenery drawn before the terrain so the ground overlaps its base. */
  drawBackProps(c: CanvasRenderingContext2D, x0: number, x1: number, time: number, wind: number, tanks: readonly { x: number }[]) {
    const b = this.biome
    for (const p of this.props) {
      if (p.x < x0 - 30 || p.x > x1 + 30) continue
      if (p.x >= 0 && p.x < W && (this.surface[p.x] !== p.top || this.data[p.top * W + p.x] !== SOIL)) continue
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

  drawDressing(c: CanvasRenderingContext2D, x0: number, x1: number, time: number, wind: number) {
    const b = this.biome
    const sway = Math.sin(time * 0.04) * 0.5 + wind * 0.3
    const L = this.lightDir
    const visible = (t: Tuft) => t.x > x0 - 12 && t.x < x1 + 12 && this.intactAt(t.x)
    if (b.dressing === 'grass' || b.dressing === 'moss') {
      const scale = b.dressing === 'moss' ? 0.5 : 1
      const back = new Path2D()
      const mid = new Path2D()
      const front = new Path2D()
      for (const t of this.tufts) {
        if (!visible(t)) continue
        const p = t.k < 0.38 ? back : t.k < 0.75 ? mid : front
        const h = t.h * scale * (p === front ? 0.62 : p === mid ? 0.82 : 1)
        const lean = sway + (((t.k * 7.3) % 1) - 0.5) * 3.2
        const bx = t.x
        const by = t.y + 2.2
        const wdt = 0.95 * (p === front ? 0.85 : 1)
        const tx = bx + lean
        const ty = t.y - h
        p.moveTo(bx - wdt, by)
        p.quadraticCurveTo(bx - wdt * 0.4 + lean * 0.15, by - h * 0.65, tx, ty)
        p.quadraticCurveTo(bx + wdt * 0.5 + lean * 0.35, by - h * 0.6, bx + wdt, by)
        p.closePath()
      }
      c.fillStyle = rgb(tint(b.crustDark, b.crust, 0.35))
      c.fill(back)
      c.fillStyle = rgb(tint(b.crust, b.crustLight, 0.25))
      c.fill(mid)
      c.fillStyle = rgb(b.crustLight)
      c.fill(front)
      const flowerA = new Path2D()
      const flowerB = new Path2D()
      for (const t of this.tufts) {
        if (t.k < 0.95 || !visible(t)) continue
        const p = t.k > 0.975 ? flowerA : flowerB
        const fx = t.x + sway + (((t.k * 7.3) % 1) - 0.5) * 3.2
        const fy = t.y - t.h * scale * 0.62
        p.moveTo(fx + 1, fy)
        p.arc(fx, fy, 1, 0, Math.PI * 2)
      }
      c.fillStyle = b.dressing === 'moss' ? '#a5f3fc' : '#fff2a8'
      c.fill(flowerA)
      c.fillStyle = b.dressing === 'moss' ? '#d8b4fe' : '#ffb4c8'
      c.fill(flowerB)
    } else if (b.dressing === 'snow') {
      const body = new Path2D()
      const shade = new Path2D()
      for (const t of this.tufts) {
        if (!visible(t)) continue
        const rx = 4 + t.k * 4
        const ry = 1.1 + t.k * 1.3
        const ang = Math.atan2(this.topAt(t.x + 4) - this.topAt(t.x - 4), 8)
        body.moveTo(t.x + rx * Math.cos(ang), t.y + 0.8 + rx * Math.sin(ang))
        body.ellipse(t.x, t.y + 0.8, rx, ry, ang, 0, Math.PI, true)
        shade.moveTo(t.x + rx * 0.6 - L, t.y + 1)
        shade.ellipse(t.x - L * 1, t.y + 1, rx * 0.6, ry * 0.35, ang, 0, Math.PI * 2)
      }
      c.fillStyle = rgb(b.crustDark, 0.35)
      c.fill(shade)
      c.fillStyle = rgb(b.crustLight, 0.95)
      c.fill(body)
    } else {
      const stoneP = new Path2D()
      const hiP = new Path2D()
      const dry = new Path2D()
      for (const t of this.tufts) {
        if (!visible(t)) continue
        if (t.k > 0.62) {
          for (let i = -1; i <= 1; i++) {
            const tx = t.x + i * 2.2 + sway * 0.6
            const ty = t.y - t.h * (0.65 + 0.15 * (1 - Math.abs(i)))
            dry.moveTo(t.x - 0.4 + i * 0.4, t.y + 1)
            dry.quadraticCurveTo(t.x + i, t.y - t.h * 0.4, tx, ty)
            dry.quadraticCurveTo(t.x + i + 0.6, t.y - t.h * 0.3, t.x + 0.5 + i * 0.4, t.y + 1)
          }
        } else {
          const rx = 1.4 + t.k * 2.6
          const ry = 0.8 + t.k * 1.4
          stoneP.moveTo(t.x + rx, t.y + 0.4)
          stoneP.ellipse(t.x, t.y + 0.4, rx, ry, 0, 0, Math.PI * 2)
          hiP.moveTo(t.x + L * rx * 0.3 + rx * 0.45, t.y)
          hiP.ellipse(t.x + L * rx * 0.3, t.y, rx * 0.45, ry * 0.4, 0, 0, Math.PI * 2)
        }
      }
      c.fillStyle = rgb(tint(b.crustDark, b.rock, 0.4))
      c.fill(stoneP)
      c.fillStyle = rgb(b.crustLight, 0.7)
      c.fill(hiP)
      c.fillStyle = rgb(tint(b.crustDark, [150, 130, 70], 0.4), 0.9)
      c.fill(dry)
    }
  }
  /** A small scenery sprite that stands behind the terrain line. */
  private propSprite(i: number): HTMLCanvasElement {
    const b = this.biome
    const S = 4
    const [cv, g] = canvas(48 * S, 64 * S)
    g.scale(S, S)
    g.translate(24, 62)
    const rng = new Rng(this.seed + i * 77)
    const L = this.lightDir
    const lit = (h: string) => mix(h, b.glow, 0.32)
    const dim = (h: string) => mix(h, '#10131f', 0.42)
    const leaf = mix(toHex(b.crustDark), toHex(b.crust), 0.3)
    const trunk = mix(toHex(b.deep), '#5a3a2a', 0.35)
    const stone = toHex(b.stone)
    const blob = (x: number, y: number, r: number, col: string) => {
      const gr = g.createRadialGradient(x + L * r * 0.4, y - r * 0.45, r * 0.05, x, y, r * 1.05)
      gr.addColorStop(0, lit(col))
      gr.addColorStop(0.5, col)
      gr.addColorStop(1, dim(col))
      g.fillStyle = gr
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
      g.fill()
    }
    const crown = (x: number, y: number, r: number, col: string) => {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + rng.range(0, 1)
        blob(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.45, r * rng.range(0.45, 0.6), dim(col))
      }
      blob(x, y, r * 0.8, col)
      blob(x + L * r * 0.3, y - r * 0.3, r * 0.45, mix(col, b.glow, 0.12))
    }
    const rock = (w: number, h: number) => {
      g.beginPath()
      g.moveTo(-w, 3)
      g.quadraticCurveTo(-w * 1.05, -h * 0.5, -w * 0.35, -h * 0.92)
      g.quadraticCurveTo(w * 0.1, -h * 1.12, w * 0.6, -h * 0.7)
      g.quadraticCurveTo(w * 1.05, -h * 0.35, w, 3)
      g.closePath()
      const gr = g.createLinearGradient(L * w, -h, -L * w, 0)
      gr.addColorStop(0, lit(stone))
      gr.addColorStop(0.55, stone)
      gr.addColorStop(1, dim(stone))
      g.fillStyle = gr
      g.fill()
      g.fillStyle = rgba(b.glow, 0.22)
      g.beginPath()
      g.moveTo(L * -w * 0.1, -h * 0.95)
      g.quadraticCurveTo(L * w * 0.7, -h * 0.75, L * w * 0.75, -h * 0.3)
      g.quadraticCurveTo(L * w * 0.2, -h * 0.45, L * -w * 0.1, -h * 0.95)
      g.fill()
      if (b.dressing === 'snow' || b.dressing === 'grass' || b.dressing === 'moss') {
        g.fillStyle = rgb(b.crust, 0.95)
        g.beginPath()
        g.ellipse(-w * 0.1, -h * 0.88, w * 0.45, h * 0.16, 0, Math.PI, 0)
        g.quadraticCurveTo(0, -h * 0.7, -w * 0.55, -h * 0.88)
        g.fill()
        g.fillStyle = rgb(b.crustLight, 0.9)
        g.beginPath()
        g.ellipse(-w * 0.1 + L * w * 0.1, -h * 0.93, w * 0.28, h * 0.08, 0, Math.PI, 0)
        g.fill()
      }
    }
    if (i === 3 || (b.dressing === 'sand' && i >= 2)) {
      rock(rng.range(5, 9), rng.range(5, 10))
    } else if (b.dressing === 'sand') {
      const gc = mix(leaf, '#5f7a48', 0.65)
      g.lineCap = 'round'
      g.lineJoin = 'round'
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
      arm([[0, 2], [0, -h]], 5)
    } else if (b.dressing === 'snow' || (b.dressing === 'moss' && i < 2) || (b.dressing === 'grass' && i === 1)) {
      const h = rng.range(24, 36)
      const pine = b.dressing === 'snow' ? '#2f5a5c' : mix(leaf, '#1d4a3a', 0.55)
      g.fillStyle = trunk
      g.fillRect(-1.3, -6, 2.6, 9)
      for (let t = 0; t < 5; t++) {
        const y0 = -4 - t * h * 0.17
        const w = 9.5 - t * 1.7
        const top = y0 - h * 0.34
        const tier = (sx: number) => {
          g.beginPath()
          g.moveTo(0, top)
          g.quadraticCurveTo(sx * w * 0.4, top + (y0 - top) * 0.6, sx * w, y0)
          g.quadraticCurveTo(sx * w * 0.5, y0 + 1.4, 0, y0 - 0.2)
        }
        tier(-L)
        g.closePath()
        g.fillStyle = dim(pine)
        g.fill()
        tier(L)
        g.closePath()
        g.fillStyle = mix(pine, b.glow, 0.18)
        g.fill()
        if (b.dressing === 'snow') {
          g.fillStyle = 'rgba(244,249,255,0.92)'
          g.beginPath()
          g.moveTo(0, top)
          const sy = top + (y0 - top) * 0.45
          g.quadraticCurveTo(w * 0.2, top + (y0 - top) * 0.3, w * 0.45, sy)
          g.quadraticCurveTo(0, sy - 1.2, -w * 0.45, sy)
          g.quadraticCurveTo(-w * 0.2, top + (y0 - top) * 0.3, 0, top)
          g.fill()
        }
      }
    } else if (i === 2) {
      blob(-4.5, -3, 4.8, leaf)
      blob(4.5, -3, 4.4, leaf)
      blob(0, -6, 5.6, mix(leaf, toHex(b.crust), 0.4))
      blob(L * 2, -8, 2.8, mix(leaf, toHex(b.crustLight), 0.45))
      if (b.dressing === 'grass')
        for (let f = 0; f < 5; f++) {
          g.fillStyle = f % 2 ? '#ffe28a' : '#ffb3c7'
          g.beginPath()
          g.arc(rng.range(-7, 7), rng.range(-10, -2), 0.8, 0, Math.PI * 2)
          g.fill()
        }
    } else {
      const h = rng.range(14, 20)
      g.strokeStyle = trunk
      g.lineWidth = 2.8
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(0, 3)
      g.quadraticCurveTo(1.5, -h * 0.5, 0, -h)
      g.moveTo(0.5, -h * 0.6)
      g.lineTo(5, -h * 0.95)
      g.stroke()
      const col = b.dressing === 'moss' ? mix(leaf, '#4b3a7a', 0.5) : mix(leaf, toHex(b.crust), 0.3)
      blob(-6.5, -h - 1, 6.2, dim(col))
      blob(6.5, -h - 0.5, 5.8, dim(col))
      crown(0, -h - 5, 10, col)
    }
    return cv
  }
}
