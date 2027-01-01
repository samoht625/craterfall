import { BARREL, pivot, themeFor, type GameState, type Tank } from '../shared/game'
import { Rng, clamp, dirOf } from '../shared/math'
import { GRAVITY, WIND_ACCEL, launchSpeed, type ShotSim, type SimEvent } from '../shared/sim'
import { H, W } from '../shared/terrain'
import { isWeapon, weapon } from '../shared/weapons'
import { isTracer } from './armory'
import { clampCam, coverScale, finite, safeScale, shakeCam } from './camera'
import { BIOMES, TEAM, mix, rgba, type Biome, type BiomeId } from './gfx/biome'
import { Tiles, release, sized } from './gfx/cache'
import { Fx } from './gfx/fx'
import { GpuFx } from './gfx/gpu-fx'
import { Layers } from './gfx/layers'
import { SkyLayer, type Cam } from './gfx/sky'
import { Spectacle, WEATHER_GRADE, weatherFor, type Weather } from './gfx/spectacle'
import { TankCache, visualPivot, type TankPose } from './gfx/tank'
import { TerrainLayer } from './gfx/terrain'
import { platform } from './platform'
import { settings } from './settings'

export { TEAM }

export interface View {
  state: GameState
  sim: ShotSim | null
  aim: { angle: number; power: number } | null
  showArc: boolean
  /** Selected weapon, so the aiming guide follows its flight. */
  weapon?: string
}

/** Debugging and screenshot aid: `?biome=<id>` pins the battlefield look. Nothing in the game offers it. */
const pinnedBiome = (() => {
  const id = new URLSearchParams(location.search).get('biome')
  return id && id in BIOMES ? (id as BiomeId) : null
})()

/** The look of a match, rolled from its seed. Menu backdrops pass their own fixed biome. */
export function biomeFor(state: GameState, backdrop?: BiomeId): Biome {
  if (backdrop && !pinnedBiome) return BIOMES[backdrop]
  const biome = BIOMES[pinnedBiome ?? themeFor(state.seed)]
  // Each match also varies the sky and the distant skyline.
  const r = new Rng(Math.imul(state.seed ^ 0x5c1e, 0x27d4eb2d))
  const cover = r.pick([0.6, 0.85, 1, 1.2])
  const hills = biome.ridgeStyle === 'peaks' && biome.snow !== null && r.next() < 0.25
  return { ...biome, cloudAlpha: Math.min(1, biome.cloudAlpha * cover), ridgeStyle: hills ? 'hills' : biome.ridgeStyle, vary: true }
}

/** Largest backing store in device pixels; covers a Duo open at full 3x. */
const MAX_PIXELS = 6_000_000
const MAX_SIDE = 4096

/** Pixel density for a canvas: the screen's own up to 3x, within a fixed pixel budget. */
function densityFor(cw: number, ch: number, cap: number, pixels = MAX_PIXELS) {
  const native = clamp(finite(window.devicePixelRatio || 1, 1), 0.5, cap)
  const budget = Math.min(Math.sqrt(pixels / (cw * ch)), MAX_SIDE / cw, MAX_SIDE / ch)
  return Math.max(0.5, Math.min(native, budget))
}

export class Renderer {
  private ctx: CanvasRenderingContext2D
  private terrain = new TerrainLayer()
  private sky = new SkyLayer()
  readonly fx = new Fx()
  readonly show = new Spectacle({
    smoke: (x, y, size, life, dark) => this.fx.smoke(x, y, size, life, dark),
    dust: (x, y, vx, size) => void this.fx.dust(x, y, vx, -0.2, 40 + size * 4, size, 0.12, 0.5),
    clod: (x, y, power) => this.fx.clod(x, y, power),
    thunder: (delay) => this.cue?.('thunder', delay),
    burst: (x) => this.cue?.('firework', x),
    surface: (x) => this.terrain.surface[clamp(Math.round(x), 0, W - 1)],
  })
  weather: Weather = 'clear'
  /** Sounds the scene itself asks for. */
  cue: ((name: 'thunder' | 'firework' | 'land' | 'crumble', v: number, x?: number) => void) | null = null
  /** The seat that won, once the match is decided. */
  champion: number | null = null
  private fall = [0, 0]
  private bounce = [0, 0]
  private bounceV = [0, 0]
  private wear = [0, 0]
  private barrel = [-1, -1]
  private turnAt = -100
  private seed = -1
  private biome: Biome = BIOMES.highland
  private tilt = [0, 0]
  private shown = [{ x: 0, y: 0 }, { x: 0, y: 0 }]
  private roll = [0, 0]
  private time = 0
  private dpr = 1
  private cw = 1
  private ch = 1
  private insetTop = 0
  private insetBottom = 0
  private insetLeft = 0
  private insetRight = 0
  private cam: Cam = { scale: 1, ox: 0, oy: 0, cw: 1, ch: 1 }
  private anchor: Cam = { scale: 1, ox: 0, oy: 0, cw: 1, ch: 1 }
  private focusX = W / 2
  private focusY = H / 2
  private zoom = 1
  private snap = true
  private poses: TankPose[] = []
  private lastImpact: { x: number; y: number; t: number } | null = null
  private launch = { x: -1e9, y: -1e9 }
  /** Rendering frames elapsed since the last one, in 60 Hz units. */
  private dt = 1
  private dirtyCtx = false
  private ready = false
  /** Portrait camera: follow the action up close, or show the whole field. */
  overview = false
  ambient = false
  /** Fixed biome of a menu backdrop. Matches leave it unset and roll theirs from the seed. */
  backdrop?: BiomeId
  /** Vertical fraction of the viewport where the ambient tanks sit. */
  ambientLine = 0.8
  private tanks = [new TankCache(), new TankCache()]
  private layers: Layers | null
  private gpu: GpuFx | null = null
  private gpuTried = false
  /** Frames the GPU layer stays up after the last effect, so it does not flicker between shots. */
  private linger = 0
  /** Extra drawing over the scene before GPU effects are laid on it. */
  overlay: ((c: CanvasRenderingContext2D, gpu: GpuFx | null) => void) | null = null
  private groundKey = ''
  private lowDirty = new Tiles()
  /** Props, terrain and dressing composited for a resting camera. */
  private ground: HTMLCanvasElement | null = null
  private lowTop = 0
  private cssM = new DOMMatrix()
  private touchLow = (x0: number, y0: number, x1: number, y1: number) => this.lowDirty.add(x0, y0, x1, y1)
  private shadeCol = ''
  private view2d: DOMMatrix = new DOMMatrix()
  private restM: DOMMatrix = new DOMMatrix()
  private lastK = 0
  private snapped = false
  private phase = { k: 0, x: 0, y: 0 }

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.layers = Layers.create(canvas)
    this.fx.attach(this.layers)
    this.fx.muzzleShift = (i) => {
      const p = this.poses[i]
      if (!p) return { x: 0, y: 0 }
      const d = dirOf(p.angle)
      const v = visualPivot(p)
      return { x: v.x + d.x * BARREL * p.scale - (p.x + d.x * BARREL), y: v.y + d.y * BARREL * p.scale - (p.y - 11 + d.y * BARREL) }
    }
  }

  dispose() {
    this.terrain.dispose()
    this.sky.dispose()
    this.fx.dispose()
    this.show.dispose()
    for (const t of this.tanks) t.dispose()
    this.gpu?.dispose()
    this.gpu = null
    this.layers?.dispose()
    release(this.ground)
    this.ground = null
  }

  private publish() {
    const debug = {
      ...this.terrain.status(),
      ...(this.gpu ? this.gpu.status() : { fx: '2d', fxReason: GpuFx.reason }),
      biome: this.biome.id,
      ambient: this.ambient,
      dpr: this.dpr,
      devicePixelRatio: window.devicePixelRatio,
      canvas: [this.canvas.width, this.canvas.height],
    }
    ;(window as Window & { __craterfallDebug?: typeof debug }).__craterfallDebug = debug
  }

  get portrait() {
    return this.cw - this.insetLeft - this.insetRight < this.ch * 0.9
  }

  /** Fits the canvas to its view. Returns true when the last frame was cleared. */
  resize(cw: number, ch: number, top = 0, bottom = 0, left = 0, right = 0) {
    cw = Math.max(1, finite(cw, 1))
    ch = Math.max(1, finite(ch, 1))
    const moved = cw !== this.cw || ch !== this.ch
    this.cw = cw
    this.ch = ch
    this.insetTop = clamp(finite(top, 0), 0, ch / 2)
    this.insetBottom = clamp(finite(bottom, 0), 0, ch / 2)
    this.insetLeft = clamp(finite(left, 0), 0, cw / 4)
    this.insetRight = clamp(finite(right, 0), 0, cw / 4)
    // Menu scenery sits behind panels, so it gets by on fewer pixels.
    const pixels = platform.pixelBudget ? platform.pixelBudget * (this.ambient ? 0.75 : 1) : MAX_PIXELS
    this.dpr = densityFor(this.cw, this.ch, Math.min(this.ambient ? 2 : 3, platform.densityCap), pixels)
    const bw = Math.max(1, Math.round(this.cw * this.dpr))
    const bh = Math.max(1, Math.round(this.ch * this.dpr))
    const cleared = this.canvas.width !== bw || this.canvas.height !== bh
    if (this.canvas.width !== bw) this.canvas.width = bw
    if (this.canvas.height !== bh) this.canvas.height = bh
    if (moved || this.cam.cw !== cw || this.cam.ch !== ch) this.snap = true
    if (this.ready) this.publish()
    return cleared
  }

  get density() {
    return this.dpr
  }

  get drawn() {
    return this.ready
  }

  private get midX() {
    return (this.insetLeft + this.cw - this.insetRight) / 2
  }

  get scene() {
    return this.biome
  }

  /** Size of the view in CSS pixels. */
  get width() {
    return this.cw
  }

  get height() {
    return this.ch
  }

  toScreen(x: number, y: number) {
    return { x: x * this.cam.scale + this.cam.ox, y: y * this.cam.scale + this.cam.oy }
  }

  get sunAt() {
    return this.sky.sun(this.cam, this.anchor)
  }

  /** Calls attention to the tank whose turn begins. */
  announce(i: number) {
    this.turnAt = this.time
    const s = this.shown[i]
    this.show.ping(s.x, s.y, TEAM[i])
    this.bounceV[i] = 1.6
  }

  toWorld(cx: number, cy: number) {
    return { x: (cx - this.cam.ox) / this.cam.scale, y: (cy - this.cam.oy) / this.cam.scale }
  }

  private setup(state: GameState) {
    this.seed = state.seed
    this.biome = biomeFor(state, this.backdrop)
    this.sky.setup(this.biome, state.seed, (x) => state.terrain.surface(clamp(Math.round(x), 0, W - 1)))
    this.terrain.scenic = this.ambient
    this.terrain.setup(state, this.biome, this.sky.lightDir)
    state.terrain.dirty = null
    this.shadeCol = mix(this.biome.ridges[3], '#0a0d16', 0.4)
    this.groundKey = ''
    this.fx.reset(this.biome)
    this.fx.bind(state)
    state.tanks.forEach((t, i) => (this.shown[i] = { x: t.x, y: t.y }))
    this.weather = this.ambient ? 'clear' : weatherFor(state.seed, this.biome.id)
    this.show.reset(state, this.biome, this.weather)
    this.layers?.grade(WEATHER_GRADE[this.weather])
    // Callouts and flashes need the layers above the GPU canvas.
    if (!this.gpuTried && this.layers) {
      this.gpuTried = true
      this.gpu = GpuFx.create(this.canvas, this.layers.under)
      this.fx.useGpu(this.gpu)
      this.fx.bind(state)
    }
    this.gpu?.setup(this.biome, WEATHER_GRADE[this.weather])
    this.terrain.fallen()
    this.champion = null
    this.wear = [0, 0]
    this.barrel = [-1, -1]
    this.lastImpact = null
    this.snap = true
    this.publish()
  }

  /** Makes sure the scene exists before events for this state arrive. */
  prepare(state: GameState) {
    if (!this.ready || state.seed !== this.seed) {
      this.ready = false
      this.setup(state)
      this.ready = true
    }
    this.fx.bind(state)
    this.show.bind(state)
  }

  handle(events: SimEvent[]) {
    if (!this.ready) return
    this.fx.handle(events)
    for (const e of events) {
      if (e.type === 'fire') {
        this.lastImpact = null
        this.launch = { x: e.x, y: e.y }
        const t = this.poses[e.tank]
        if (t && !this.ambient) {
          const d = dirOf(t.angle)
          this.show.launch(d.x, t.x, t.y, 60)
          this.bounceV[e.tank] = -1.8
        }
      } else if (e.type === 'explode') {
        // Blasts at the barrel are part of the launch, not an impact.
        const atBarrel = Math.hypot(e.x - this.launch.x, e.y - this.launch.y) < 60
        if (Number.isFinite(e.x) && Number.isFinite(e.y) && !atBarrel) this.lastImpact = { x: e.x, y: e.y, t: this.time }
        if (!this.ambient) this.show.explode(e.x, e.y, e.r, e.color, e.style)
      } else if (e.type === 'score') {
        if (Number.isFinite(e.x) && Number.isFinite(e.y)) this.lastImpact = { x: e.x, y: e.y, t: this.time }
        if (!this.ambient) {
          this.wear[e.tank] += Math.abs(e.points)
          this.bounceV[e.tank] = -2
          this.show.hit(e.x, e.y + 12, e.points, TEAM[1 - e.tank])
        }
      }
    }
  }

  private updateCamera(view: View) {
    const { state, sim } = view
    const cw = this.cw
    const ch = this.ch
    const top = this.insetTop
    const bottom = ch - this.insetBottom
    const avail = Math.max(100, bottom - top)
    let peak = H
    for (let x = 0; x < W; x += 16) peak = Math.min(peak, this.terrain.surface[x])
    const lowest = clamp(finite(Math.max(state.tanks[0].y, state.tanks[1].y), H), 0, H)
    const active = state.tanks[state.turn]
    const other = state.tanks[1 - state.turn]
    const ax = clamp(finite(active.x, W / 4), 0, W)
    const ox = clamp(finite(other.x, (W * 3) / 4), 0, W)
    const cover = coverScale(cw)

    let scale: number
    let fx: number
    let fy: number
    if (this.ambient) {
      scale = this.portrait ? cw / 520 : Math.max(cw / W, ch / (H * 1.2))
      fx = W / 2
      // Place the tank line at a fixed fraction of the viewport.
      const line = finite((state.tanks[0].y + state.tanks[1].y) / 2, H / 2)
      fy = line - (ch * (this.ambientLine - 0.5)) / scale
      this.place(scale, fx, fy, true)
      this.anchor = { ...this.cam }
      return
    }

    const uw = Math.max(Math.min(100, cw), cw - this.insetLeft - this.insetRight)
    const shiftOf = (s: number) => (top + avail / 2 - ch / 2) / s
    if (!this.portrait) {
      // Fill the width where possible while keeping the action clear of the HUD.
      const fitW = Math.max(cover, uw / W)
      const need = Math.max(260, lowest - peak + 170)
      scale = Math.min(fitW, avail / need, (ch / H) * 1.35)
      scale = Math.max(scale, Math.min(fitW, ch / H), cover)
      fx = W / 2
      // Rest the world on the bottom edge, lifting it only to keep tanks clear of the dock.
      const rest = H - ch / 2 / scale
      const clear = lowest + 24 - (bottom - ch / 2) / scale
      fy = Math.max(rest, clear)
      if (this.insetBottom === 0 && ch / scale < 400) {
        // Short, wide views keep the tanks on screen.
        const a = clamp(finite(active.y, lowest), 0, H)
        const b = clamp(finite(other.y, lowest), 0, H)
        const ty = Math.abs(a - b) + 90 <= avail / scale ? Math.max(a, b) : a
        fy = Math.min(rest, ty + 50 - (bottom - ch / 2) / scale)
      }
      this.place(scale, fx, fy, this.snap)
      this.anchor = { ...this.cam }
      return
    }

    const fit = Math.max(cover, uw / W)
    // Wider upright screens frame both tanks instead of following one.
    const span2 = Math.abs(ax - ox) + 150
    const base = this.overview ? fit : Math.max(fit, uw >= 540 ? Math.min(uw / span2, avail / 460) : Math.min(uw / 540, avail / 460))
    const dir = ox >= ax ? 1 : -1
    scale = base
    const vw = uw / base
    fx = uw >= 540 ? (ax + ox) / 2 : ax + dir * vw * 0.3
    // Sit the tanks in the lower third of the open area.
    const restY = lowest - (avail * 0.3) / base
    fy = restY

    if (sim && !this.overview) {
      let ex = 0
      let ey = 0
      let n = 0
      let minY = Infinity
      const impact = this.lastImpact && this.time - this.lastImpact.t < 90 ? this.lastImpact : null
      // Once a shot has landed, ignore strays flying off into the sky.
      const landed = !!this.lastImpact
      for (const e of sim.entities) {
        if (e.hidden || e.dead || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue
        if (landed && e.y < -60) continue
        ex += e.x
        ey += e.y
        minY = Math.min(minY, Math.max(e.y, -120))
        n++
      }
      if (n) {
        ex /= n
        ey = Math.max(ey / n, -120)
        fx = ex
        const span = Math.max(1, lowest + 60 - (minY - 80))
        scale = clamp(Math.min(base, avail / span), Math.max(fit, base * 0.8), base)
        fy = (lowest + 60 + (minY - 80)) / 2
        fy = Math.max(fy, Math.min(lowest - 120, ey))
        if (span * scale > avail) fy = minY - 80 + avail / 2 / scale
        const low = lowest - (avail * 0.3) / scale
        fy = clamp(fy, low - 140, low)
      } else if (impact) {
        fx = impact.x
      } else {
        fx = this.focusX
        scale = landed ? base : clamp(this.zoom, fit, base)
        fy = landed ? restY : this.focusY + shiftOf(scale)
      }
    }
    scale = safeScale(scale, cw)
    // Vertical: center the focus in the available area.
    this.place(scale, fx, fy - shiftOf(scale), this.snap, sim ? 0.06 : 0.08)
    this.anchor = clampCam({ scale: base, ox: this.midX - (W / 2) * base, oy: ch / 2 - (restY - shiftOf(base)) * base, cw, ch })
  }

  private place(scale: number, fx: number, fy: number, snap: boolean, k = 0.1) {
    const cw = this.cw
    const ch = this.ch
    scale = this.ambient ? (Number.isFinite(scale) && scale > 0 ? scale : coverScale(cw)) : safeScale(scale, cw)
    fx = finite(fx, W / 2)
    fy = finite(fy, H / 2)
    const goal = this.bound(scale, fx, fy)
    // Ease toward a goal that is already in bounds.
    fx = (this.midX - goal.ox) / scale
    fy = (ch / 2 - goal.oy) / scale
    if (snap || !(this.zoom > 0) || !Number.isFinite(this.zoom + this.focusX + this.focusY)) {
      this.zoom = scale
      this.focusX = fx
      this.focusY = fy
      this.snap = false
    } else {
      const e = 1 - (1 - k) ** this.dt
      this.zoom += (scale - this.zoom) * e
      this.focusX += (fx - this.focusX) * e
      this.focusY += (fy - this.focusY) * e
      // Settle exactly, so a resting camera stops re-shading the terrain.
      if (Math.abs(fx - this.focusX) * scale < 0.2 && Math.abs(fy - this.focusY) * scale < 0.2 && Math.abs(scale - this.zoom) < 2e-4) {
        this.zoom = scale
        this.focusX = fx
        this.focusY = fy
      }
    }
    this.cam = this.bound(this.zoom, this.focusX, this.focusY)
    this.zoom = this.cam.scale
    this.focusX = (this.midX - this.cam.ox) / this.zoom
    this.focusY = (ch / 2 - this.cam.oy) / this.zoom
    // A view that pans moves in whole device pixels, so cached images can follow it pixel for pixel.
    const c = this.cam
    const d = this.dpr
    this.snapped = !this.ambient && W * c.scale > cw + 0.5
    if (this.snapped) {
      const ph = this.phase
      if (ph.k !== c.scale * d) {
        ph.k = c.scale * d
        ph.x = Math.round((c.ox * d - Math.floor(c.ox * d)) * 256) / 256
        ph.y = Math.round((c.oy * d - Math.floor(c.oy * d)) * 256) / 256
      }
      let x = Math.round(c.ox * d - ph.x) + ph.x
      let y = Math.round(c.oy * d - ph.y) + ph.y
      if (x > 0) x -= 1
      if (x < (cw - W * c.scale) * d) x += 1
      if (y < (ch - H * c.scale) * d) y += 1
      c.ox = x / d
      c.oy = y / d
    }
  }

  private bound(scale: number, fx: number, fy: number): Cam {
    const c = { scale, ox: this.midX - fx * scale, oy: this.ch / 2 - fy * scale, cw: this.cw, ch: this.ch }
    return this.ambient ? c : clampCam(c)
  }

  /** Draws one frame. `elapsed` is the time since the last frame in 60 Hz steps. */
  frame(view: View, elapsed = 1) {
    try {
      this.draw(view, elapsed)
    } catch (err) {
      this.dirtyCtx = true
      // Whatever failed, the next frame is drawn the proven way.
      if (this.gpu?.active) {
        this.gpu.fail(err instanceof Error ? err.message : String(err))
        this.fx.useGpu(null)
        this.show.gpu = null
      }
      throw err
    }
  }

  private draw(view: View, elapsed: number) {
    const { state, sim } = view
    this.prepare(state)
    this.dt = clamp(finite(elapsed, 1), 0.25, 6)
    this.terrain.sync(state)
    const dirty = state.terrain.dirty
    if (dirty) {
      state.terrain.dirty = null
      this.terrain.paint(state, dirty.x0, dirty.y0, dirty.x1, dirty.y1)
      if (!this.ambient) {
        const down = this.terrain.fallen()
        for (const p of down) this.show.topple(p)
        if (down.length) this.cue?.('crumble', down.length, down[0].x)
      }
    }
    this.time++
    this.updateCamera(view)
    const c = this.ctx
    const dpr = this.dpr
    if (this.dirtyCtx) {
      this.dirtyCtx = false
      const w = this.canvas.width
      this.canvas.width = 0
      this.canvas.width = w
      this.snap = true
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    const wind = state.wind
    this.fx.dpr = dpr
    this.layers?.begin(this.canvas.width, this.canvas.height, dpr)
    const sh = settings().motion ? clamp(finite(this.fx.shake, 0), 0, 10) : 0
    const sx = sh ? Math.sin(this.time * 1.7) * sh * 0.6 : 0
    const sy = sh ? Math.cos(this.time * 2.3) * sh * 0.6 : 0
    this.fx.shake = sh < 0.15 ? 0 : sh * 0.88
    const cam = this.ambient ? this.cam : shakeCam(this.cam, sx, sy, sh * 0.6)
    const k = dpr * cam.scale
    const x0 = -cam.ox / cam.scale
    const x1 = (this.cw - cam.ox) / cam.scale
    const y0 = -cam.oy / cam.scale
    const y1 = (this.ch - cam.oy) / cam.scale
    const quality: ImageSmoothingQuality = dpr > 2 ? 'medium' : 'high'
    const world = this.view2d
    const rest = this.restM
    rest.a = rest.d = dpr * this.cam.scale
    const ph = this.phase
    const snap = this.snapped
    rest.e = snap ? Math.round(dpr * this.cam.ox - ph.x) + ph.x : dpr * this.cam.ox
    rest.f = snap ? Math.round(dpr * this.cam.oy - ph.y) + ph.y : dpr * this.cam.oy
    const shaken = cam !== this.cam
    const whole = snap && cam.scale === this.cam.scale
    world.a = world.d = k
    world.e = whole ? rest.e + Math.round(dpr * (cam.ox - this.cam.ox)) : dpr * cam.ox
    world.f = whole ? rest.f + Math.round(dpr * (cam.oy - this.cam.oy)) : dpr * cam.oy
    this.terrain.setZooming(rest.a !== this.lastK)
    this.lastK = rest.a
    if (!this.composeScenery(state, rest, world, x0, x1, y0, y1, quality, shaken)) {
      this.groundKey = ''
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
      this.sky.draw(c, this.cam, this.time, wind, this.anchor, this.sky.plated)
      this.drawSkyLife(c)
      c.setTransform(world)
      this.sky.drawMotes(c, x0, x1, y0, Math.min(y1, H), this.time, wind)
      c.imageSmoothingEnabled = true
      c.imageSmoothingQuality = quality
      this.terrain.drawBackProps(c, x0, x1, this.time, wind, state.tanks)
      this.terrain.draw(c, { x0, x1, y1 }, shaken ? rest : undefined)
      this.terrain.drawDressing(c, x0, x1, this.time, wind)
    }
    c.setTransform(world)
    c.imageSmoothingEnabled = true
    c.imageSmoothingQuality = quality
    if (this.time % 30 === 0) this.publish()
    this.want = view.weapon
    const gpu = this.wake(state, sim, world, !!dirty)
    this.fx.drawEmbers(c, state)
    if (!this.ambient) this.show.drawGround(c, wind)

    for (let i = 0; i < 2; i++) this.drawTank(state, i, view)

    if (!this.ambient) {
      this.fx.drawTracerPaths(c, state, !!sim && isTracer(sim.def))
      if (view.aim && view.showArc && !sim && !state.over) this.drawArc(state, view.aim, view.weapon)
      if (!sim) this.drawHints(state)
    }
    if (sim) {
      this.fx.observe(sim)
      this.fx.drawEntities(c, sim, this.cam.scale)
    }
    this.fx.draw(c, wind, this.cam.scale)
    if (!this.ambient) this.show.drawFront(c, wind, x0, x1, y0, y1)

    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (!this.ambient) this.show.drawAir(c, this.cw, this.ch, wind, this.cam)
    if (this.weather !== 'storm' && this.weather !== 'rain') this.sky.drawFlare(c, this.cam, this.anchor)
    if (!this.ambient) this.drawOffscreen(state, sim)
    if (this.overlay) {
      this.overlay(c, gpu)
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    if (gpu) {
      for (let i = 0; i < 2; i++) {
        const p = this.poses[i]
        if (p) gpu.tank(i, p.x, p.y, p.scale)
      }
      gpu.end(settings().motion, elapsed)
    }
    if (this.show.glare > this.fx.flash && settings().motion) {
      this.fx.flash = this.show.glare
      this.fx.flashColor = '#b8c8ff'
    }
    if (this.layers) {
      this.layers.flash(this.fx.flashColor, this.fx.flash)
      this.layers.end()
    } else if (this.fx.flash > 0) {
      c.globalCompositeOperation = 'lighter'
      c.fillStyle = rgba(this.fx.flashColor, this.fx.flash)
      c.fillRect(0, 0, this.cw, this.ch)
      c.globalCompositeOperation = 'source-over'
    }
  }

  /** Opens a GPU frame while effects are live; otherwise the 2D canvas is shown as it is. */
  private wake(state: GameState, sim: ShotSim | null, world: DOMMatrix, changed: boolean) {
    const g = this.gpu
    this.show.gpu = null
    if (!g) return null
    g.touch(state.terrain, changed)
    if (!g.alive) {
      this.fx.swarm?.clear()
      return null
    }
    const live = !!sim || this.fx.busy || (!this.ambient && this.show.busy) || this.holding
    this.linger = live ? 20 : this.linger - 1
    if (this.linger <= 0) {
      g.idle()
      g.prime(world, this.fx.sample)
      if (this.want) this.fx.prepareFor(this.want)
      return null
    }
    g.begin(world)
    this.layers?.cover(true)
    this.show.gpu = g
    this.show.swarm = this.fx.swarm
    return g
  }

  private want: string | undefined

  /** Keeps the GPU layer awake for effects drawn by `overlay`. */
  holding = false

  /**
   * While the camera rests, the sky and the ground are cached images, so a frame
   * only stacks them with the clouds, birds and motes in between.
   */
  private composeScenery(state: GameState, m: DOMMatrix, now: DOMMatrix, x0: number, x1: number, y0: number, y1: number, quality: ImageSmoothingQuality, shaken: boolean) {
    const cv = this.canvas
    const W0 = cv.width
    const H0 = cv.height
    const dpr = this.dpr
    const wind = state.wind
    const css = this.cssM
    css.a = css.d = dpr
    const solid = this.terrain.solidRow(m, W0, H0)
    if (!this.sky.preparePlates(cv, css, this.cam, this.time, this.anchor, Math.min(H0, solid + 64))) return false
    if (this.lowDirty.w !== W0 || this.lowDirty.h !== H0) {
      this.lowDirty.resize(W0, H0)
      this.groundKey = ''
    }
    this.lowDirty.clear()
    const terrain = this.terrain.image(W0, H0, m, this.touchLow)
    if (!terrain) return false
    const key = `${W0}x${H0}:${m.a},${m.e},${m.f}`
    const fresh = key !== this.groundKey || !this.ground
    if (fresh) {
      this.groundKey = key
      this.terrain.resetScenery()
    }
    const rx0 = -m.e / m.a
    const rx1 = (W0 - m.e) / m.a
    this.terrain.stepProps(m, rx0, rx1, this.time, wind, state.tanks, quality, this.touchLow)
    this.terrain.stepDressing(m, W0, H0, rx0, rx1, this.time, wind, this.touchLow)
    const lowTop = Math.max(0, Math.min(terrain.top, this.terrain.propsTop(), this.terrain.dressingTop()))
    if (fresh || lowTop < this.lowTop) {
      this.lowTop = lowTop
      this.ground = sized(this.ground, W0, Math.max(1, H0 - lowTop))
      this.lowDirty.all()
    }
    const lt = this.lowTop
    const ground = this.ground!
    const o = ground.getContext('2d')!
    o.setTransform(1, 0, 0, 1, 0, 0)
    o.imageSmoothingEnabled = false
    for (const r of this.lowDirty.regions()) {
      const box = r
      if (box.y0 < lt) box.y0 = lt
      if (box.y1 <= box.y0) continue
      o.clearRect(box.x0, box.y0 - lt, box.x1 - box.x0, box.y1 - box.y0)
      this.terrain.paintProps(o, box, lt)
      const tc = terrain.cv
      const gx0 = Math.max(box.x0, terrain.x)
      const gx1 = Math.min(box.x1, terrain.x + tc.width)
      const gy0 = Math.max(box.y0, terrain.top)
      const gy1 = Math.min(box.y1, terrain.y + tc.height)
      if (gx1 > gx0 && gy1 > gy0) o.drawImage(tc, gx0 - terrain.x, gy0 - terrain.y, gx1 - gx0, gy1 - gy0, gx0, gy0 - lt, gx1 - gx0, gy1 - gy0)
      this.terrain.stampDressing(o, box, lt)
    }

    const c = this.ctx
    const f = now.a / m.a
    const dx = now.e - m.e * f
    const dy = now.f - m.f * f
    const hidden = shaken ? Math.min(H0, Math.ceil(dy + solid * f) + 2) : solid
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.sky.draw(c, this.cam, this.time, wind, this.anchor, true, hidden)
    this.drawSkyLife(c)
    c.setTransform(now)
    this.sky.drawMotes(c, x0, x1, y0, Math.min(y1, H), this.time, wind)
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.globalAlpha = 1
    c.globalCompositeOperation = 'source-over'
    if (shaken && now.a === m.a && this.snapped) {
      c.imageSmoothingEnabled = false
      c.drawImage(ground, dx, lt + dy)
      if (dx > 0) c.drawImage(ground, 0, 0, 1, ground.height, 0, lt + dy, dx, ground.height)
      if (dx < 0) c.drawImage(ground, W0 - 1, 0, 1, ground.height, W0 + dx, lt + dy, -dx, ground.height)
      if (dy < 0) c.drawImage(ground, 0, ground.height - 1, W0, 1, dx, H0 + dy, W0, -dy)
    } else if (shaken) {
      const gw = W0 * f
      const gy = dy + lt * f
      const gh = ground.height * f
      c.imageSmoothingEnabled = true
      c.imageSmoothingQuality = 'low'
      c.drawImage(ground, dx, gy, gw, gh)
      if (dx > 0) c.drawImage(ground, 0, 0, 1, ground.height, 0, gy, dx + 1, gh)
      if (dx + gw < W0) c.drawImage(ground, W0 - 1, 0, 1, ground.height, dx + gw - 1, gy, W0 - dx - gw + 1, gh)
      if (gy + gh < H0) c.drawImage(ground, 0, ground.height - 1, W0, 1, Math.min(0, dx), gy + gh - 1, Math.max(W0, gw) + Math.abs(dx), H0 - gy - gh + 1)
    } else {
      c.imageSmoothingEnabled = false
      c.drawImage(ground, 0, lt)
    }
    c.restore()
    return true
  }

  private drawSkyLife(c: CanvasRenderingContext2D) {
    if (this.weather === 'meteors' || this.weather === 'storm') this.show.drawSky(c, this.cw, this.sunAt.horizon)
  }

  private drawOffscreen(state: GameState, sim: ShotSim | null) {
    const over = this.layers?.active ? this.layers : null
    const dpr = this.dpr
    const mark = (x: number, y: number, color: string) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      const px = x * this.cam.scale + this.cam.ox
      const py = y * this.cam.scale + this.cam.oy
      if (px >= this.insetLeft - 4 && px <= this.cw - this.insetRight + 4 && py >= this.insetTop - 20) return
      const mx = clamp(px, this.insetLeft + 14, this.cw - this.insetRight - 14)
      const my = clamp(py, this.insetTop + 14, this.ch - this.insetBottom - 14)
      const a = Math.atan2(py - my, px - mx)
      let c = this.ctx
      if (over) {
        const patch = over.patch((mx - 12) * dpr, (my - 12) * dpr, (mx + 12) * dpr, (my + 12) * dpr)
        if (!patch) return
        c = patch.c
        c.setTransform(dpr, 0, 0, dpr, -patch.x, -patch.y)
      }
      c.save()
      c.translate(mx, my)
      c.fillStyle = 'rgba(12,16,26,0.75)'
      c.beginPath()
      c.arc(0, 0, 11, 0, Math.PI * 2)
      c.fill()
      c.rotate(a)
      c.fillStyle = color
      c.beginPath()
      c.moveTo(6, 0)
      c.lineTo(-4, -5)
      c.lineTo(-4, 5)
      c.fill()
      c.restore()
    }
    state.tanks.forEach((t, i) => mark(t.x, t.y - 10, TEAM[i]))
    if (sim) {
      const e = sim.entities.find((q) => !q.hidden)
      if (e) mark(e.x, e.y, e.color)
    }
  }

  private drawTank(state: GameState, i: number, view: View) {
    const c = this.ctx
    const t: Tank = state.tanks[i]
    const s = this.shown[i]
    const prevX = s.x
    if (view.sim || Math.abs(t.x - s.x) > 60) {
      s.x = t.x
      s.y = t.y
    } else {
      const dx = t.x - s.x
      s.x += Math.abs(dx) < 0.3 ? dx : Math.sign(dx) * Math.min(Math.abs(dx), 1.1)
      s.y += (t.y - s.y) * 0.2
      if (Math.abs(dx) > 0.3 && this.time % 6 === 0) this.fx.puff(s.x - Math.sign(dx) * 14, s.y - 12, 2.5, 40)
      if (Math.abs(dx) > 0.3 && this.time % 8 === 0 && !this.ambient) this.fx.dust(s.x - Math.sign(dx) * 12, s.y - 2, -Math.sign(dx) * 0.5, -0.2, 40, 4, 0.1, 0.45)
    }
    if (!this.ambient) {
      // Hulls rock on their suspension after a landing, a shot or a hit.
      if (t.vy > this.fall[i]) this.fall[i] = t.vy
      else if (t.vy === 0 && this.fall[i] > 0) {
        const k = clamp(this.fall[i] / 8, 0, 1)
        if (this.fall[i] > 2.5) {
          this.show.land(s.x, s.y, 0.4 + k * 0.6)
          this.bounceV[i] = -1.5 - k * 2
          this.cue?.('land', k, s.x)
        }
        this.fall[i] = 0
      }
      this.bounceV[i] = (this.bounceV[i] - this.bounce[i] * 0.25) * 0.82
      this.bounce[i] = clamp(this.bounce[i] + this.bounceV[i], -4, 5)
      if (Math.abs(this.bounce[i]) + Math.abs(this.bounceV[i]) < 0.02) this.bounce[i] = this.bounceV[i] = 0
    }
    this.roll[i] += s.x - prevX
    const l = state.terrain.floorBelow(s.x - 10, s.y - 10)
    const r = state.terrain.floorBelow(s.x + 10, s.y - 10)
    const target = t.vy !== 0 ? (this.ambient ? 0 : clamp(t.vx * 0.06 + t.vy * 0.02 * Math.sign(t.vx || 1), -0.5, 0.5)) : clamp(Math.atan2(r - l, 20), -0.55, 0.55)
    this.tilt[i] += (target - this.tilt[i]) * 0.15
    if (Math.abs(target - this.tilt[i]) < 1e-4) this.tilt[i] = target
    if (Math.abs(t.y - s.y) < 1e-3) s.y = t.y
    const active = state.turn === i && !state.over
    let angle = active && view.aim && !view.sim ? view.aim.angle : t.angle
    let hop = 0
    if (this.champion === i) {
      hop = Math.abs(Math.sin(this.time * 0.09)) * 7
      angle = 90 + Math.sin(this.time * 0.12) * 40
    }
    if (!this.ambient) {
      // The barrel swings to large changes and tracks fine ones exactly.
      const prev = this.barrel[i]
      const d = ((angle - prev + 540) % 360) - 180
      angle = prev < 0 || view.sim || Math.abs(d) < 4 ? angle : (prev + d * 0.35 + 360) % 360
      this.barrel[i] = angle
    }
    const scale = this.ambient ? 1.5 : clamp(44 / (32 * this.cam.scale), 1.2, 1.9)
    const pose: TankPose = {
      x: s.x,
      y: s.y - Math.max(-1, this.bounce[i]) - hop,
      tilt: this.tilt[i] + this.bounce[i] * 0.025,
      angle,
      recoil: this.fx.recoil[i],
      hit: this.fx.hit[i],
      roll: this.roll[i] / scale,
      scale,
      time: this.time,
      facing: state.tanks[1 - i].x >= t.x ? 1 : -1,
      wind: state.wind,
      light: this.biome.sun,
      shade: this.shadeCol,
      lamp: this.biome.moon || this.biome.stars ? 1 : 0.25,
    }
    this.poses[i] = pose
    this.tanks[i].draw(c, i, pose)
    if (this.time % 90 === i * 45) this.fx.puff(s.x - pose.facing * 12 * scale, s.y - 13 * scale, 1.8, 45, 0, -0.3)
    // Battered tanks trail smoke.
    if (this.wear[i] > 80 && this.time % (this.wear[i] > 200 ? 14 : 26) === i * 7) this.fx.smoke(s.x - pose.facing * 6, s.y - 14 * scale, 3, 70, true)
    this.fx.recoil[i] = this.fx.recoil[i] < 1e-3 ? 0 : this.fx.recoil[i] * 0.86
    this.fx.hit[i] = this.fx.hit[i] < 1e-3 ? 0 : this.fx.hit[i] * 0.88

    if (active && !view.sim && !this.ambient) {
      const u = 1 / this.cam.scale
      const bob = Math.sin(this.time * 0.08) * 3 * u
      const since = this.time - this.turnAt
      const drop = since < 30 ? (1 - since / 30) ** 3 * 60 * u : 0
      const y = s.y - 34 * scale - 10 * u + bob - drop
      c.save()
      c.translate(s.x, y)
      c.scale(u, u)
      c.globalCompositeOperation = 'lighter'
      this.fx.glow(c, 0, 0, 16, TEAM[i], 0.45 + Math.sin(this.time * 0.08) * 0.15)
      c.globalCompositeOperation = 'source-over'
      c.globalAlpha = 1
      c.lineCap = 'round'
      c.lineJoin = 'round'
      for (const [w, col] of [[5, 'rgba(10,14,24,0.7)'], [2.5, TEAM[i]]] as const) {
        c.strokeStyle = col
        c.lineWidth = w
        c.beginPath()
        c.moveTo(-7, -4)
        c.lineTo(0, 3)
        c.lineTo(7, -4)
        c.stroke()
      }
      c.restore()
    }
  }

  private drawArc(state: GameState, aim: { angle: number; power: number }, wid?: string) {
    const f = wid && isWeapon(wid) ? weapon(wid).spec?.flight : undefined
    if (f && f.kind !== 'arc' && f.kind !== 'line') return
    const line = f?.kind === 'line' || (!!f && (weapon(wid!).spec!.effects[0]?.op === 'beam' || weapon(wid!).spec!.effects[0]?.op === 'trace'))
    const c = this.ctx
    const pose = this.poses[state.turn]
    const p = pivot(state.tanks[state.turn])
    const d = dirOf(aim.angle)
    const vp = visualPivot(pose)
    const mx = vp.x + d.x * BARREL * pose.scale
    const my = vp.y + d.y * BARREL * pose.scale
    const offX = mx - (p.x + d.x * BARREL)
    const offY = my - (p.y + d.y * BARREL)
    let x = p.x + d.x * BARREL
    let y = p.y + d.y * BARREL
    const s = (line ? Math.max(launchSpeed(aim.power), 6) : launchSpeed(aim.power)) * (f?.speed ?? 1)
    const g = line ? 0 : GRAVITY * (f?.g ?? 1)
    let vx = d.x * s
    let vy = d.y * s
    const n = 12 + Math.round(aim.power / 5)
    const u = 1 / this.cam.scale
    const col = TEAM[state.turn]
    c.save()
    c.globalCompositeOperation = 'lighter'
    this.fx.glow(c, mx, my, (10 + aim.power * 0.1) * u, col, 0.6 + Math.sin(this.time * 0.15) * 0.2)
    c.globalCompositeOperation = 'source-over'
    c.globalAlpha = 1
    // A protractor arc around the barrel while aiming.
    c.lineCap = 'round'
    c.strokeStyle = rgba(col, 0.55)
    c.lineWidth = 2.5 * u
    const rad = (-aim.angle * Math.PI) / 180
    c.beginPath()
    c.arc(vp.x, vp.y, 30 * pose.scale, d.x >= 0 ? 0 : Math.PI, rad, d.x >= 0 ? aim.angle <= 180 : aim.angle > 180)
    c.stroke()
    const phase = (this.time / 6) % 3
    for (let i = 0; i < n; i++) {
      vy += g
      if (!line) vx += state.wind * WIND_ACCEL
      x += vx
      y += vy
      if (Math.floor(i + phase) % 3) continue
      const f = i / n
      const blend = Math.max(0, 1 - f * 2)
      const px = x + offX * blend
      const py = y + offY * blend
      const r = (2.6 - f * 1.4) * u
      c.fillStyle = '#0a0e18'
      c.globalAlpha = 0.35 * (1 - f)
      c.beginPath()
      c.arc(px, py, r + 1.2 * u, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = f < 0.35 ? col : '#ffffff'
      c.globalAlpha = 0.95 - f * 0.85
      c.beginPath()
      c.arc(px, py, r, 0, Math.PI * 2)
      c.fill()
    }
    c.globalAlpha = 1
    c.translate(x, y)
    c.scale(u, u)
    c.rotate(this.time * 0.03)
    c.strokeStyle = rgba(col, 0.95)
    c.lineWidth = 2
    c.beginPath()
    c.arc(0, 0, 7, 0, Math.PI * 2)
    for (let q = 0; q < 4; q++) {
      const a = (q * Math.PI) / 2
      c.moveTo(Math.cos(a) * 9, Math.sin(a) * 9)
      c.lineTo(Math.cos(a) * 13, Math.sin(a) * 13)
    }
    c.stroke()
    c.restore()
  }

  private drawHints(state: GameState) {
    const c = this.ctx
    const hints = state.tanks[state.turn].hints
    if (!hints.length) return
    const u = 1 / this.cam.scale
    c.save()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    hints.forEach((h, i) => {
      c.save()
      c.translate(h.x, h.y)
      c.scale(u, u)
      c.fillStyle = '#67e8f9'
      c.beginPath()
      c.arc(0, 0, 3.5, 0, Math.PI * 2)
      c.fill()
      const label = h.offset === 0 ? '0°' : `${h.offset > 0 ? '+' : ''}${h.offset}°`
      const ly = -16 - (i % 2) * 16
      c.font = '700 11px "JetBrains Mono", ui-monospace, monospace'
      const w = c.measureText(label).width + 10
      c.fillStyle = 'rgba(10,14,24,0.75)'
      c.beginPath()
      c.roundRect(-w / 2, ly - 7, w, 14, 7)
      c.fill()
      c.fillStyle = '#a5f3fc'
      c.fillText(label, 0, ly + 0.5)
      c.restore()
    })
    c.restore()
  }
}
