import type { GameState } from '../../shared/game'
import { Rng, clamp } from '../../shared/math'
import { H, SOIL, W, generateTerrain, worldRect } from '../../shared/terrain'
import { hash, noise, rgb, type Biome, type PropKind, type RGB } from './biome'
import { drawPart, release, sized, type Box } from './cache'
import { PROP_RES, isRigid, propSprite } from './props'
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
  rigid: boolean
  kind: PropKind
  /** Whether the prop stood when last checked. */
  up?: boolean
  /** World columns whose ground holds the prop up. */
  foot: number
  plate?: HTMLCanvasElement
  key?: string
  px?: number
  py?: number
  alpha?: number
  on?: boolean
  shown?: boolean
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

const tint = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** Paints the destructible terrain. Only the scenic backdrop extends past the playfield. */
export class TerrainLayer {
  private gpu: GpuTerrain | null = GpuTerrain.create()
  private reason = this.gpu ? '' : GpuTerrain.reason
  private retries = 0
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
  /** Bumped whenever the terrain cells change. */
  private version = 0
  private dressing: HTMLCanvasElement | null = null
  private dressKey = ''
  private dressBox: Box = { x0: 0, y0: 0, x1: 0, y1: 0 }
  private dressCols: string[] = []
  private viewKey = ''
  private solidKey = ''
  private solid = 0
  scenic = false
  /** Live top surface per column. */
  readonly surface = new Int16Array(W)

  constructor() {
    this.cols = { x0: -PAD_X, count: W + PAD_X * 2, data: new Float32Array((W + PAD_X * 2) * 4) }
  }

  dispose() {
    this.gpu?.dispose()
    this.gpu = null
    this.raster?.dispose()
    this.raster = null
    this.dropProps()
  }

  private dropProps() {
    for (const img of new Set(this.props.map((p) => p.img))) img.width = img.height = 0
    for (const p of this.props) release(p.plate)
    this.props = []
    release(this.dressing)
    this.dressing = null
    this.dressKey = ''
  }

  status() {
    const g = this.gpu
    const live = !!g && !g.lost
    return {
      renderer: live ? 'webgl2' : 'raster',
      fallbackReason: live ? '' : g ? g.failReason || 'WebGL2 context lost' : this.reason,
      retries: this.retries,
      ...(g ? g.status() : {}),
    }
  }

  private install(g: GpuTerrain) {
    g.setup(this.biome, this.lightDir, this.seed, this.smooth.slice(PAD_X, PAD_X + W), this.origin, this.cols, (x) => this.smooth[clamp(x, -PAD_X, W + PAD_X - 1) + PAD_X], this.scenic)
    g.update(this.data, 0, 0, W - 1, H - 1)
    this.refreshCols()
    g.uploadCols()
    this.updateTop()
  }

  /** Brings up a new context when the browser does not restore a lost one, as iOS often does not. */
  private recover() {
    const g = this.gpu
    if (!g?.lost || this.retries >= 3 || document.hidden || performance.now() - g.lostAt < 1500 * (this.retries + 1)) return
    this.retries++
    g.dispose()
    this.gpu = GpuTerrain.create()
    if (!this.gpu) {
      this.reason = GpuTerrain.reason
      return
    }
    this.onGpu((n) => this.install(n))
  }

  setup(state: GameState, biome: Biome, lightDir = -1) {
    this.version++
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
    this.raster?.dispose()
    this.raster = null
    if (!this.gpu) this.refreshCols()
    const ok = this.onGpu((g) => this.install(g))
    if (!ok) this.refreshCols()
    if (!ok || this.gpu?.lost) this.useRaster()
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
      this.reason = err instanceof Error ? err.message : String(err)
      g.dispose()
      this.gpu = null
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
    this.version++
    for (let x = Math.max(0, x0 - 1); x <= Math.min(W - 1, x1 + 1); x++) this.surface[x] = state.terrain.surface(x)
    this.raster?.paint(state, x0, y0, x1, y1)
    this.refreshCols()
    this.onGpu((g) => {
      g.update(this.data, x0, y0, x1, y1)
      g.uploadCols()
      this.updateTop()
    })
  }

  /** Tells the terrain whether the view's zoom changed since the last frame. */
  setZooming(on: boolean) {
    if (this.gpu) this.gpu.zooming = on
  }

  /**
   * Shades the terrain for a fixed view and returns its pixel-aligned image,
   * reporting the device rectangles that changed. Null when the image cannot be composited directly.
   */

  image(cw: number, ch: number, m: DOMMatrix, touch: (x0: number, y0: number, x1: number, y1: number) => void): { cv: HTMLCanvasElement; top: number; x: number; y: number } | null {
    if (!this.state) return null
    if (this.gpu?.lost) this.recover()
    const g = this.gpu
    if (!g || g.lost) return null
    let img: { cv: HTMLCanvasElement; x: number; y: number } | null = null
    if (!this.onGpu((n) => (img = n.world(cw, ch, m))) || g.lost) return null
    const f = img as { cv: HTMLCanvasElement; x: number; y: number } | null
    if (f) {
      if (this.raster) {
        this.raster.dispose()
        this.raster = null
      }
      const top = clamp(f.y, 0, ch)
      if (top >= ch) return null
      if (g.shadedAll) touch(0, top, cw, ch)
      else for (const r of g.shaded) touch(r[0], r[1], r[2], r[3])
      g.shadedAll = false
      g.shaded.length = 0
      return { cv: f.cv, top, x: f.x, y: f.y }
    }
    let top = -1
    if (!this.onGpu((n) => (top = n.shade(cw, ch, m))) || g.lost || top < 0) return null
    if (g.canvas.width !== cw || g.canvas.height !== ch) return null
    if (this.raster) {
      this.raster.dispose()
      this.raster = null
    }
    if (g.shadedAll) touch(0, top, cw, ch)
    else for (const r of g.shaded) touch(r[0], r[1], r[2], r[3])
    g.shadedAll = false
    g.shaded.length = 0
    return { cv: g.canvas, top, x: 0, y: 0 }
  }

  /** Device row below which the terrain is opaque across the whole view, or `ch`. */
  solidRow(m: DOMMatrix, cw: number, ch: number) {
    const x0 = -m.e / m.a
    const x1 = (cw - m.e) / m.a
    if (!this.scenic && (x0 < 0 || x1 > W || (ch - m.f) / m.a > H)) return ch
    if (this.scenic && (x0 < -PAD_X + 12 || x1 > W + PAD_X - 12)) return ch
    const key = `${m.a},${m.e},${m.f},${cw},${ch},${this.version}`
    if (key === this.solidKey) return this.solid
    let low = 0
    const d = this.cols.data
    const a = clamp(Math.floor(x0) + PAD_X - 12, 0, this.cols.count - 1)
    const b = clamp(Math.ceil(x1) + PAD_X + 12, 0, this.cols.count - 1)
    for (let i = a; i <= b; i++) {
      const x = i - PAD_X
      const top = d[i * 4]
      const wall = x >= 1 && x < W - 1 ? Math.max(top, d[i * 4 + 3]) : top + 8
      if (wall > low) low = wall
    }
    this.solidKey = key
    this.solid = clamp(Math.ceil(m.f + (low + 4) * m.a) + 2, 0, ch)
    return this.solid
  }

  draw(c: CanvasRenderingContext2D, view: { x0: number; x1: number; y1: number }, rest?: DOMMatrix) {
    if (!this.state) return
    if (this.gpu?.lost) this.recover()
    if (this.gpu && !this.gpu.lost) {
      c.save()
      const ok = this.onGpu((g) => g.draw(c, rest))
      c.restore()
      if (ok && !this.gpu?.lost) {
        if (this.raster) {
          this.raster.dispose()
          this.raster = null
        }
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
    if (xi < 0 || xi >= W) return this.scenic
    const o = this.origin[xi]
    return this.surface[xi] === o && this.data[o * W + xi] === SOIL && this.cols.data[(xi + PAD_X) * 4 + 2] > 0.8
  }

  private dress() {
    const b = this.biome
    this.tufts = []
    const x0 = this.scenic ? -PAD_X : 0
    const x1 = this.scenic ? W + PAD_X : W
    const skip = { grass: 0.22, moss: 0.42, sand: 0.9, snow: 0.78, rock: 0.82 }[b.dressing]
    for (let x = x0; x < x1; x += 1.4) {
      const r = hash(x * 10, 7, this.seed)
      if (r < skip) continue
      const clump = noise(x * 0.04, 3, this.seed)
      this.tufts.push({ x, y: this.topAt(x), h: 1.2 + clump * clump * 5.5 + hash(x * 10, 9, this.seed) * 2.2, k: hash(x * 10, 11, this.seed) })
    }
    this.dropProps()
    this.dressCols = [
      rgb(tint(b.crustDark, b.crust, 0.35)),
      rgb(tint(b.crust, b.crustLight, 0.25)),
      rgb(b.crustLight),
      rgb(b.crustDark, 0.35),
      rgb(b.crustLight, 0.95),
      rgb(tint(b.crustDark, b.rock, 0.4)),
      rgb(b.crustLight, 0.8),
      rgb(b.id === 'tropical' ? [110, 160, 70] : tint(b.crustDark, [150, 130, 70], 0.4), 0.9),
    ]
    const rng = new Rng(this.seed + 401)
    const sprites = b.props.map((kind) => ({ img: propSprite(b, kind, this.lightDir, rng), rigid: isRigid(kind), kind }))
    // Spawn points stay clear; with varied spacing they can land anywhere in the outer thirds.
    const spawns = this.state!.tanks.map((t) => t.x)
    for (let x = x0 + 12; x < x1 - 6; x += rng.int(34) + 18) {
      if (noise(x * 0.012, 21, this.seed) < 0.3 && rng.next() < 0.6) continue
      const inside = x >= 0 && x < W
      if (inside && spawns.some((sx) => Math.abs(sx - x) < 44)) continue
      const l = x - 8 >= 0 && x + 8 < W ? Math.abs(this.origin[x - 8] - this.origin[x + 8]) : 0
      if (l > 12) continue
      const sp = l > 8 ? sprites[sprites.length - 1] : sprites[rng.int(sprites.length)]
      const s = (inside ? 1 : 1.15) * rng.range(0.78, 1.15) * (l > 8 ? 0.85 : 1)
      this.props.push({
        x,
        y: Math.max(this.topAt(x - 3), this.topAt(x + 3)),
        top: inside ? this.origin[x] : 0,
        img: sp.img,
        s,
        k: rng.next(),
        rigid: sp.rigid,
        kind: sp.kind,
        foot: sp.kind === 'arch' ? Math.round(12 * s) : 3,
      })
    }
  }

  /** Props knocked down since the last call. */
  fallen() {
    const out: { img: HTMLCanvasElement; x: number; y: number; w: number; h: number; kind: PropKind }[] = []
    for (const p of this.props) {
      if (p.x < 0 || p.x >= W) continue
      const up = this.stands(p)
      if (p.up && !up) out.push({ img: p.img, x: p.x, y: p.y + 2, w: (p.img.width / PROP_RES) * p.s, h: (p.img.height / PROP_RES) * p.s, kind: p.kind })
      p.up = up
    }
    return out
  }

  private stands(p: Prop) {
    if (p.x < 0 || p.x >= W) return this.scenic
    return this.holds(p, -p.foot) && this.holds(p, 0) && this.holds(p, p.foot)
  }

  private holds(p: Prop, dx: number) {
    const x = clamp(p.x + dx, 0, W - 1)
    const o = dx ? this.origin[x] : p.top
    return this.surface[x] === o && this.data[o * W + x] === SOIL
  }

  /**
   * Brings each prop's device-resolution image up to date for a fixed view.
   * Sway advances in whole device pixels, so an image is reused until its tip moves.
   */
  stepProps(m: DOMMatrix, x0: number, x1: number, time: number, wind: number, tanks: readonly { x: number }[], quality: ImageSmoothingQuality, touch: (x0: number, y0: number, x1: number, y1: number) => void) {
    const k = m.a
    const view = `${k},${m.e},${m.f}`
    for (const p of this.props) {
      const on = p.x >= x0 - 40 && p.x <= x1 + 40 && this.stands(p)
      if (!on) {
        if (p.shown && p.plate) touch(p.px!, p.py!, p.px! + p.plate.width, p.py! + p.plate.height)
        p.on = p.shown = false
        continue
      }
      let near = 99
      for (const t of tanks) near = Math.min(near, Math.abs(t.x - p.x))
      const alpha = clamp((near - 18) / 30, 0.25, 1)
      const sway = p.rigid ? 0 : Math.sin(time * 0.03 + p.k * 6) * 0.015 + wind * 0.006
      const w = (p.img.width / PROP_RES) * p.s
      const h = (p.img.height / PROP_RES) * p.s
      const tip = Math.round(sway * h * k)
      const key = `${view}:${tip}`
      p.on = true
      if (key !== p.key || !p.plate) {
        if (p.shown && p.plate) touch(p.px!, p.py!, p.px! + p.plate.width, p.py! + p.plate.height)
        const sk = tip / (h * k)
        const pad = Math.ceil(Math.abs(sk) * h * k) + 2
        const left = Math.floor(m.e + (p.x - w / 2) * k) - pad
        const top = Math.floor(m.f + (p.y + 2 - h + 2 * p.s) * k) - 2
        const pw = Math.ceil(w * k) + pad * 2 + 1
        const ph = Math.ceil(h * k) + 4
        p.plate = sized(p.plate ?? null, pw, ph)
        const g = p.plate.getContext('2d')!
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.clearRect(0, 0, pw, ph)
        g.imageSmoothingEnabled = true
        g.imageSmoothingQuality = quality
        g.setTransform(k, 0, 0, k, m.e - left, m.f - top)
        g.translate(p.x, p.y + 2)
        g.transform(1, 0, sk, 1, 0, 0)
        g.drawImage(p.img, -w / 2, -h + 2 * p.s, w, h)
        p.px = left
        p.py = top
        p.key = key
        p.alpha = alpha
        touch(left, top, left + pw, top + ph)
      } else if (!p.shown || p.alpha !== alpha) {
        p.alpha = alpha
        touch(p.px!, p.py!, p.px! + p.plate.width, p.py! + p.plate.height)
      }
      p.shown = true
    }
  }

  propsTop() {
    let top = Infinity
    for (const p of this.props) if (p.on && p.py! < top) top = p.py!
    return top
  }

  dressingTop() {
    return this.dressBox.x1 > this.dressBox.x0 ? this.dressBox.y0 : Infinity
  }

  paintProps(c: CanvasRenderingContext2D, box: Box, dy = 0) {
    c.save()
    c.setTransform(1, 0, 0, 1, 0, -dy)
    c.imageSmoothingEnabled = false
    for (const p of this.props) {
      if (!p.on || !p.plate) continue
      const x = p.px!
      const y = p.py!
      if (x >= box.x1 || y >= box.y1 || x + p.plate.width <= box.x0 || y + p.plate.height <= box.y0) continue
      c.globalAlpha = p.alpha!
      drawPart(c, p.plate, x, y, box)
    }
    c.restore()
  }

  /** Forgets which props the scenery holds, so the next composite repaints them. */
  resetScenery() {
    for (const p of this.props) p.shown = false
    this.viewKey = ''
  }

  /** Scenery drawn before the terrain so the ground overlaps its base. */
  drawBackProps(c: CanvasRenderingContext2D, x0: number, x1: number, time: number, wind: number, tanks: readonly { x: number }[]) {
    const m = c.getTransform()
    for (const p of this.props) {
      if (p.x < x0 - 40 || p.x > x1 + 40 || !this.stands(p)) continue
      // Fade scenery near tanks to keep them readable.
      let near = 99
      for (const t of tanks) near = Math.min(near, Math.abs(t.x - p.x))
      c.globalAlpha = clamp((near - 18) / 30, 0.25, 1)
      const sway = p.rigid ? 0 : Math.sin(time * 0.03 + p.k * 6) * 0.015 + wind * 0.006
      const w = (p.img.width / PROP_RES) * p.s
      const h = (p.img.height / PROP_RES) * p.s
      c.setTransform(m.a, 0, sway * m.a, m.d, m.e + p.x * m.a, m.f + (p.y + 2) * m.d)
      c.drawImage(p.img, -w / 2, -h + 2 * p.s, w, h)
    }
    c.setTransform(m)
    c.globalAlpha = 1
  }

  /** Refreshes the cached band of surface dressing for a fixed view. */
  stepDressing(m: DOMMatrix, cw: number, ch: number, x0: number, x1: number, time: number, wind: number, touch: (x0: number, y0: number, x1: number, y1: number) => void) {
    const k = m.a
    const raw = Math.sin(time * 0.04) * 0.5 + wind * 0.3
    // Half a device pixel of sway is invisible on blades this thin.
    const step = 0.5 / k
    const sway = this.biome.dressing === 'snow' ? 0 : Math.round(raw / step) * step
    const key = `${k},${m.e},${m.f},${cw},${ch},${this.version},${sway}`
    if (key === this.dressKey && this.dressing) return
    const old = this.dressBox
    if (this.dressing && this.viewKey) touch(old.x0, old.y0, old.x1, old.y1)
    let lo = Infinity
    let hi = -Infinity
    for (const t of this.tufts) {
      if (t.x <= x0 - 12 || t.x >= x1 + 12 || !this.intactAt(t.x)) continue
      if (t.y < lo) lo = t.y
      if (t.y > hi) hi = t.y
    }
    const y0 = clamp(Math.floor(m.f + (lo - 12) * k), 0, ch)
    const y1 = clamp(Math.ceil(m.f + (hi + 8) * k), 0, ch)
    this.dressKey = key
    this.viewKey = key
    if (!(hi >= lo) || y1 <= y0) {
      this.dressBox = { x0: 0, y0: 0, x1: 0, y1: 0 }
      this.dressing = sized(this.dressing, 1, 1)
      return
    }
    const cv = (this.dressing = sized(this.dressing, cw, y1 - y0))
    const g = cv.getContext('2d')!
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, cv.width, cv.height)
    g.setTransform(k, 0, 0, k, m.e, m.f - y0)
    this.paintDressing(g, x0, x1, sway)
    this.dressBox = { x0: 0, y0, x1: cw, y1 }
    touch(0, y0, cw, y1)
  }

  stampDressing(c: CanvasRenderingContext2D, box: Box, dy = 0) {
    const d = this.dressBox
    if (!this.dressing || d.x1 <= d.x0) return
    const y0 = Math.max(box.y0, d.y0)
    const y1 = Math.min(box.y1, d.y1)
    if (y1 <= y0) return
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.imageSmoothingEnabled = false
    c.drawImage(this.dressing, box.x0, y0 - d.y0, box.x1 - box.x0, y1 - y0, box.x0, y0 - dy, box.x1 - box.x0, y1 - y0)
    c.restore()
  }

  drawDressing(c: CanvasRenderingContext2D, x0: number, x1: number, time: number, wind: number) {
    this.paintDressing(c, x0, x1, Math.sin(time * 0.04) * 0.5 + wind * 0.3)
  }

  private paintDressing(c: CanvasRenderingContext2D, x0: number, x1: number, sway: number) {
    const b = this.biome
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
      c.fillStyle = this.dressCols[0]
      c.fill(back)
      c.fillStyle = this.dressCols[1]
      c.fill(mid)
      c.fillStyle = this.dressCols[2]
      c.fill(front)
      this.flowers(c, visible, sway, scale)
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
      c.fillStyle = this.dressCols[3]
      c.fill(shade)
      c.fillStyle = this.dressCols[4]
      c.fill(body)
    } else {
      const stoneP = new Path2D()
      const hiP = new Path2D()
      const dry = new Path2D()
      const rocky = b.dressing === 'rock'
      for (const t of this.tufts) {
        if (!visible(t)) continue
        if (!rocky && t.k > 0.62) {
          for (let i = -1; i <= 1; i++) {
            const tx = t.x + i * 2.2 + sway * 0.6
            const ty = t.y - t.h * (0.65 + 0.15 * (1 - Math.abs(i)))
            dry.moveTo(t.x - 0.4 + i * 0.4, t.y + 1)
            dry.quadraticCurveTo(t.x + i, t.y - t.h * 0.4, tx, ty)
            dry.quadraticCurveTo(t.x + i + 0.6, t.y - t.h * 0.3, t.x + 0.5 + i * 0.4, t.y + 1)
          }
        } else {
          const rx = 1.4 + t.k * 2.6
          const ry = (0.8 + t.k * 1.4) * (rocky ? 1.4 : 1)
          stoneP.moveTo(t.x + rx, t.y + 0.4)
          stoneP.ellipse(t.x, t.y + 0.4, rx, ry, 0, 0, Math.PI * 2)
          hiP.moveTo(t.x + L * rx * 0.3 + rx * 0.45, t.y)
          hiP.ellipse(t.x + L * rx * 0.3, t.y, rx * 0.45, ry * 0.4, 0, 0, Math.PI * 2)
        }
      }
      c.fillStyle = this.dressCols[5]
      c.fill(stoneP)
      c.fillStyle = this.dressCols[6]
      c.fill(hiP)
      c.fillStyle = this.dressCols[7]
      c.fill(dry)
      if (rocky || b.id === 'tropical') this.flowers(c, visible, 0, 0.25)
    }
  }

  private flowers(c: CanvasRenderingContext2D, visible: (t: Tuft) => boolean, sway: number, scale: number) {
    const b = this.biome
    if (b.bloom <= 0) return
    const paths = [new Path2D(), new Path2D(), new Path2D()]
    for (const t of this.tufts) {
      const q = (t.k * 13.17) % 1
      if (q > b.bloom || !visible(t)) continue
      const p = paths[Math.floor((q / b.bloom) * 3) % 3]
      const fx = t.x + sway + (((t.k * 7.3) % 1) - 0.5) * 3.2
      const fy = t.y - t.h * scale * 0.62
      const r = 0.8 + ((t.k * 29) % 1) * 0.6
      p.moveTo(fx + r, fy)
      p.arc(fx, fy, r, 0, Math.PI * 2)
    }
    for (let i = 0; i < 3; i++) {
      c.fillStyle = b.flowers[i]
      c.fill(paths[i])
    }
  }
}
