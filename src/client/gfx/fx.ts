import type { GameState } from '../../shared/game'
import { dirOf } from '../../shared/math'
import type { BeamStyle, BlastStyle, Entity, FieldKind, ShotSim, SimEvent } from '../../shared/sim'
import { EMPTY, H, W } from '../../shared/terrain'
import { isWeapon, weapon, type WeaponDef } from '../../shared/weapons'
import { categoryOf, isTracer, type Category } from '../armory'
import { isBusy, markBusy, platform } from '../platform'
import { TEAM, hex, mix, rgba, type Biome, type RGB } from './biome'
import { SoftLayer } from './cache'
import { Batch, Xform, easeOut, fade, polyline, ribbon } from './fx-draw'
import * as S from './fx-sprites'
import { Look, lampOf, rgbOf, shockTint, type GpuFx } from './gpu-fx'
import { Swarm } from './gpu-swarm'
import type { Layers } from './layers'
import { ANCHORED, drawShape } from './shapes'

type Ctx = CanvasRenderingContext2D
type Img = HTMLCanvasElement
type PKind = 'spark' | 'smoke' | 'clod' | 'shard' | 'ember' | 'streak' | 'glint' | 'drop' | 'splash' | 'bubble' | 'rubble'

interface P {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  grow: number
  color: string
  g: number
  drag: number
  kind: PKind
  rot: number
  /** Sprite set for smoke. */
  set: Img[] | null
  /** Peak opacity. */
  a: number
  /** Frames to wait before appearing. */
  wait: number
}

type Style = BlastStyle | 'muzzle' | 'flare' | 'ring' | 'burst'

interface Blast {
  x: number
  y: number
  r: number
  life: number
  max: number
  color: string
  style: Style
  angle: number
  seed: number
  /** Whether the ground lies just beneath. */
  grounded: boolean
  /** Reduced detail while many blasts overlap. */
  lite: boolean
  /** Share of light this blast may cast; lower where blasts pile up. */
  share: number
  wait: number
}

interface Beam {
  x0: number
  y0: number
  x1: number
  y1: number
  life: number
  max: number
  color: string
  style: BeamStyle
  width?: number
  path: number[]
  forks: number[][]
}

interface Field {
  x: number
  y: number
  r: number
  life: number
  max: number
  kind: FieldKind
  color: string
}

interface Popup {
  x: number
  y: number
  points: number
  life: number
  tank: number
}

/** Smoke left hanging where a projectile passed. */
interface Wake {
  pts: number[]
  life: number
  max: number
  w: number
}

const anchored = (e: Entity) => !!e.shape && ANCHORED.has(e.shape)
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const TAU = Math.PI * 2
const sat = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const SPARE: P = { x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 0, grow: 0, color: '', g: 0, drag: 1, kind: 'spark', rot: 0, set: null, a: 1, wait: 0 }

/** Drops expired entries in place, keeping their order. */
function prune<T extends { life: number }>(list: T[], free?: T[]) {
  let n = 0
  for (let i = 0; i < list.length; i++) {
    const e = list[i]
    if (e.life > 0) list[n++] = e
    else if (free && free.length < 2048) free.push(e)
  }
  list.length = n
}

const FIREWORKS = new Set(['chain', 'crazyivan', 'pineapple', 'spider', 'firecracker', 'scatter'])
const BURROW = new Set(['groundhog', 'worm', 'homingworm', 'piledriver'])

const tints = new Map<string, string>()
function tintOf(a: string, b: string, t: number) {
  const key = a + b + t
  let v = tints.get(key)
  if (!v) {
    if (tints.size > 400) tints.clear()
    tints.set(key, (v = mix(a, b, t)))
  }
  return v
}

/** Whether a color is warm enough to read as ordinary fire. */
function warm(color: string) {
  const [r, g, b] = hex(color)
  return r >= g && r >= b && r - b > 60
}

const isHex = (c: string) => c[0] === '#' && c.length === 7

/** Sprites waiting to be uploaded to the GPU between frames. */
let uploads: Img[] = []
let uploader: GpuFx | null = null

let warming = false
/** Prepares the remaining sprites between frames while no shot is in flight. */
function scheduleWarmup(delay = 200) {
  if (warming || typeof setTimeout === 'undefined') return
  warming = true
  const tick = () => {
    if (isBusy()) {
      // Sprites the shot in flight is about to need are still worth one slice at a time.
      if (S.warmingSoon()) S.warmUp()
      return void setTimeout(tick, S.warmingSoon() ? 50 : 250)
    }
    const t0 = performance.now()
    let more = true
    while (more && performance.now() - t0 < 4) {
      const img = uploads.pop()
      if (img) uploader?.preload(img)
      else more = S.warmUp() || uploads.length > 0
    }
    if (more) setTimeout(tick, 20)
    else warming = false
  }
  setTimeout(tick, delay)
}

const RAINBOW = ['#ff5a5a', '#ffa53d', '#ffe14d', '#6ee36e', '#4dc3ff', '#a77bff', '#ff6fd8']

export class Fx {
  private ps: P[] = []
  private free: P[] = []
  private soft = new SoftLayer()
  private light = new SoftLayer()
  private gather = this.soft
  private layers: Layers | null = null
  private xf = new Xform()
  private batch = new Batch()
  private gathering = false
  private atm!: S.Atmosphere

  /** Hands large additive light to layers the browser composites. */
  attach(layers: Layers | null) {
    this.layers = layers
    if (layers) this.light.host(layers.light, layers.lightCtx)
  }
  private pipeline: GpuFx | null = null
  /** Extra effects that only exist on the GPU path. */
  swarm: Swarm | null = null
  /** The pipeline while it takes this frame's sprites. */
  private gpu: GpuFx | null = null

  useGpu(g: GpuFx | null) {
    this.pipeline = g
    this.swarm = g ? new Swarm(g) : null
    if (this.swarm && this.biome) this.swarm.reset(this.biome)
    uploader = g
    this.prepared.clear()
    if (g) {
      uploads = S.onWarmed((img) => uploads.push(img)).slice()
      this.uploadCommon()
    } else {
      S.onWarmed(null)
      uploads = []
    }
  }

  private uploadCommon() {
    if (!this.pipeline || !this.atm) return
    const a = this.atm
    uploads.push(...a.rocks, ...a.dust, ...a.soot, ...a.smoke, ...a.steam, S.haloMaster(), S.shockMaster(), S.muzzleSprite(null))
    scheduleWarmup()
  }

  /** A sprite to run the GPU pipeline with before the first shot. */
  get sample() {
    return S.haloMaster()
  }

  private prepared = new Set<string>()
  /** Bakes the sprites a weapon will need before it lands. */
  prepareFor(id: string | undefined) {
    if (!id || this.prepared.has(id) || !this.atm || !isWeapon(id)) return
    this.prepared.add(id)
    const def = weapon(id)
    const col = def.color
    if (!isHex(col)) return
    const spec = def.spec
    const text = spec ? JSON.stringify(spec) : ''
    const has = (s: string) => text.includes(`"${s}"`)
    const pack = def.kind === 'pack'
    const cat = categoryOf(def)
    S.warmSoon(() => S.glowSprite(col))
    if (cat === 'Energy') {
      S.warmSoon(() => S.muzzleSprite(col))
      S.warmSoon(() => S.jetSprite(col))
    }
    if (has('nuke') || has('lucky')) S.warmMushroom()
    if (has('plasma') || def.kind === 'crazyivan' || has('nova') || has('vortex')) {
      S.warmSoon(() => Object.values(S.plasmaSprites(col)))
      S.warmSoon(() => S.flareSprite(col))
      S.warmSoon(() => S.vapor(tintOf(col, '#3a3050', 0.45)))
    }
    if (has('firework')) for (const c of [col, ...RAINBOW]) S.warmSoon(() => S.fireworkFrames(c))
    if (has('zap') || has('lightning') || has('electric')) {
      S.warmSoon(() => S.boltSprites(col))
      if (pack) S.warmSoon(() => S.boltSprites(tintOf('#8fd0ff', col, 0.5)))
      S.warmSoon(() => S.flareSprite(col))
    }
    if (has('laser')) {
      S.warmSoon(() => [S.beamSprite(col), S.pulseSprite(col), S.flareSprite(col)])
    }
    if (has('tornado')) S.warmSoon(() => S.vapor(tintOf(col, '#9aa0aa', 0.4)))
    if (has('wave')) S.warmSoon(() => S.vapor(tintOf(col, '#ffffff', 0.6)))
    if (has('dirt') && has('beam')) S.warmSoon(() => S.spraySprite(col))
    scheduleWarmup(30)
  }

  private get extra() {
    return this.pipeline?.alive ? this.swarm : null
  }

  /** Whether anything worth waking the GPU for is on screen. */
  get busy() {
    return this.blasts.length + this.beams.length + this.fields.length > 0 || !!this.swarm?.busy
  }

  private op(c: Ctx, add: boolean) {
    c.globalCompositeOperation = add ? 'lighter' : 'source-over'
    if (this.gpu) this.gpu.additive = add
  }

  private img(c: Ctx, img: Img, x: number, y: number, w: number, h: number) {
    if (this.gpu?.image(img, 0, 0, 0, x, y, w, h, c.globalAlpha)) return
    c.drawImage(img, x, y, w, h)
  }

  /** A sprite crossfading into the next frame of its animation. */
  private morph(c: Ctx, img: Img, next: Img, m: number, x: number, y: number, r: number, a: number) {
    if (a <= 0.01 || r <= 0) return
    if (this.gpu?.image(img, 0, 0, 0, x - r, y - r, r * 2, r * 2, Math.min(1, a), next, m)) return
    this.body(c, m < 0.5 ? img : next, x, y, r, a)
  }

  /** Device pixels per CSS pixel, which sets how finely large soft sprites are gathered. */
  dpr = 1
  private blasts: Blast[] = []
  private beams: Beam[] = []
  private popups: Popup[] = []
  private webs: { x: number; y: number; r: number; life: number }[] = []
  private embers: { x: number; y: number; life: number; max: number }[] = []
  private fields: Field[] = []
  /** Screen flash intensity from very large blasts. */
  flash = 0
  flashColor = '#ffd9a0'
  private def: WeaponDef | null = null
  private cat: Category = 'Explosive'
  private trails = new Map<Entity, number[]>()
  private wakes = new Map<Entity, Wake>()
  private fading: Wake[] = []
  private tracerPaths: number[][] = []
  private tracerOwner = -1
  private tracerMap = new Map<Entity, number[]>()
  private seen = new WeakSet<Entity>()
  private sniperPath: number[] = []
  private state: GameState | null = null
  private biome!: Biome
  private observed = -10
  private crowd = 0
  shake = 0
  recoil = [0, 0]
  hit = [0, 0]
  time = 0
  /** Visual muzzle offset applied to the muzzle flash. */
  muzzleShift: (tank: number) => { x: number; y: number } = () => ({ x: 0, y: 0 })

  reset(biome: Biome) {
    this.biome = biome
    for (const p of this.ps) if (this.free.length < 2048) this.free.push(p)
    this.ps.length = 0
    this.blasts = []
    this.beams = []
    this.popups = []
    this.webs = []
    this.embers = []
    this.fields = []
    this.flash = 0
    this.shake = 0
    this.recoil = [0, 0]
    this.hit = [0, 0]
    this.atm = S.atmosphere(biome)
    this.swarm?.reset(biome)
    S.muzzleSprite(null)
    S.jetSprite(null)
    S.shockSprite('#ffd9a0')
    S.vaporRing()
    const dirt = biome.dirt
    S.warmSoon(() => S.ejectaFrames(dirt))
    this.prepared.clear()
    this.uploadCommon()
    scheduleWarmup()
    this.trails.clear()
    this.wakes.clear()
    this.fading = []
    this.tracerPaths = []
    this.tracerOwner = -1
  }

  bind(state: GameState) {
    this.state = state
    this.swarm?.bind(state.terrain)
    // A full practice arsenal is too long to prepare; those weapons are prepared as they are picked.
    if (this.pipeline) for (const t of state.tanks) if (t.weapons.length <= 16) for (const id of t.weapons) this.prepareFor(id)
  }

  glow(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, a = 1) {
    const s = S.glowSprite(color)
    const alpha = Math.max(0, Math.min(1, a))
    if (this.gpu?.image(s, 0, 0, 0, x - r, y - r, r * 2, r * 2, alpha)) return
    c.globalAlpha = alpha
    if (this.gather.min !== Infinity && this.gather.add(s, x, y, r, alpha)) return
    c.drawImage(s, x - r, y - r, r * 2, r * 2)
  }

  /** Soft colored light without a white core. */
  private halo(c: Ctx, x: number, y: number, r: number, color: string, a: number) {
    if (a <= 0.01) return
    const alpha = Math.min(1, a)
    // Real lights now carry the wide cast of each blast.
    if (this.gpu?.additive && isHex(color) && this.gpu.halo(S.haloMaster(), x, y, r, rgbOf(color), alpha * 0.5)) return
    const s = S.haloSprite(color)
    if (this.gpu?.image(s, 0, 0, 0, x - r, y - r, r * 2, r * 2, alpha * 0.5)) return
    if (this.gather.min !== Infinity && this.gather.add(s, x, y, r, alpha)) return
    c.globalAlpha = alpha
    c.drawImage(s, x - r, y - r, r * 2, r * 2)
  }

  private lit(c: Ctx, img: Img, x: number, y: number, r: number, a: number) {
    if (a <= 0.01) return
    const alpha = Math.min(1, a)
    if (this.gpu?.image(img, 0, 0, 0, x - r, y - r, r * 2, r * 2, alpha * 0.75)) return
    if (this.gather.min !== Infinity && this.gather.add(img, x, y, r, alpha)) return
    c.globalAlpha = alpha
    c.drawImage(img, x - r, y - r, r * 2, r * 2)
  }

  private shockRing(c: Ctx, color: string, x: number, y: number, r: number, a: number, gain = 0.75) {
    if (a <= 0.01 || r <= 0) return
    if (this.gpu?.additive && isHex(color) && this.gpu.tinted(S.shockMaster(), x, y, r, r, shockTint(color), Math.min(1, a) * gain)) return
    if (gain === 1) this.sprite(c, S.shockSprite(color), x, y, r, a)
    else this.lit(c, S.shockSprite(color), x, y, r, a)
  }

  /** Alpha-blended sprite, gathered at low resolution when that is cheaper. */
  private body(c: Ctx, img: Img, x: number, y: number, r: number, a: number) {
    if (a <= 0.01 || r <= 0) return
    const alpha = Math.min(1, a)
    if (this.gpu?.image(img, 0, 0, 0, x - r, y - r, r * 2, r * 2, alpha)) return
    if (this.gathering && this.soft.add(img, x, y, r, alpha)) return
    c.globalAlpha = alpha
    c.drawImage(img, x - r, y - r, r * 2, r * 2)
  }

  private sprite(c: Ctx, img: Img, x: number, y: number, r: number, a: number) {
    if (a <= 0.01 || r <= 0) return
    if (this.gpu?.image(img, 0, 0, 0, x - r, y - r, r * 2, r * 2, Math.min(1, a))) return
    c.globalAlpha = Math.min(1, a)
    c.drawImage(img, x - r, y - r, r * 2, r * 2)
  }

  private spun(c: Ctx, img: Img, x: number, y: number, r: number, ang: number, a: number) {
    if (a <= 0.01 || r <= 0) return
    c.globalAlpha = Math.min(1, a)
    this.xf.spin(c, img, x, y, ang, r)
  }

  dispose() {
    if (this.pipeline && uploader === this.pipeline) {
      uploader = null
      uploads = []
      S.onWarmed(null)
    }
    this.soft.dispose()
    this.light.dispose()
  }

  private add(kind: PKind, x: number, y: number, vx: number, vy: number, life: number, size: number, color: string, g = 0.1, drag = 0.98, grow = 0): P {
    if (this.ps.length > 1400 * platform.effects) return SPARE
    const p = this.free.pop() ?? { ...SPARE }
    p.x = x
    p.y = y
    p.vx = vx
    p.vy = vy
    p.life = p.max = life
    p.size = size
    p.color = color
    p.g = g
    p.drag = drag
    p.kind = kind
    p.grow = grow
    p.rot = rnd(0, 6.28)
    p.set = null
    p.a = 1
    p.wait = 0
    this.ps.push(p)
    return p
  }

  private cloud(set: Img[], x: number, y: number, vx: number, vy: number, life: number, size: number, grow: number, a: number, g = -0.004, drag = 0.95) {
    const p = this.add('smoke', x, y, vx, vy, life, size, '', g, drag, grow)
    p.set = set
    p.a = a
    return p
  }

  puff(x: number, y: number, size = 6, life = 60, vx = rnd(-0.4, 0.4), vy = rnd(-0.7, -0.2)) {
    if (!this.atm) return
    this.cloud(this.atm.smoke, x, y, vx, vy, life, size, size * 0.018, 0.6, -0.004, 0.96)
  }

  smoke(x: number, y: number, size: number, life: number, dark: boolean) {
    if (this.atm) this.cloud(dark ? this.atm.soot : this.atm.smoke, x, y, rnd(-0.15, 0.15), rnd(-0.7, -0.4), life, size, 0.1, dark ? 0.4 : 0.5, -0.003, 0.98)
  }

  dust(x: number, y: number, vx: number, vy: number, life: number, size: number, grow = 0.15, a = 0.6) {
    return this.cloud(this.atm.dust, x, y, vx, vy, life, size, grow, a, -0.002, 0.94)
  }

  clod(x: number, y: number, power = 2) {
    const cols = this.atm.clods
    this.add('clod', x, y, rnd(-power, power), rnd(-power * 1.6, -0.5), rnd(30, 55), rnd(1, 2.6), cols[(Math.random() * 3) | 0], 0.14, 0.99)
  }

  private rubble(x: number, y: number, vx: number, vy: number, life: number, size: number) {
    this.add('rubble', x, y, vx, vy, life, size, '', 0.16, 0.995)
  }

  blast(x: number, y: number, r: number, color: string, style: Blast['style'], life = 26, angle = 0) {
    if (this.blasts.length > 60 * platform.effects) this.blasts.shift()
    const b: Blast = { x, y, r, color, style, life, max: life, angle, seed: (Math.random() * 1024) | 0, grounded: false, lite: this.blasts.length > 14 * platform.effects, share: 1, wait: 0 }
    if (this.blasts.length > 1 && style !== 'burst' && style !== 'nuke') {
      let near = 0
      for (const o of this.blasts) {
        if (o.style === 'burst' || o.style === 'ring' || o.style === 'dirt') continue
        const reach = (o.r + r) * 1.3 + 10
        if (Math.abs(o.x - x) < reach && Math.abs(o.y - y) < reach) near += o.life / o.max
      }
      b.share = 1 / (1 + near * 0.6)
    }
    this.blasts.push(b)
    return b
  }

  /** Ground level near (x, y), or `y` when there is none close by. */
  private floor(x: number, y: number, reach: number) {
    const T = this.state?.terrain
    if (!T) return y
    const g = T.floorBelow(x, y - reach)
    return g < y + reach * 1.5 && g < H ? g : y
  }

  private nearGround(x: number, y: number, r: number) {
    const T = this.state?.terrain
    if (!T) return true
    return T.solid(x, y + r + 4) || T.solid(x, y + 6) || T.solid(x - r * 0.8, y + r * 0.8) || T.solid(x + r * 0.8, y + r * 0.8)
  }

  handle(events: SimEvent[]) {
    if (!this.biome) return
    for (const e of events) {
      if ('x' in e && !Number.isFinite(e.x + e.y)) continue
      if ('r' in e && !(e.r >= 0 && Number.isFinite(e.r))) continue
      switch (e.type) {
        case 'fire': {
          this.def = weapon(e.weapon)
          markBusy()
          this.prepareFor(e.weapon)
          this.owner = e.tank
          this.cat = categoryOf(this.def)
          this.recoil[e.tank] = 1
          this.trails.clear()
          this.dropWakes()
          this.sniperPath = []
          if (isTracer(this.def)) {
            this.tracerPaths = []
            this.tracerMap.clear()
            this.tracerOwner = e.tank
          } else if (this.tracerOwner === e.tank) this.tracerPaths = []
          const t = this.state?.tanks[e.tank]
          const ang = t ? t.angle : 45
          const d = dirOf(ang)
          const sh = this.muzzleShift(e.tank)
          const x = e.x + sh.x
          const y = e.y + sh.y
          const energy = this.cat === 'Energy'
          const muzzleCol = energy ? this.def.color : '#ffb347'
          const size = 15 + Math.min(8, this.def.radius / 8)
          this.blast(x, y, size, muzzleCol, energy ? 'flare' : 'muzzle', 14, Math.atan2(d.y, d.x))
          if (!energy) {
            this.blast(x + d.x * 6, y + d.y * 6, 11, '#e8e4dc', 'ring', 36, Math.atan2(d.y, d.x))
            for (let i = 0; i < 5; i++) {
              const s = 0.5 + i * 0.35
              this.cloud(this.atm.steam, x + d.x * 4, y + d.y * 4, d.x * s + rnd(-0.3, 0.3), d.y * s + rnd(-0.3, 0.3), rnd(45, 75), rnd(4, 6.5), 0.12, 0.55, -0.004, 0.94).wait = 3
            }
          }
          for (let i = 0; i < 9; i++) this.add('spark', x, y, d.x * rnd(2.5, 6) + rnd(-1.2, 1.2), d.y * rnd(2.5, 6) + rnd(-1.2, 1.2), rnd(8, 18), 1.2, energy ? muzzleCol : '#ffd27a', 0.05, 0.9)
          this.shake = Math.max(this.shake, 1.5)
          this.extra?.muzzle(x, y, d.x, d.y, muzzleCol, energy)
          break
        }
        case 'explode':
          this.explode(e.x, e.y, e.r, e.color, e.style)
          break
        case 'score': {
          this.hit[e.tank] = 1
          const last = this.popups.find((p) => p.tank === e.tank && p.life > 55)
          if (last) {
            last.points += e.points
            last.life = 80
          } else if (this.popups.length < 8) this.popups.push({ x: e.x, y: e.y - 10, points: e.points, life: 80, tank: e.tank })
          for (let i = 0; i < 6; i++) this.add('spark', e.x, e.y + 12, rnd(-3, 3), rnd(-3, 0), 16, 1.2, e.points > 0 ? '#ffe08a' : '#ff6b6b', 0.1)
          // Armor chips fly off a solid hit.
          if (!last) this.extra?.hit(e.x, e.y + 12, e.points)
          if (!last && Math.abs(e.points) >= 10) for (let i = 0; i < 5; i++) this.add('clod', e.x, e.y + 10, rnd(-3, 3), rnd(-4.5, -2), rnd(35, 55), rnd(1.5, 2.5), i % 2 ? TEAM[e.tank] : '#3a3f4a', 0.16, 0.99)
          break
        }
        case 'beam': {
          const max = e.style === 'dirt' ? 40 : e.style === 'zap' ? 30 : e.style === 'laser' ? 20 : 32
          if (this.beams.length > 40) this.beams.shift()
          const b: Beam = { ...e, life: max, max, path: e.style === 'sniper' ? this.sniperPath.slice() : [], forks: [] }
          this.beams.push(b)
          if (Number.isFinite(e.x0 + e.y0 + e.x1 + e.y1)) this.extra?.beam(e.x0, e.y0, e.x1, e.y1, e.color, e.style)
          if (e.style === 'dirt') {
            const dx = e.x1 - e.x0
            const dy = e.y1 - e.y0
            for (let i = 0; i < 50; i++) {
              const f = Math.random()
              this.clod(e.x0 + dx * f, e.y0 + dy * f, 2.5)
            }
            for (let i = 0; i < 9; i++) {
              const f = (i + 0.5) / 9
              this.dust(e.x0 + dx * f, e.y0 + dy * f, dx * 0.006, dy * 0.006 - 0.2, rnd(40, 60), 6 + f * 16, 0.2, 0.6).wait = i * 2.5
            }
            this.shake = Math.max(this.shake, 3)
          }
          if (e.style === 'zap') {
            this.restrike(b)
            this.blast(e.x1, e.y1, 18, e.color, 'electric', 20)
            this.shake = Math.max(this.shake, 3)
          }
          if (e.style === 'laser' && this.beams.length < 12) {
            const a = Math.atan2(e.y0 - e.y1, e.x0 - e.x1)
            for (let i = 0; i < 5; i++) {
              const q = a + rnd(-1.3, 1.3)
              const s = rnd(1.5, 4)
              this.add('spark', e.x1, e.y1, Math.cos(q) * s, Math.sin(q) * s, rnd(8, 16), 1.2, e.color, 0.06, 0.92)
            }
          }
          break
        }
        case 'field': {
          if (this.fields.length > 16) this.fields.shift()
          const max = Math.max(12, e.life)
          this.fields.push({ x: e.x, y: e.y, r: e.r, kind: e.kind, color: e.color, life: max, max })
          if (e.kind === 'quake') this.shake = Math.max(this.shake, 6)
          break
        }
        case 'web':
          if (this.webs.length > 16) this.webs.shift()
          this.webs.push({ x: e.x, y: e.y, r: e.r, life: 60 })
          this.fireworks(e.x, e.y, 30, '#e2e8f0')
          break
        case 'dirt': {
          const n = Math.min(30, 8 + e.r / 2)
          for (let i = 0; i < n; i++) this.clod(e.x + rnd(-e.r, e.r) * 0.5, e.y, 2.4)
          for (let i = 0; i < 4; i++) this.dust(e.x + rnd(-e.r, e.r) * 0.5, e.y, rnd(-0.8, 0.8), rnd(-0.6, 0), 55, 7 + Math.min(10, e.r * 0.2), 0.15)
          if (this.def?.kind === 'magicwall') for (let i = 0; i < 8; i++) this.add('glint', e.x + rnd(-8, 8), e.y + rnd(-4, 10), rnd(-0.5, 0.5), rnd(-1.2, -0.3), 30, 2, '#c4b5fd', 0)
          break
        }
        case 'sound':
          if (e.name === 'tommy') this.recoil[this.owner] = 0.6
          if (e.name === 'rumble') this.shake = Math.max(this.shake, 2.5)
          break
        case 'tracer':
          this.blast(e.x, e.y, 8, '#22d3ee', 'electric', 16)
          break
        default: {
          const never: never = e
          void never
        }
      }
    }
  }

  private owner = 0

  private fireworks(x: number, y: number, r: number, color: string) {
    const busy = this.ps.length > 500 ? 0.4 : 1
    const n = Math.round(Math.min(16, 8 + Math.floor(r / 2)) * busy)
    const hue = [color, '#fff3c4', '#ffd166', color]
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd(-0.1, 0.1)
      const s = rnd(1.5, 2.5) + r * 0.08
      this.add('streak', x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(22, 40), 1.4, hue[i % 4], 0.05, 0.93)
    }
    for (let i = 0; i < 3 * busy; i++) this.add('glint', x + rnd(-r, r), y + rnd(-r, r), 0, 0, rnd(15, 30), 2.5, '#ffffff', 0)
  }

  /** Radial spray of sparks. */
  private sparks(x: number, y: number, n: number, s0: number, s1: number, l0: number, l1: number, color: string, g = 0.08, drag = 0.94, lift = 0.8) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU)
      const s = rnd(s0, s1)
      this.add('spark', x, y, Math.cos(a) * s, Math.sin(a) * s - lift, rnd(l0, l1), rnd(0.9, 1.6), color, g, drag)
    }
  }

  explode(x: number, y: number, r: number, color: string, style: BlastStyle) {
    if (!this.atm) return
    const kind = this.def?.kind ?? 'shell'
    const R = Math.max(6, r)
    const pack = kind === 'pack'
    const main = style === 'ice' ? '#bfeaff' : style === 'electric' ? (pack ? tintOf('#8fd0ff', color, 0.5) : '#8fd0ff') : style === 'dirt' ? '#d6a46b' : style === 'fire' || style === 'nuke' ? (pack ? tintOf('#ff9a3c', color, 0.3) : '#ff9a3c') : style === 'acid' ? '#8dff3a' : style === 'water' ? '#4fb8ff' : color
    const load = (this.ps.length + this.blasts.length * 25) / platform.effects
    const busy = load > 1000 ? 0.3 : load > 550 ? 0.55 : 1
    const count = (n: number) => Math.max(1, Math.round(n * busy))
    const grounded = this.nearGround(x, y, R)
    const atm = this.atm
    if (FIREWORKS.has(kind) && style !== 'dirt') this.fireworks(x, y, R, this.def!.color)
    // Stacked detonations feed the same mushroom cloud.
    const prev = style === 'nuke' ? this.blasts.find((o) => o.style === 'nuke' && o.max - o.life < 60 && Math.abs(o.x - x) < o.r && Math.abs(o.y - y) < o.r) : undefined
    this.extra?.explode(x, y, R, main, style, grounded, !!prev)
    if (r >= 70 && style !== 'dirt' && style !== 'water') {
      this.flash = Math.max(this.flash, Math.min(0.4, r / 240))
      this.flashColor = style === 'nuke' ? '#fff0d0' : main
    }
    const life = 30 + Math.min(24, r / 3)
    const k = Math.sqrt(R / 30)

    switch (style) {
      case 'firework': {
        const b = this.blast(x, y, R, main, style, 36 + Math.min(12, r / 4))
        b.grounded = grounded
        const n = count(Math.min(14, 6 + r / 3))
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + rnd(-0.2, 0.2)
          const s = (rnd(1.6, 2.6) + r * 0.09) * 1.1
          this.add('streak', x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(26, 46), 1.4, i % 3 ? color : '#fff3c4', 0.05, 0.93)
        }
        for (let i = 0; i < count(Math.min(8, 3 + r / 5)); i++) this.add('glint', x + rnd(-R, R) * 1.5, y + rnd(-R, R) * 1.5, 0, 0.2, rnd(16, 30), 3, color, 0.01).wait = rnd(8, 30)
        if (R > 12 && !b.lite && b.share > 0.6) this.cloud(atm.smoke, x, y, rnd(-0.3, 0.3), -0.3, 60, R * 0.5 + 3, 0.12, 0.35).wait = 12
        if (grounded) for (let i = 0; i < count(4); i++) this.clod(x, y, 1.5 + r / 20)
        break
      }
      case 'acid': {
        const b = this.blast(x, y, R, main, style, life + 8, rnd(0, TAU))
        b.grounded = grounded
        for (let i = 0; i < count(Math.min(18, 6 + r / 2.5)); i++) this.add('splash', x, y, rnd(-2.6, 2.6) * k, rnd(-4, -0.8) * k, rnd(25, 45), rnd(1.1, 2.3) * Math.min(1.4, k + 0.3), '#8dff3a', 0.13)
        for (let i = 0; i < count(Math.min(10, 3 + r / 4)); i++) this.add('bubble', x + rnd(-R, R) * 0.7, y + rnd(-R, R * 0.3) * 0.5, rnd(-0.3, 0.3), rnd(-1, -0.4), rnd(30, 60), rnd(1.8, 4) * Math.min(1.3, k + 0.3), '#a6ff5a', -0.01).wait = rnd(0, 14)
        if (R > 8) {
          const fumes = S.vapor('#7fd63a')
          for (let i = 0; i < count(Math.min(5, 2 + r / 12)); i++) this.cloud(fumes, x + rnd(-R, R) * 0.5, y - R * 0.2, rnd(-0.5, 0.5), rnd(-0.8, -0.3), rnd(50, 80), R * 0.45 + 3, 0.15, 0.5).wait = 4 + i * 3
        }
        break
      }
      case 'water': {
        const b = this.blast(x, y, R, main, style, life)
        b.grounded = grounded
        for (let i = 0; i < count(Math.min(20, 6 + r * 0.5)); i++) {
          const q = rnd(-1, 1)
          if (grounded) this.add('splash', x + q * R * 0.3, y, q * 2.6 * k, rnd(-5, -1.8) * k, rnd(28, 50), rnd(0.9, 2) * Math.min(1.4, k + 0.3), '#7cc8ff', 0.15)
          else {
            const a = rnd(0, TAU)
            const s = rnd(1.5, 3.5) * k
            this.add('splash', x, y, Math.cos(a) * s, Math.sin(a) * s - 0.8, rnd(25, 45), rnd(0.9, 2), '#7cc8ff', 0.13)
          }
        }
        if (R > 10) {
          const mist = S.vapor('#cfeaff')
          for (let i = 0; i < count(Math.min(3, 1 + r / 14)); i++) this.cloud(mist, x + rnd(-R, R) * 0.6, y - R * 0.3, rnd(-0.8, 0.8), rnd(-0.7, -0.1), rnd(35, 50), R * 0.45 + 3, 0.2, 0.45).wait = 6
        }
        break
      }
      case 'nuke': {
        if (prev) {
          if (prev.r < 100) prev.r = Math.max(prev.r, R) + R * 0.25
          else prev.r = Math.max(prev.r, R)
          this.sparks(x, y, count(10), 3, 8, 20, 36, '#ffc35a', 0.06, 0.95)
          this.shake = 10
          break
        }
        const b = this.blast(x, y, R, main, style, R < 40 ? 140 : 200)
        b.grounded = grounded
        b.lite = false
        this.sparks(x, y, count(36), 3 * Math.min(1, k), 10 * Math.min(1, k), 24, 50, '#ffc35a', 0.06, 0.95)
        for (let i = 0; i < count(24); i++) this.clod(x + rnd(-r, r) * 0.5, y, 6)
        for (let i = 0; i < count(10); i++) this.rubble(x, y, rnd(-5, 5), rnd(-7, -3), 100, rnd(2, 4))
        for (let i = 0; i < count(14); i++) this.add('ember', x + rnd(-R, R) * 0.6, y - rnd(0, R), rnd(-1.5, 1.5), rnd(-2.5, -0.5), rnd(70, 140), rnd(1, 1.8), '#ffb04a', -0.005, 0.98).wait = rnd(10, 50)
        for (let i = 0; i < count(8); i++) {
          const side = i % 2 ? 1 : -1
          const dx = x + side * R * rnd(0.7, 1.5)
          const g = this.floor(dx, y, R)
          if (g === y && this.state) continue
          this.dust(dx, g - 6, side * rnd(0.6, 1.6), rnd(-0.5, -0.1), rnd(70, 110), R * 0.18 + 4, 0.18, 0.55).wait = 8 + Math.abs(dx - x) * 0.15
        }
        this.scorch(x, y, r)
        this.shake = 10
        break
      }
      case 'ice': {
        const b = this.blast(x, y, R, main, style, life + 2, rnd(0, TAU))
        b.grounded = grounded
        for (let i = 0; i < count(Math.min(14, 5 + r / 3)); i++) {
          const a = rnd(0, TAU)
          const s = rnd(1.2, 3.4) * k
          this.add('shard', x + Math.cos(a) * R * 0.3, y + Math.sin(a) * R * 0.3, Math.cos(a) * s, Math.sin(a) * s - 0.8, rnd(24, 42), rnd(1.6, 3.4) * Math.min(1.5, k + 0.3), '#dff6ff', 0.1, 0.97)
        }
        this.add('glint', x, y, 0, 0, 16, 4 + R * 0.15, '#bfeaff', 0)
        if (R > 9) {
          for (let i = 0; i < count(Math.min(6, r / 6)); i++) this.add('glint', x + rnd(-R, R), y + rnd(-R, R), 0, 0, rnd(14, 24), rnd(2, 4), '#bfeaff', 0).wait = rnd(4, 28)
          const frost = S.vapor('#cdeeff')
          for (let i = 0; i < count(Math.min(3, 1 + r / 14)); i++) {
            const a = rnd(0, TAU)
            this.cloud(frost, x + Math.cos(a) * R * 0.4, y + Math.sin(a) * R * 0.4, Math.cos(a) * 0.8, Math.sin(a) * 0.6 + 0.1, rnd(40, 55), R * 0.5 + 3, 0.15, 0.5, 0.003)
          }
        }
        break
      }
      case 'electric': {
        const b = this.blast(x, y, R, main, style, life - 4, rnd(0, TAU))
        b.grounded = grounded
        this.sparks(x, y, count(Math.min(20, 8 + r / 3)), 2 * k, 5 * k, 10, 24, tintOf(main, '#ffffff', 0.4), 0.03, 0.9, 0)
        if (R > 14) this.cloud(atm.smoke, x, y, 0, -0.5, 60, R * 0.45, 0.12, 0.35).wait = 14
        break
      }
      case 'dirt': {
        const b = this.blast(x, y, R, main, style, life + 6)
        b.grounded = grounded
        for (let i = 0; i < count(Math.min(60, 10 + r)); i++) this.clod(x + rnd(-r, r) * 0.6, y + rnd(-r, r) * 0.3, 2 + r / 16)
        for (let i = 0; i < count(Math.min(10, 2 + r / 6)); i++) this.rubble(x + rnd(-r, r) * 0.4, y - 2, rnd(-2.5, 2.5) * Math.min(1.8, k), rnd(-5, -2) * Math.min(1.6, k + 0.2), rnd(50, 90), rnd(1.5, 3.4) * Math.min(1.6, k + 0.3))
        const n = count(Math.min(8, 2 + r / 8))
        for (let i = 0; i < n; i++) {
          const q = rnd(-1, 1)
          this.dust(x + q * r * 0.6, y - rnd(0, r) * 0.6, q * (1 + r * 0.035), rnd(-1.8, -0.2) * Math.min(1.6, k), rnd(60, 100), Math.min(28, 5 + r * 0.3), 0.2, 0.65).wait = i
        }
        break
      }
      case 'plasma': {
        const b = this.blast(x, y, R, main, style, life + 4, rnd(0, TAU))
        b.grounded = grounded
        this.sparks(x, y, count(Math.min(20, 5 + r / 2.5)), 1 + r * 0.03, 2 + r * 0.1, 14, 30, color, 0.01, 0.93, 0)
        if (R > 10) {
          for (let i = 0; i < count(Math.min(8, r / 4)); i++) this.add('ember', x + rnd(-R, R) * 0.6, y + rnd(-R, R) * 0.6, rnd(-1, 1), rnd(-1.2, 0.4), rnd(35, 70), rnd(0.9, 1.6), color, -0.01, 0.96)
          const wisps = S.vapor(tintOf(color, '#3a3050', 0.45))
          for (let i = 0; i < count(Math.min(4, 1 + r / 14)); i++) this.cloud(wisps, x + rnd(-R, R) * 0.4, y + rnd(-R, R) * 0.4, rnd(-0.5, 0.5), rnd(-0.7, -0.2), rnd(45, 70), R * 0.5 + 3, 0.15, 0.4).wait = 10
        }
        if (grounded) {
          for (let i = 0; i < count(Math.min(10, 2 + r / 4)); i++) this.clod(x + rnd(-r, r) * 0.4, y, 1.5 + r / 16)
          if (r > 10) this.scorch(x, y, r)
        }
        break
      }
      case 'tiny': {
        const b = this.blast(x, y, R, main, style, 18, rnd(0, TAU))
        b.grounded = grounded
        this.sparks(x, y, count(Math.min(10, 5 + r / 2)), 0.8, 1.8 + r / 8, 10, 24, '#ffc35a', 0.08, 0.94)
        for (let i = 0; i < count(Math.min(8, 3 + r / 3)); i++) this.clod(x + rnd(-r, r) * 0.4, y, 1.5 + r / 14)
        if (busy > 0.5 && Math.random() < 0.6) this.cloud(atm.smoke, x, y - 2, rnd(-0.2, 0.2), -0.5, rnd(30, 45), R * 0.6 + 2, 0.1, 0.4).wait = 5
        break
      }
      case 'fire': {
        const dur = 34 + Math.min(30, r * 0.55)
        const b = this.blast(x, y, R, main, style, dur)
        b.grounded = grounded
        // Satellite billows break up the outline of larger blasts.
        const sats = b.lite ? 0 : R >= 50 ? 2 : R >= 18 ? 1 : 0
        for (let i = 0; i < sats; i++) {
          const a = grounded ? -Math.PI / 2 + ((i + 0.5) / sats - 0.5) * 3 + rnd(-0.3, 0.3) : (i / sats) * TAU + rnd(0, 1)
          const d = R * rnd(0.5, 0.7)
          const s = this.blast(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.85 - (grounded ? R * 0.2 : 0), R * rnd(0.55, 0.7), main, 'burst', dur * rnd(0.6, 0.75))
          s.wait = 1 + i * 3 + rnd(0, 3)
          s.lite = true
          // Drawn behind the main fireball.
          this.blasts.splice(this.blasts.indexOf(b), 0, this.blasts.pop()!)
        }
        if (pack && !warm(color) && !b.lite) this.sparks(x, y, count(8), 1.5, 2.5 + r / 10, 16, 30, color)
        this.sparks(x, y, count(Math.min(30, 6 + Math.floor(r / 1.8))), 1, 2 + r / 9, 14, 34, '#ffc35a')
        // Smoke climbs out of the fireball in a loose column.
        const smokes = count(Math.min(8, 2 + Math.floor(r / 8)))
        for (let i = 0; i < smokes; i++) {
          const f = i / smokes
          const q = rnd(-1, 1) * (1 - f * 0.5)
          const p = this.cloud(i % 3 === 0 ? atm.soot : atm.smoke, x + q * r * 0.6, y - r * (0.1 + f * 0.6), q * (0.5 + r * 0.018), -(0.5 + f * 1.3 + rnd(0, 0.3)) * (0.7 + r / 70), rnd(70, 110), r * rnd(0.32, 0.5) + 3, r * 0.004 + 0.06, 0.7, -0.006, 0.965)
          p.wait = dur * (0.2 + f * 0.35 + rnd(0, 0.1))
        }
        for (let i = 0; i < Math.min(12, r / 3.5) * busy; i++) this.add('ember', x, y, rnd(-2.5, 2.5), rnd(-3.5, -0.5), rnd(50, 100), rnd(0.8, 1.5), '#ffb04a', 0.035, 0.97)
        if (grounded) {
          // Low dust that rolls out along the ground.
          for (let i = 0; i < count(R > 30 ? 6 : 4); i++) {
            const side = i % 2 ? 1 : -1
            const dx = x + side * r * rnd(0.6, 1.1)
            this.dust(dx, this.floor(dx, y, r) - 3, side * rnd(0.8, 2) * Math.min(1.5, k + 0.2), rnd(-0.4, 0), rnd(45, 75), r * 0.24 + 3, 0.12, 0.6)
          }
          if (r >= 16) for (let i = 0; i < count(Math.min(8, r / 5)); i++) this.rubble(x, y - 4, rnd(-3, 3) * Math.min(1.5, k), rnd(-5.5, -2.5) * Math.min(1.4, k + 0.2), rnd(60, 100), rnd(1.4, 3))
        }
        const clods = count(BURROW.has(kind) || this.cat === 'Burrowing' ? 26 : Math.min(22, 4 + r / 2.5))
        if (grounded || BURROW.has(kind)) for (let i = 0; i < clods; i++) this.clod(x + rnd(-r, r) * 0.4, y, 1.5 + r / 14)
        this.scorch(x, y, r)
        break
      }
      default: {
        const never: never = style
        void never
      }
    }
    this.shake = Math.min(9, this.shake + r / 12)
  }

  private scorch(x: number, y: number, r: number) {
    const st = this.state
    if (!st) return
    const n = Math.min(16, 4 + r / 3)
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU)
      const ex = x + Math.cos(a) * (r + 1.5)
      const ey = y + Math.sin(a) * (r + 1.5)
      if (ex < 0 || ex >= W || ey < 0 || ey >= H) continue
      if (st.terrain.data[Math.floor(ey) * W + Math.floor(ex)] === EMPTY) continue
      const life = rnd(120, 260)
      this.embers.push({ x: ex, y: ey, life, max: life })
    }
    if (this.embers.length > 200) this.embers.splice(0, this.embers.length - 200)
  }

  private dropWakes() {
    for (const w of this.wakes.values()) this.retire(w)
    this.wakes.clear()
  }

  private retire(w: Wake) {
    if (w.pts.length < 6) return
    if (this.fading.length > 16) this.fading.shift()
    this.fading.push(w)
  }

  /** Per-frame observation of live projectiles. */
  observe(sim: ShotSim) {
    this.owner = sim.owner
    this.def = sim.def
    this.cat = categoryOf(sim.def)
    this.observed = this.time
    markBusy()
    this.crowd = sim.entities.length
    const st = sim.state
    const kind = sim.def.kind
    for (const e of sim.entities) {
      if (!this.seen.has(e)) {
        this.seen.add(e)
        if (e.look === 'ice' && kind !== 'pack' && sim.entities.indexOf(e) === sim.entities.findIndex((q) => q.look === 'ice')) {
          this.blast(e.x, e.y, 26, '#bfeaff', 'ice', 34, rnd(0, TAU))
          for (let i = 0; i < 20; i++) this.add('shard', e.x, e.y, rnd(-3, 3), rnd(-3, 1), rnd(25, 45), rnd(1.8, 3.8), '#dff6ff', 0.08)
          for (let i = 0; i < 6; i++) this.add('glint', e.x + rnd(-20, 20), e.y + rnd(-20, 20), 0, 0, rnd(20, 40), 4, '#bfeaff', 0)
          const frost = S.vapor('#cdeeff')
          for (let i = 0; i < 4; i++) this.cloud(frost, e.x + rnd(-10, 10), e.y + rnd(-10, 10), rnd(-0.8, 0.8), rnd(-0.5, 0.5), 55, 14, 0.15, 0.5)
        }
        if (kind === 'pineapple' && e.look === 'spark' && !this.trails.size) this.fireworks(e.x, e.y, 24, sim.def.color)
      }
      if (e.hidden) continue
      if (kind === 'tracer' || (e.look === 'tracer' && isTracer(sim.def))) {
        let path = this.tracerMap.get(e)
        if (!path) {
          path = []
          this.tracerMap.set(e, path)
          this.tracerPaths.push(path)
        }
        if (e.age % 3 === 0) path.push(e.x, e.y)
      }
      if (kind === 'sniper') this.sniperPath.push(e.x, e.y)
      let tr = this.trails.get(e)
      if (!tr) {
        tr = []
        this.trails.set(e, tr)
      }
      tr.push(e.x, e.y)
      const crowd = sim.entities.length > 40
      const keep = crowd ? 10 : this.cat === 'Precision' ? 60 : this.cat === 'Energy' ? 36 : e.look === 'spark' || e.look === 'bullet' ? 18 : sim.entities.length <= 3 ? 72 : 48
      if (tr.length > keep) tr.splice(0, tr.length - keep)

      if (e.shape && (ANCHORED.has(e.shape) || (e.vx === 0 && e.vy === 0))) continue
      if (crowd && (e.shape === 'bead' || this.time % 3)) continue
      switch (e.look) {
        case 'missile':
          this.wake(e, 3.6, 90)
          if (this.time % 3 === 0) this.cloud(this.atm.night > 1 ? this.atm.steam : this.atm.smoke, e.x - e.vx * 2, e.y - e.vy * 2, rnd(-0.15, 0.15), rnd(-0.15, 0.15), 50, 6.5, 0.12, 0.36, -0.004, 0.96).wait = 5
          break
        case 'worm': {
          const under = st.terrain.solid(e.x + e.vx * 2.5, e.y + e.vy * 2.5) || st.terrain.solid(e.x - e.vy * 2, e.y + e.vx * 2)
          if (under && e.age > 5) {
            if (this.time % 2 === 0) this.clod(e.x, e.y, 1.6)
            const top = st.terrain.surface(e.x)
            if (this.time % 3 === 0 && e.y - top < 120) {
              this.clod(e.x + rnd(-6, 6), top - 1, 1.4)
              if (this.time % 9 === 0) this.dust(e.x, top - 2, rnd(-0.3, 0.3), -0.3, 40, 6, 0.12)
            }
            this.shake = Math.max(this.shake, 0.8)
          }
          break
        }
        case 'fire':
          if (Math.random() < 0.1) this.add('ember', e.x, e.y - 6, rnd(-0.4, 0.4), rnd(-1.2, -0.4), rnd(25, 45), 1, '#ffb04a', -0.01)
          if (Math.random() < 0.04) this.add('drop', e.x, e.y, rnd(-0.5, 0.5), 0.2, 20, 1.6, '#ff8a2a', 0.12)
          if (Math.random() < 0.025) this.cloud(this.atm.soot, e.x, e.y - 12, rnd(-0.3, 0.3), -0.6, 70, 5, 0.12, 0.5)
          break
        case 'ice':
          if (Math.random() < 0.02) this.add('glint', e.x, e.y, 0, 0, 14, 3, '#bfeaff', 0)
          break
        case 'roller':
          if (e.vy === 0 && this.time % 5 === 0) this.dust(e.x, e.y, -e.vx * 0.1, -0.2, 32, 3.5, 0.1, 0.5)
          break
        case 'bomb':
          this.wake(e, 3, 56)
          break
        case 'shell':
          this.wake(e, 2.4, 48)
          break
        case 'bullet':
        case 'tracer':
        case 'spark':
        case 'dirt':
        case 'spider':
        case 'zap':
          break
        default: {
          const never: never = e.look
          void never
        }
      }
    }
    for (const e of this.trails.keys()) if (e.dead) this.trails.delete(e)
    for (const [e, w] of this.wakes)
      if (e.dead || e.hidden) {
        this.wakes.delete(e)
        this.retire(w)
      }
  }

  private wake(e: Entity, w: number, len: number) {
    let k = this.wakes.get(e)
    if (!k) {
      if (this.wakes.size > 12) return
      k = { pts: [], life: 40, max: 40, w }
      this.wakes.set(e, k)
    }
    if (e.age % 2 && k.pts.length) {
      k.pts[k.pts.length - 2] = e.x
      k.pts[k.pts.length - 1] = e.y
      return
    }
    k.pts.push(e.x, e.y)
    if (k.pts.length > len) k.pts.splice(0, 2)
  }

  drawEmbers(c: CanvasRenderingContext2D, state: GameState) {
    if (!this.embers.length) return
    c.save()
    c.globalCompositeOperation = 'lighter'
    c.imageSmoothingQuality = 'low'
    const hot = S.glowSprite('#ff8a2a')
    const cool = S.glowSprite('#ff4a1a')
    for (const m of this.embers) {
      m.life--
      if (!state.terrain.solid(m.x, m.y)) m.life = 0
      const t = m.life / m.max
      if (t <= 0) continue
      const fl = 0.7 + Math.sin(this.time * 0.2 + m.x) * 0.3
      const r = 3 + t * 3
      c.globalAlpha = t * fl
      c.drawImage(t > 0.5 ? hot : cool, m.x - r, m.y - r, r * 2, r * 2)
    }
    c.restore()
    prune(this.embers)
  }

  drawTracerPaths(c: CanvasRenderingContext2D, state: GameState, live: boolean) {
    if (!this.tracerPaths.length) return
    if (!live && (state.turn !== this.tracerOwner || !state.tanks[state.turn].hints.length)) return
    c.save()
    c.fillStyle = 'rgba(103,232,249,0.55)'
    c.beginPath()
    for (const p of this.tracerPaths) {
      for (let i = 0; i < p.length; i += 2) {
        c.moveTo(p[i] + 1.1, p[i + 1])
        c.arc(p[i], p[i + 1], 1.1, 0, TAU)
      }
    }
    c.fill()
    c.restore()
  }

  drawEntities(c: CanvasRenderingContext2D, sim: ShotSim, zoom: number) {
    const k = Math.max(1, Math.min(1.6, 0.9 / zoom))
    c.save()
    c.lineCap = 'round'
    c.lineJoin = 'round'
    c.imageSmoothingQuality = 'low'
    for (const w of this.wakes.values()) this.drawWake(c, w, k)
    for (const e of sim.entities) {
      if (e.hidden) continue
      const tr = this.trails.get(e)
      if (tr && tr.length > 4 && e.look !== 'fire' && e.look !== 'ice' && e.look !== 'worm' && !(e.shape && (ANCHORED.has(e.shape) || e.shape === 'hammer' || e.shape === 'turret'))) this.trail(c, e, tr, k)
    }
    this.batch.flush(c)
    c.globalCompositeOperation = 'source-over'
    c.globalAlpha = 1
    for (const e of sim.entities) if (!e.hidden) this.entity(c, e, k)
    c.restore()
    if (this.pipeline?.active) this.swarm?.carry(sim.entities, anchored)
  }

  private glowFn = (c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, a?: number) => this.glow(c, x, y, r, color, a)

  /** Continuous smoke ribbon that widens and thins with age. */
  private drawWake(c: Ctx, w: Wake, k: number) {
    const p = w.pts
    if (p.length < 6) return
    const f = w.life / w.max
    const spread = 1 + (1 - f) * 0.8
    const col = this.atm.night > 1 ? '#a8a8c0' : '#9d989a'
    c.globalAlpha = 1
    c.beginPath()
    if (!ribbon(c, p, w.w * 1.9 * k * spread, w.w * 0.6 * k * spread, 14)) return
    c.fillStyle = fade(c, p, col, 0.3 * f)
    c.fill()
    c.beginPath()
    ribbon(c, p, w.w * 0.9 * k * spread, w.w * 0.35 * k * spread, 14)
    c.fill()
  }

  private trail(c: Ctx, e: Entity, tr: number[], k: number) {
    const color = e.color
    const cat = this.cat
    const width = ((Math.min(e.size, 8) * 1.1 + 1) * k * (cat === 'Precision' ? 0.6 : 1) * (this.crowd <= 3 ? 1.35 : 1)) / 2
    const solid = cat === 'Terrain'
    if (cat === 'Precision' && e.look === 'tracer') {
      c.globalCompositeOperation = 'lighter'
      c.strokeStyle = color
      c.lineWidth = width * 1.4
      c.globalAlpha = 0.6
      c.setLineDash([4, 4])
      c.beginPath()
      polyline(c, tr)
      c.stroke()
      c.setLineDash([])
      c.globalAlpha = 1
    } else if (this.crowd > 16) {
      // Crowds share a few flat ribbons.
      c.globalCompositeOperation = solid ? 'source-over' : 'lighter'
      const n = tr.length
      const mid = (n >> 2) << 1
      this.batch.spike(color, 0.6, tr[n - 2], tr[n - 1], tr[mid], tr[mid + 1], width)
      this.batch.spike(color, 0.3, tr[mid], tr[mid + 1], tr[0], tr[1], width * 0.6)
    } else {
      // Additive color washes out against bright daytime skies, so the body of the trail is blended there.
      const day = !solid && this.atm.night < 1
      c.globalCompositeOperation = solid || day ? 'source-over' : 'lighter'
      c.globalAlpha = 1
      const seg = this.crowd > 6 ? 8 : 14
      c.beginPath()
      if (ribbon(c, tr, 0.1, width * 1.7, seg, 0, 1.2)) {
        c.fillStyle = fade(c, tr, color, solid ? 0.3 : day ? 0.4 : 0.32)
        c.fill()
        c.beginPath()
        ribbon(c, tr, 0.1, width, seg, 0.1, 1.1)
        c.fillStyle = fade(c, tr, color, solid ? 0.6 : 0.8, 0.1)
        c.fill()
        if (cat === 'Explosive' || cat === 'Homing' || cat === 'Energy') {
          c.globalCompositeOperation = 'lighter'
          c.beginPath()
          ribbon(c, tr, 0.05, width * 0.45, seg, 0.45)
          c.fillStyle = fade(c, tr, '#fff6e0', 0.85, 0.45)
          c.fill()
        }
      }
    }
    if ((cat === 'Explosive' || cat === 'Homing') && this.crowd <= 3 && this.time % 3 === 0) this.add('ember', e.x, e.y, rnd(-0.5, 0.5), rnd(-0.3, 0.5), rnd(14, 26), 1, color, 0.03)
    if (cat === 'Spread' && this.time % 3 === 0) this.add('spark', e.x, e.y, rnd(-0.3, 0.3), rnd(-0.3, 0.3), 14, 0.9, color, 0.02)
    if (cat === 'Burrowing' && this.time % 4 === 0) this.add('clod', e.x, e.y, 0, 0, 14, 1, color, 0.05)
    if (cat === 'Energy' && this.time % 4 === 0) this.add('glint', e.x, e.y, 0, 0, 12, 2, color, 0)
    if (cat === 'Elemental' && this.time % 5 === 0) this.add('bubble', e.x, e.y, rnd(-0.3, 0.3), -0.2, 18, 1.2, color, 0)
  }

  private exhaust(c: Ctx, x: number, len: number, w: number, color: string | null, a = 1) {
    const fl = 0.85 + Math.sin(this.time * 1.3 + x) * 0.1 + Math.random() * 0.15
    c.globalAlpha = a
    c.drawImage(S.jetSprite(color), x - len * fl, -w, len * fl + w * 0.2, w * 2)
    c.globalAlpha = 1
  }

  private entity(c: CanvasRenderingContext2D, e: Entity, k: number) {
    const a = Math.atan2(e.vy, e.vx)
    const s = e.size * k
    c.save()
    c.translate(e.x, e.y)
    if (e.shape) {
      drawShape(c, e, e.shape, Math.min(s, 18), this.time, this.glowFn)
      c.restore()
      return
    }
    switch (e.look) {
      case 'fire': {
        const f = 0.85 + Math.sin(this.time * 0.4 + e.x) * 0.15
        const big = Math.max(0.8, Math.min(1.8, e.size / 3)) * k
        c.globalCompositeOperation = 'lighter'
        this.halo(c, 0, -4 * big, 16 * f * big, '#ff6a1a', this.crowd > 30 ? 0.35 : 0.6)
        c.globalCompositeOperation = 'source-over'
        c.globalAlpha = 1
        const fr = S.flames()
        const i = ((this.time * 0.5 + e.x * 0.37) | 0) & 7
        const h = 18 * f * big
        const w = 17 * big
        c.drawImage(fr[i], -w / 2, -h + 2 * big, w, h)
        break
      }
      case 'ice': {
        const r = 3.6 * k
        c.drawImage(S.shards()[((e.age * 0.4 + e.x) | 0) & 7], -r, -r, r * 2, r * 2)
        break
      }
      case 'missile': {
        c.rotate(a)
        c.globalCompositeOperation = 'lighter'
        this.halo(c, -s * 2.4, 0, s * 3.2, '#ff9a40', 0.8)
        c.globalCompositeOperation = 'source-over'
        this.exhaust(c, -s * 1.6, s * 5, s * 1.3, null)
        c.fillStyle = '#e8edf5'
        c.beginPath()
        c.moveTo(s * 2.4, 0)
        c.lineTo(s * 1.2, -s * 0.6)
        c.lineTo(-s * 1.8, -s * 0.6)
        c.lineTo(-s * 1.8, s * 0.6)
        c.lineTo(s * 1.2, s * 0.6)
        c.closePath()
        c.fill()
        c.fillStyle = 'rgba(60,70,100,0.35)'
        c.fillRect(-s * 1.8, s * 0.15, s * 3, s * 0.45)
        c.fillStyle = e.color
        c.fillRect(s * 0.6, -s * 0.6, s * 0.8, s * 1.2)
        c.beginPath()
        c.moveTo(-s * 1.8, -s * 0.6)
        c.lineTo(-s * 2.4, -s * 1.4)
        c.lineTo(-s * 0.8, -s * 0.6)
        c.moveTo(-s * 1.8, s * 0.6)
        c.lineTo(-s * 2.4, s * 1.4)
        c.lineTo(-s * 0.8, s * 0.6)
        c.fill()
        break
      }
      case 'bullet': {
        c.rotate(a)
        c.globalCompositeOperation = 'lighter'
        const col = e.color === '#f8fafc' ? '#bfe8ff' : e.color
        this.glow(c, 0, 0, s * 4, col, 0.8)
        c.globalAlpha = 1
        const sniper = this.def?.kind === 'sniper'
        const L = (sniper ? 22 : 9) * k
        c.drawImage(S.streakSprite(col), -L, -1.8 * k, L + 2 * k, 3.6 * k)
        if (sniper) {
          c.strokeStyle = 'rgba(200,235,255,0.5)'
          c.lineWidth = 0.8
          c.beginPath()
          c.moveTo(2, 0)
          c.lineTo(-8 * k, -5 * k)
          c.moveTo(2, 0)
          c.lineTo(-8 * k, 5 * k)
          c.stroke()
        }
        break
      }
      case 'worm': {
        c.rotate(a)
        for (let i = 4; i >= 0; i--) {
          const r = s - i * 0.45 * k
          const oy = Math.sin(e.age * 0.4 + i) * 1.2
          c.fillStyle = i % 2 ? e.color : '#3b2a20'
          c.beginPath()
          c.arc(-i * 3 * k, oy, Math.max(1, r), 0, Math.PI * 2)
          c.fill()
          c.fillStyle = e.color
          c.beginPath()
          c.arc(-i * 3 * k, oy, Math.max(0.8, r * 0.75), 0, Math.PI * 2)
          c.fill()
        }
        if (this.def?.kind === 'groundhog') {
          c.fillStyle = '#d6d3d1'
          c.beginPath()
          c.moveTo(s * 2.2, 0)
          c.lineTo(s * 0.5, -s)
          c.lineTo(s * 0.5, s)
          c.fill()
        }
        break
      }
      case 'roller': {
        c.rotate(e.x * 0.25)
        c.fillStyle = '#1f2430'
        c.beginPath()
        c.arc(0, 0, s + 0.8, 0, Math.PI * 2)
        c.fill()
        c.fillStyle = e.color
        c.beginPath()
        c.arc(0, 0, s, 0, Math.PI * 2)
        c.fill()
        c.strokeStyle = 'rgba(20,20,30,0.6)'
        c.lineWidth = 1
        c.beginPath()
        c.moveTo(-s, 0)
        c.lineTo(s, 0)
        c.moveTo(0, -s)
        c.lineTo(0, s)
        c.stroke()
        break
      }
      case 'zap': {
        c.globalCompositeOperation = 'lighter'
        this.glow(c, 0, 0, s * 5, e.color, 0.8)
        c.globalCompositeOperation = 'source-over'
        c.globalAlpha = 1
        c.rotate(((this.time / 3) | 0) * 2.4)
        const r = s * 4.2
        c.drawImage(S.boltSprites(e.color)[((this.time / 3) | 0) & 3], -r, -r, r * 2, r * 2)
        break
      }
      case 'spider': {
        c.strokeStyle = '#1a1a24'
        c.lineWidth = 1
        c.beginPath()
        for (let i = 0; i < 4; i++) {
          const yy = (i - 1.5) * 1.6 * k
          c.moveTo(0, 0)
          c.quadraticCurveTo(-s * 1.5, yy - 2, -s * 2.2, yy + 1)
          c.moveTo(0, 0)
          c.quadraticCurveTo(s * 1.5, yy - 2, s * 2.2, yy + 1)
        }
        c.stroke()
        c.fillStyle = '#1a1a24'
        c.beginPath()
        c.arc(0, 0, s, 0, Math.PI * 2)
        c.fill()
        c.fillStyle = '#ff5f7e'
        c.beginPath()
        c.arc(0, 0, s * 0.4, 0, Math.PI * 2)
        c.fill()
        break
      }
      case 'dirt': {
        c.rotate(e.age * 0.2)
        c.fillStyle = e.color
        c.beginPath()
        c.arc(0, 0, s, 0, Math.PI * 2)
        c.fill()
        c.fillStyle = 'rgba(255,255,255,0.3)'
        c.beginPath()
        c.arc(-s * 0.3, -s * 0.3, s * 0.4, 0, Math.PI * 2)
        c.fill()
        break
      }
      case 'bomb': {
        c.rotate(a)
        c.globalCompositeOperation = 'lighter'
        this.glow(c, -s, 0, s * 3, e.color, 0.5)
        c.globalCompositeOperation = 'source-over'
        this.exhaust(c, -s * 1.1, s * 3.2, s * 1.1, null, 0.9)
        c.fillStyle = '#262b36'
        c.beginPath()
        c.ellipse(0, 0, s * 1.3, s, 0, 0, Math.PI * 2)
        c.fill()
        c.strokeStyle = e.color
        c.lineWidth = 1.2
        c.stroke()
        c.fillStyle = 'rgba(255,255,255,0.35)'
        c.beginPath()
        c.ellipse(s * 0.3, -s * 0.4, s * 0.5, s * 0.25, 0, 0, Math.PI * 2)
        c.fill()
        break
      }
      case 'shell': {
        c.globalCompositeOperation = 'lighter'
        this.glow(c, 0, 0, s * 4.4, e.color, 0.75)
        c.rotate(a)
        c.globalCompositeOperation = 'source-over'
        this.exhaust(c, -s * 1.1, s * 4, s * 1.25, this.cat === 'Energy' ? e.color : null)
        c.fillStyle = '#2b2f38'
        c.beginPath()
        c.moveTo(s * 1.9, 0)
        c.quadraticCurveTo(s * 0.8, -s * 0.85, -s * 1.3, -s * 0.75)
        c.lineTo(-s * 1.3, s * 0.75)
        c.quadraticCurveTo(s * 0.8, s * 0.85, s * 1.9, 0)
        c.fill()
        c.fillStyle = e.color
        c.fillRect(-s * 1.1, -s * 0.72, s * 0.6, s * 1.44)
        c.fillStyle = 'rgba(255,255,255,0.7)'
        c.fillRect(-s * 0.3, -s * 0.5, s * 1.1, s * 0.25)
        break
      }
      case 'tracer':
      case 'spark': {
        c.globalCompositeOperation = 'lighter'
        this.glow(c, 0, 0, s * 4, e.color, 0.85)
        c.globalCompositeOperation = 'source-over'
        c.globalAlpha = 1
        c.fillStyle = '#fffbea'
        c.beginPath()
        c.arc(0, 0, s * 0.75, 0, Math.PI * 2)
        c.fill()
        break
      }
      default: {
        const never: never = e.look
        void never
      }
    }
    c.restore()
  }

  draw(c: CanvasRenderingContext2D, wind: number, zoom: number) {
    this.time++
    if (this.wakes.size && this.time - this.observed > 2) this.dropWakes()
    this.flash *= 0.88
    if (this.flash < 0.01) this.flash = 0
    if (!this.atm) return
    if (this.blasts.length > 1 || this.beams.length || this.fields.length) markBusy(600)
    c.save()
    c.imageSmoothingQuality = 'low'
    c.lineCap = 'round'
    c.lineJoin = 'round'
    this.xf.read(c)
    const gpu = (this.gpu = this.pipeline?.active ? this.pipeline : null)
    this.xf.gpu = this.batch.gpu = gpu
    if (gpu) {
      this.swarm!.step(wind)
      this.castFields(gpu)
      this.swarm!.drawBack()
    }
    for (const w of this.webs) {
      w.life--
      const grow = Math.min(1, (60 - w.life) / 10)
      c.globalAlpha = Math.min(1, w.life / 30)
      c.strokeStyle = 'rgba(255,255,255,0.85)'
      c.lineWidth = 0.8
      c.beginPath()
      const R = w.r * grow
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU
        c.moveTo(w.x, w.y)
        c.lineTo(w.x + Math.cos(a) * R, w.y + Math.sin(a) * R)
      }
      for (let ring = 1; ring <= 4; ring++) {
        const rr = (R * ring) / 4
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * TAU
          const px = w.x + Math.cos(a) * rr
          const py = w.y + Math.sin(a) * rr
          if (i === 0) c.moveTo(px, py)
          else {
            const m = a - Math.PI / 10
            c.quadraticCurveTo(w.x + Math.cos(m) * rr * 0.85, w.y + Math.sin(m) * rr * 0.85, px, py)
          }
        }
      }
      c.stroke()
    }
    prune(this.webs)
    c.globalAlpha = 1
    if (this.fields.length) this.drawFields(c)
    this.xf.reset(c)
    this.op(c, false)

    const kk = Math.max(1, Math.min(1.6, 0.9 / zoom))
    for (const w of this.fading) {
      w.life--
      for (let i = 0; i < w.pts.length; i += 2) {
        w.pts[i] += wind * 0.06
        w.pts[i + 1] -= 0.12
      }
      this.drawWake(c, w, kk)
    }
    prune(this.fading)

    const st = this.state
    const soft = this.soft
    // Smoke and fire behind everything else.
    let smoke = 0
    for (const p of this.ps) if (p.kind === 'smoke' && p.wait <= 0 && ++smoke > 3) break
    let heavy = 0
    for (const b of this.blasts) if (b.style === 'fire' || b.style === 'burst' || b.style === 'nuke') heavy += b.style === 'nuke' ? 4 : 1
    this.gathering = !gpu && (smoke > 3 || heavy > 2)
    if (gpu) gpu.look = Look.Smoke
    if (this.gathering) {
      soft.begin(c, 'source-over', this.dpr)
      // Gather nearly everything so draw order holds.
      soft.min = 12
    }
    for (const b of this.blasts) {
      if (b.wait > 0) b.wait--
      else b.life--
    }
    for (const p of this.ps) {
      if (p.wait > 0) {
        p.wait--
        continue
      }
      p.life--
      p.vx *= p.drag
      p.vy = p.vy * p.drag + p.g
      p.x += p.vx + (p.kind === 'smoke' || p.kind === 'ember' ? wind * 0.08 : 0)
      p.y += p.vy
      p.rot += 0.15
      if (p.kind === 'smoke') {
        p.size += p.grow
        const age = p.max - p.life
        const t = age / p.max
        const a = Math.min(1, (1 - t) * 1.6) * p.a * Math.min(1, age / 8)
        const r = p.size * 1.3
        const set = p.set ?? this.atm.smoke
        const v = (p.max * 7) | 0
        if (set.length === 9) {
          const o = (v % 3) * S.PUFF_STAGES
          // Dissolve through the eroded stages.
          const f = sat((t - 0.2) / 0.7) * 2
          const i = Math.min(1, f | 0)
          const m = f - i
          if (gpu) this.morph(c, set[o + i], set[o + i + 1], m, p.x, p.y, r, a)
          else if (m < 0.35 || r * this.xf.s < 24) this.body(c, set[o + (m < 0.5 ? i : i + 1)], p.x, p.y, r, a)
          else if (m > 0.65) this.body(c, set[o + i + 1], p.x, p.y, r, a)
          else {
            const w = (m - 0.35) / 0.3
            this.body(c, set[o + i], p.x, p.y, r, a * (1 - w))
            this.body(c, set[o + i + 1], p.x, p.y, r, a * w)
          }
        } else this.body(c, set[(v & 1) * 2 + (t > 0.55 ? 1 : 0)], p.x, p.y, r, a)
      } else if (p.kind === 'rubble' && st && p.x > 0 && p.x < W && p.y < H && st.terrain.solid(p.x, p.y)) {
        p.y -= Math.max(1, Math.abs(p.vy))
        p.vy = -Math.abs(p.vy) * 0.35
        p.vx *= 0.5
        if (Math.abs(p.vy) < 0.6) {
          p.vy = 0
          p.vx = 0
          p.g = 0
        }
      }
    }
    if (gpu) {
      gpu.markSoft(false)
      gpu.look = Look.Fire
    }
    for (const b of this.blasts) {
      if (b.wait > 0) continue
      if (b.style === 'nuke') this.drawMushroom(c, b, wind)
      else if (b.style === 'fire' || b.style === 'burst') this.drawFire(c, b)
    }
    if (this.gathering) soft.end(c, 'source-over')
    this.gathering = false
    if (gpu) {
      this.swarm!.drawFire()
      gpu.markSoft(true)
      gpu.look = Look.Smoke
    }

    const batch = this.batch
    for (const p of this.ps) {
      if (p.wait > 0) continue
      const t = p.life / p.max
      switch (p.kind) {
        case 'clod':
          batch.rect(p.color, t * 2, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size)
          break
        case 'rubble':
          this.sprite(c, this.atm.rocks[(p.g ? (p.rot * 0.5) | 0 : (p.x | 0)) & 3], p.x, p.y, p.size * 1.5, t * 3)
          break
        case 'splash': {
          const r = p.size * 1.25
          const st2 = Math.min(1, Math.abs(p.vy) * 0.12)
          c.globalAlpha = sat(t * 1.8)
          this.img(c, S.dropSprite(p.color), p.x - r, p.y - r * (1 + st2), r * 2, r * 2 * (1 + st2))
          break
        }
        case 'bubble':
          this.sprite(c, S.bubbleSprite(p.color), p.x + Math.sin(p.rot) * 0.8, p.y, p.size * 1.3, Math.min(1, t * 1.5))
          break
        case 'shard':
          this.sprite(c, S.shards()[((p.rot * 2) | 0) & 7], p.x, p.y, p.size * 1.8, t * 1.8)
          break
        case 'spark':
        case 'smoke':
        case 'ember':
        case 'streak':
        case 'glint':
        case 'drop':
          break
        default: {
          const never: never = p.kind
          void never
        }
      }
    }
    batch.flush(c)

    for (const b of this.blasts) {
      if (b.wait > 0) continue
      if (gpu) gpu.look = b.style === 'dirt' || b.style === 'ring' || b.style === 'water' ? Look.Smoke : b.style === 'tiny' || b.style === 'muzzle' ? Look.Fire : Look.Emit
      this.drawBody(c, b)
    }
    if (gpu) gpu.look = Look.Body
    this.xf.reset(c)
    c.globalAlpha = 1
    this.op(c, false)

    if (this.beams.length) this.drawBeams(c)
    this.xf.reset(c)

    this.op(c, true)
    let lit = false
    for (const b of this.blasts) {
      if (b.style === 'dirt' || b.style === 'water' || b.style === 'ring' || b.style === 'burst') continue
      const age = b.max - b.life
      if (b.style === 'nuke' ? age < 150 : b.style === 'fire' ? age < b.max * 0.75 : true) {
        lit = true
        break
      }
    }
    const light = this.layers ? this.light : soft
    if (lit) {
      if (!gpu) {
        light.begin(c, 'lighter', this.dpr)
        // Light is smooth enough to gather at any useful size.
        light.min = 24
        this.gather = light
      }
      let n = 0
      for (const b of this.blasts) if (b.wait <= 0 && b.style !== 'burst') n++
      const dim = this.atm.night * Math.min(1, 2.2 / Math.sqrt(Math.max(1, n)))
      for (const b of this.blasts) if (b.wait <= 0) this.drawLight(c, b, dim * b.share)
    }
    prune(this.blasts)

    for (const p of this.ps) {
      if (p.wait > 0) continue
      const t = p.life / p.max
      switch (p.kind) {
        case 'spark':
        case 'streak': {
          const len = p.kind === 'streak' ? 4.5 : 2.6
          batch.line(p.color, t * 1.2, p.size > 1.3 ? 1.5 : 1, p.x, p.y, p.x - p.vx * len, p.y - p.vy * len)
          break
        }
        case 'ember':
          this.glow(c, p.x + Math.sin(p.rot * 0.7) * 0.8, p.y, p.size * 3, p.color, t * (0.65 + Math.sin(p.rot * 3) * 0.35))
          break
        case 'drop':
          this.glow(c, p.x, p.y, p.size * 2.5, p.color, t)
          break
        case 'glint': {
          const s = Math.sin(sat(t) * Math.PI)
          this.sprite(c, S.starSprite(p.color), p.x, p.y, p.size * (1 + s * 1.2), s)
          break
        }
        case 'smoke':
        case 'clod':
        case 'shard':
        case 'splash':
        case 'bubble':
        case 'rubble':
          break
        default: {
          const never: never = p.kind
          void never
        }
      }
    }
    batch.flush(c)
    if (gpu) {
      this.swarm!.drawFront()
      this.gpu = this.xf.gpu = this.batch.gpu = null
      gpu.additive = false
    } else if (lit) {
      this.gather = soft
      if (this.layers) {
        if (light.keep()) this.layers.showLight()
      } else soft.end(c, 'lighter')
    }
    prune(this.ps, this.free)
    c.restore()

    // Score callouts at a constant screen size.
    const u = 1 / zoom
    if (!this.popups.length) return
    const over = this.layers?.active ? this.layers : null
    const m = over ? c.getTransform() : null
    c.save()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    for (const p of this.popups) {
      p.life--
      const age = 80 - p.life
      p.y -= (0.25 + Math.max(0, 1 - age / 20) * 1.1) * u
      // Overshoot, settle, and shrink away.
      const pop = (age < 6 ? 0.5 + (age / 6) * 0.95 : age < 14 ? 1.45 - ((age - 6) / 8) * 0.45 : 1) * Math.min(1, 0.6 + p.life / 30)
      const pts = Math.abs(p.points)
      const size = (18 + Math.min(16, pts / 5)) * u * pop
      const jolt = pts >= 30 && age < 16 ? Math.sin(age * 2.5) * 3 * u * (1 - age / 16) : 0
      const s = `${p.points > 0 ? '+' : ''}${p.points}`
      let g = c
      if (over && m) {
        const hw = (size * 0.5 * s.length + 8 * u) * m.a
        const hh = (size + 8 * u) * m.a
        const px = m.e + p.x * m.a
        const py = m.f + p.y * m.a
        const patch = over.patch(px - hw, py - hh, px + hw, py + hh)
        if (!patch) continue
        g = patch.c
        g.setTransform(m.a, 0, 0, m.d, m.e - patch.x, m.f - patch.y)
        g.textAlign = 'center'
        g.textBaseline = 'middle'
      }
      g.globalAlpha = Math.min(1, p.life / 20)
      g.lineJoin = 'round'
      g.strokeStyle = 'rgba(10,14,24,0.92)'
      const fill = age < 5 ? '#ffffff' : p.points < 0 ? '#ff6b6b' : pts >= 60 ? '#ffb347' : pts >= 30 ? '#ffe066' : '#7dffa8'
      if (g !== c) {
        // One font size scaled by the transform spares the browser a new font every frame.
        const k = (size * 1.15) / 40
        g.translate(p.x + jolt, p.y)
        g.scale(k, k)
        g.font = '800 40px "Russo One", "Outfit", system-ui, sans-serif'
        g.lineWidth = (5 * u) / k
        g.strokeText(s, 0, (2 * u) / k)
        g.strokeText(s, 0, 0)
        g.fillStyle = fill
        g.fillText(s, 0, 0)
        continue
      }
      g.font = `800 ${size * 1.15}px "Russo One", "Outfit", system-ui, sans-serif`
      g.lineWidth = 5 * u
      g.strokeText(s, p.x + jolt, p.y + 2 * u)
      g.strokeText(s, p.x + jolt, p.y)
      g.fillStyle = fill
      g.fillText(s, p.x + jolt, p.y)
    }
    prune(this.popups)
    c.restore()
  }

  private drawFire(c: Ctx, b: Blast) {
    const age = b.max - b.life
    const t = sat(age / b.max)
    const book = S.fireBooks[b.seed & 1]
    const grow = 0.55 + 0.6 * easeOut(Math.min(1, t * 2.2)) + t * 0.2
    const r = b.r * 1.3 * grow
    const y = b.y - (b.grounded ? b.r * 0.25 : 0) - t * t * b.r * 0.5
    const f = t * (book.length - 1)
    const i = Math.min(book.length - 1, f | 0)
    const a = (t > 0.7 ? (1 - t) / 0.3 : 1) * (b.style === 'burst' ? Math.min(1, age / 5) * 0.95 : 1)
    const m = f - i
    if (this.gpu) this.morph(c, book.get(i), book.get(Math.min(book.length - 1, i + 1)), m, b.x, y, r, a)
    else if (!b.lite && i < book.length - 1 && m > 0.3 && m < 0.7 && r * this.xf.s > 60) {
      // Blend into the next frame on large fireballs.
      const w = (m - 0.3) / 0.4
      this.body(c, book.get(i), b.x, y, r, a * (1 - w * 0.7))
      this.body(c, book.get(i + 1), b.x, y, r, a * w)
    } else this.body(c, book.get(m > 0.5 && i < book.length - 1 ? i + 1 : i), b.x, y, r, a)
  }

  private drawMushroom(c: Ctx, b: Blast, wind: number) {
    const age = b.max - b.life
    const t = sat(age / b.max)
    const book = S.mushBook
    // The cloud forms quickly, then lingers.
    const q = 1 - (1 - t) ** 1.6
    const f = q * (book.length - 1)
    const i = Math.min(book.length - 1, f | 0)
    const m = f - i
    const base = b.y + b.r * 0.4
    // Keep the cap inside the sky.
    const full = Math.min(b.r * 1.3 + 12, Math.max(50, (base - 30) / 1.6))
    const r = full * (0.72 + 0.22 * easeOut(Math.min(1, t * 3)) + t * 0.08)
    const a = Math.min(1, (1 - t) * 3)
    const x = b.x + wind * t * 6
    const y = base - r * 0.66
    if (this.gpu) return this.morph(c, book.get(i), book.get(Math.min(book.length - 1, i + 1)), m, x, y, r, a)
    this.body(c, book.get(i), x, y, r, a)
    if (i < book.length - 1 && m > 0.05) this.body(c, book.get(i + 1), x, y, r, a * m)
  }

  /** Alpha-blended bodies of the elemental bursts. */
  private drawBody(c: Ctx, b: Blast) {
    const age = b.max - b.life
    const t = sat(age / b.max)
    const inv = 1 - t
    const R = b.r
    const xf = this.xf
    switch (b.style) {
      case 'fire':
      case 'burst':
      case 'nuke':
        return
      case 'muzzle':
      case 'flare': {
        const L = R * (2.1 + 0.5 * Math.sin(Math.min(1, t * 1.4 + 0.25) * Math.PI)) * (1 - t * 0.3)
        c.globalAlpha = sat(inv * 2)
        xf.draw(c, S.muzzleSprite(b.style === 'flare' ? b.color : null), b.x, b.y, b.angle, -L * 0.1, -L * 0.55, L, L * 1.1)
        return
      }
      case 'ring': {
        const d = easeOut(t) * 18
        const h = 5 + easeOut(t) * R * 1.1
        c.globalAlpha = inv * 0.6
        xf.draw(c, S.vaporRing(), b.x + Math.cos(b.angle) * d, b.y + Math.sin(b.angle) * d, b.angle, -h * 0.4, -h, h * 0.8, h * 2)
        return
      }
      case 'tiny': {
        xf.reset(c)
        const fr = S.flamePuffs()
        this.sprite(c, fr[Math.min(4, (t * 5) | 0)], b.x, b.y, R * (0.9 + t * 0.8) + 2, inv * 1.8)
        return
      }
      case 'ice': {
        const pop = easeOut(Math.min(1, t * 5))
        const r = (R * 1.35 + 3) * (0.35 + pop * 0.65 + t * 0.12)
        this.spun(c, S.iceBursts()[b.seed & 1], b.x, b.y, r, b.angle, Math.min(1, inv * 2.2))
        return
      }
      case 'electric': {
        const set = S.boltSprites(b.color)
        const k = (age / 3) | 0
        const flick = (b.seed + k * 7) % 5 === 0 ? 0.55 : 1
        const r = (R * 1.5 + 4) * (0.7 + 0.3 * easeOut(Math.min(1, t * 4)))
        this.spun(c, set[(b.seed + k) & 3], b.x, b.y, r, b.angle + k * 1.9, Math.min(1, inv * 1.8) * flick * (0.35 + b.share * 0.65))
        if (!b.lite && b.share > 0.5 && R > 20) this.spun(c, set[(b.seed + k + 1) & 3], b.x, b.y, r * 0.7, -b.angle - k * 2.3, 0.8 - t * 1.2)
        return
      }
      case 'plasma': {
        const P = S.plasmaSprites(b.color)
        const e = easeOut(t)
        const dir = b.seed & 1 ? 1 : -1
        this.spun(c, P.swirl, b.x, b.y, (R * 1.5 + 3) * (0.45 + e * 0.65), b.angle + dir * (e * 2.2 + t * 1.5), Math.min(1, inv * 1.7) * (0.4 + b.share * 0.6))
        if (!b.lite) this.spun(c, P.shell, b.x, b.y, (R * 1.3 + 3) * (0.4 + e * 0.9), -b.angle - dir * t, inv * inv * 1.1)
        return
      }
      case 'acid': {
        const pop = easeOut(Math.min(1, t * 4))
        const r = (R * 1.4 + 3) * (0.3 + pop * 0.7 + t * 0.15)
        if (b.grounded) {
          xf.reset(c)
          const s = r * 2.2
          const h = s * (1 - t * t * 0.45)
          c.globalAlpha = Math.min(1, inv * 1.8)
          this.img(c, S.acidFans()[b.seed & 1], b.x - s / 2, b.y + R * 0.15 - h * 0.78, s, h)
        } else this.spun(c, S.acidSplats()[b.seed & 1], b.x, b.y + t * t * R * 0.4, r, b.angle, Math.min(1, inv * 1.8))
        return
      }
      case 'water': {
        xf.reset(c)
        if (b.grounded) {
          const fr = S.splashFrames()
          const s = R * 3 + 10
          c.globalAlpha = Math.min(1, inv * 3)
          this.img(c, fr[Math.min(fr.length - 1, (t * fr.length) | 0)], b.x - s / 2, b.y + R * 0.2 - s * 0.8, s, s)
          const e = easeOut(t)
          const w = R * (0.6 + e * 1.3) + 4
          c.globalAlpha = inv * 0.7
          this.img(c, S.shockSprite('#bfe6ff'), b.x - w, b.y + R * 0.15 - w * 0.25, w * 2, w * 0.5)
        } else {
          this.spun(c, S.waterBurst(), b.x, b.y + t * t * R * 0.5, (R * 1.4 + 4) * (0.4 + easeOut(t) * 0.8), b.seed, Math.min(1, inv * 1.6))
        }
        return
      }
      case 'firework': {
        xf.reset(c)
        const fr = S.fireworkFrames(b.color)
        const r = (R * 2 + 8) * (0.9 + t * 0.2)
        this.sprite(c, fr[Math.min(fr.length - 1, (t * fr.length) | 0)], b.x, b.y, r, Math.min(1, inv * 3))
        return
      }
      case 'dirt': {
        xf.reset(c)
        if (!b.grounded) {
          // In mid-air the earth bursts outward in every direction.
          const e = easeOut(t)
          for (let i = 0; i < 3; i++) {
            const a = b.seed + (i / 3) * TAU
            const d = R * (0.2 + e * 0.6)
            this.sprite(c, this.atm.dust[(i % 3) * 3 + (t > 0.5 ? 1 : 0)], b.x + Math.cos(a) * d, b.y + Math.sin(a) * d + t * t * R * 0.4, R * (0.7 + e * 0.4) + 3, inv * 1.4)
          }
          return
        }
        const fr = S.ejectaFrames(this.biome.dirt)
        const f = Math.min(2, t * 4)
        const i = Math.min(1, f | 0)
        const s = (Math.min(R, 90) * 2.9 + 8) * (0.8 + easeOut(t) * 0.4)
        const a = Math.min(1, inv * 1.6)
        const top = b.y + R * 0.25 - s * 0.85 + t * t * R * 0.3
        c.globalAlpha = a
        this.img(c, fr[f - i > 0.5 ? i + 1 : i], b.x - s / 2, top, s, s)
        return
      }
      default: {
        const never: never = b.style
        void never
      }
    }
  }

  /** Light cast by a blast, gathered into the additive layer. */
  private drawLight(c: Ctx, b: Blast, dim: number) {
    const age = b.max - b.life
    const t = sat(age / b.max)
    const inv = 1 - t
    const R = b.r
    const e = easeOut(t)
    const shock = (color: string, reach: number, a: number, span = 0.6) => {
      if (b.lite || R <= 8 || t > span) return
      const q = t / span
      this.shockRing(c, color, b.x, b.y, R * (0.7 + easeOut(q) * reach), (1 - q) ** 1.2 * a)
    }
    switch (b.style) {
      case 'ring':
      case 'dirt':
      case 'burst':
        return
      case 'muzzle':
      case 'flare':
        this.halo(c, b.x + Math.cos(b.angle) * 8, b.y + Math.sin(b.angle) * 8, R * 3.2, b.color, inv * 0.55 * dim)
        return
      case 'tiny':
        this.halo(c, b.x, b.y, R * (1.6 + e) + 4, b.color, inv * 0.6 * dim)
        if (t < 0.4) this.lit(c, S.flareSprite(b.color), b.x, b.y, R * 1.6 + 4, (1 - t * 2.5) * 0.7 * b.share)
        return
      case 'fire': {
        const y = b.y - (b.grounded ? R * 0.25 : 0)
        const heat = Math.max(0, 1 - t / 0.75) ** 2
        if (!b.lite && R > 10) this.halo(c, b.x, y, R * (2.5 + e), b.color, heat * 0.32 * dim)
        this.halo(c, b.x, y, R * (1.5 + e * 0.6), '#ff7a2a', heat * 0.4 * dim)
        if (age < 8) this.lit(c, S.flareSprite('#ffb050'), b.x, y, R * (1.2 + age * 0.12), (1 - age / 8) * 0.6 * dim)
        shock('#ffd9a0', 1.5, 0.7 * Math.min(1, dim * 1.2), 0.5)
        return
      }
      case 'nuke': {
        const q = sat(age / Math.min(150, b.max * 0.75))
        const heat = (1 - q) ** 2
        const rise = easeOut(sat(age / 90))
        const S0 = Math.min(R, Math.max(35, (b.y + R * 0.4 + 20) / 2.4))
        this.halo(c, b.x, b.y - rise * S0 * 0.6, S0 * (2.6 + rise), '#ff8a3a', heat * 0.45 * dim)
        this.halo(c, b.x, b.y - rise * S0 * 1.1, S0 * 1.3, '#ff6a20', heat * 0.4 * dim)
        this.halo(c, b.x, b.y, S0 * 1.4, '#ff7a2a', heat * 0.45 * dim)
        if (age < 14) this.lit(c, S.flareSprite('#ffc070'), b.x, b.y - R * 0.3, S0 * (1.5 + age * 0.1), (1 - age / 14) * 0.7)
        if (age < 45) {
          const w = age / 45
          this.shockRing(c, '#ffe2b0', b.x, b.y, S0 * (0.8 + easeOut(w) * 2.6), (1 - w) ** 1.2 * 0.85)
        }
        return
      }
      case 'ice':
        this.halo(c, b.x, b.y, R * (1.6 + e), '#6cc4ff', inv * inv * 0.5 * dim)
        shock('#bfeaff', 1.1, 0.4 * dim)
        return
      case 'electric': {
        const flick = 0.7 + 0.3 * Math.sin(age * 1.7 + b.seed)
        if (!b.lite && R > 10) this.halo(c, b.x, b.y, R * 3, b.color, inv * 0.3 * flick * dim)
        this.halo(c, b.x, b.y, R * 1.6 + 4, b.color, inv * 0.6 * flick * dim)
        return
      }
      case 'plasma':
        if (!b.lite && R > 10) this.halo(c, b.x, b.y, R * (2.4 + e * 1.2), b.color, inv * inv * 0.35 * dim)
        this.halo(c, b.x, b.y, R * (1.3 + e * 0.6) + 3, b.color, inv * 0.55 * dim)
        if (age < 8) this.lit(c, S.flareSprite(b.color), b.x, b.y, R * (1.3 + age * 0.1) + 3, (1 - age / 8) * 0.7 * dim)
        shock(b.color, 1.3, 0.45 * dim)
        return
      case 'acid':
        this.halo(c, b.x, b.y, R * (1.5 + e * 0.6) + 3, b.color, inv * 0.4 * dim)
        return
      case 'water':
        return
      case 'firework':
        if (!b.lite && R > 10 && t < 0.7) this.halo(c, b.x, b.y, R * (2.4 + e), b.color, (1 - t / 0.7) ** 2 * 0.35 * dim)
        this.halo(c, b.x, b.y, R * (1.4 + e) + 4, b.color, inv * inv * 0.5 * dim)
        if (age < 8) this.lit(c, S.flareSprite(b.color), b.x, b.y, R * 1.5 + 6, (1 - age / 8) * 0.8 * dim)
        return
      default: {
        const never: never = b.style
        void never
      }
    }
  }

  /** Light and distortion from lasting fields. */
  private castFields(g: GpuFx) {
    for (const f of this.fields) {
      const age = f.max - f.life
      const t = age / f.max
      const fade = Math.min(1, (age + 1) / 8, f.life / 14)
      if (f.kind === 'nova') {
        g.lamp(f.x, f.y, 100 + f.r * 2.5, f.color, (1 - t) * 1.2)
        g.shock(f.x, f.y, f.r * (0.25 + easeOut(t) * 0.95), 8 + f.r * 0.12, (1 - t) * 8)
      } else if (f.kind === 'vortex') {
        g.lamp(f.x, f.y, 100 + f.r * 2.2, f.color, fade * 0.9)
        g.swirl(f.x, f.y, f.r * 1.3, fade * 22)
        const col = lampOf(f.color)
        for (let i = 0; i < 2; i++) this.swarm!.pull(f.x, f.y, f.r, col)
      } else if (f.kind === 'grind') {
        g.lamp(f.x, f.y - 6, 110, '#ffb347', fade * (0.5 + Math.random() * 0.4))
      } else if (f.kind === 'tornado') {
        g.haze(f.x, f.y - f.r * 1.2, f.r, fade * 5, 1.6)
      } else if (f.kind === 'wave') {
        g.haze(f.x, f.y - f.r * 0.3, f.r, fade * 4, 0.6)
      }
    }
  }

  private drawFields(c: CanvasRenderingContext2D) {
    const xf = this.xf
    for (const f of this.fields) {
      f.life--
      const age = f.max - f.life
      const t = age / f.max
      const fade = Math.min(1, age / 8, f.life / 14)
      const R = f.r
      xf.reset(c)
      switch (f.kind) {
        case 'nova': {
          const ease = easeOut(t)
          this.op(c, true)
          this.shockRing(c, f.color, f.x, f.y, R * (0.25 + ease * 0.95), (1 - t) * 0.9, 1)
          this.op(c, false)
          this.sprite(c, S.plasmaSprites(f.color).shell, f.x, f.y, R * (0.2 + ease * 0.9), (1 - t) * 0.6)
          break
        }
        case 'vortex': {
          const P = S.plasmaSprites(f.color)
          this.spun(c, P.swirl, f.x, f.y, R * 1.05, -this.time * 0.08, fade * 0.5)
          this.op(c, true)
          this.spun(c, P.swirl, f.x, f.y, R * 0.6, -this.time * 0.14 + 1, fade * 0.3 * this.atm.night)
          xf.reset(c)
          this.halo(c, f.x, f.y, R * 0.7, f.color, fade * 0.3)
          this.op(c, false)
          if (age % 3 === 0) {
            const a = rnd(0, TAU)
            const px = f.x + Math.cos(a) * R * 0.8
            const py = f.y + Math.sin(a) * R * 0.8
            this.add('spark', px, py, (f.x - px) / 25, (f.y - py) / 25, 24, 1.2, f.color, 0, 1)
          }
          break
        }
        case 'tornado': {
          const H0 = R * 2.6
          const vap = S.vapor(tintOf(f.color, '#9aa0aa', 0.4))
          const ring = S.vaporRing()
          for (let i = 0; i < 9; i++) {
            const q = i / 8
            const w = R * (0.25 + q * 1.1)
            const y = f.y - q * H0
            const x = f.x + Math.sin(this.time * 0.15 + q * 3) * R * 0.3 * q
            c.globalAlpha = sat(fade * (0.5 - q * 0.15))
            const sw = Math.sin(this.time * 0.4 + i * 2) * w * 0.3
            this.img(c, vap[i & 3], x - w * 1.1 + sw, y - H0 * 0.12, w * 2.2, H0 * 0.24)
            c.globalAlpha = sat(fade * (0.6 - q * 0.25))
            this.img(c, ring, x - w * 1.3, y - w * 0.3, w * 2.6, w * 0.6)
          }
          if (age % 4 === 0) this.dust(f.x + rnd(-R, R) * 0.5, f.y, rnd(-1, 1), -1, 30, R * 0.25, 0.1, 0.5)
          break
        }
        case 'wave': {
          const g = c.createLinearGradient(0, f.y - R * 0.8, 0, f.y + 8)
          g.addColorStop(0, rgba(tintOf(f.color, '#ffffff', 0.6), 0.85))
          g.addColorStop(0.35, rgba(f.color, 0.65))
          g.addColorStop(1, rgba(tintOf(f.color, '#102040', 0.4), 0.5))
          c.globalAlpha = sat(fade)
          c.fillStyle = g
          c.beginPath()
          c.moveTo(f.x - R, f.y + 8)
          c.quadraticCurveTo(f.x - R * 0.3, f.y - R * 0.9, f.x + R * 0.4, f.y - R * 0.5)
          c.quadraticCurveTo(f.x + R * 0.2, f.y - R * 0.1, f.x + R, f.y + 8)
          c.closePath()
          c.fill()
          c.strokeStyle = 'rgba(255,255,255,0.7)'
          c.lineWidth = 2
          c.beginPath()
          c.moveTo(f.x - R * 0.7, f.y - R * 0.25)
          c.quadraticCurveTo(f.x - R * 0.2, f.y - R * 0.85, f.x + R * 0.4, f.y - R * 0.5)
          c.stroke()
          const vap = S.vapor(tintOf(f.color, '#ffffff', 0.6))
          for (let i = 0; i < 4; i++) this.sprite(c, vap[i], f.x - R * 0.3 + i * R * 0.25, f.y - R * (0.62 - i * 0.05) + Math.sin(this.time * 0.3 + i) * 2, R * 0.22, fade * 0.7)
          if (age % 2 === 0) this.add('splash', f.x + rnd(-R, R) * 0.6, f.y - R * 0.5, rnd(-2, 2), rnd(-3, -1), 30, 1.4, tintOf(f.color, '#ffffff', 0.5), 0.14)
          break
        }
        case 'grind':
          if (age % 2 === 0) {
            this.clod(f.x, f.y, 2.5)
            this.add('spark', f.x, f.y, rnd(-3, 3), rnd(-3, 0), 12, 1.1, '#ffd27a', 0.1)
          }
          break
        case 'quake':
          this.shake = Math.max(this.shake, 4 * fade)
          break
        case 'cloud':
          this.sprite(c, this.atm.smoke[0], f.x - R * 0.3, f.y + R * 0.1, R * 0.9, fade * 0.35)
          this.sprite(c, this.atm.smoke[3], f.x + R * 0.35, f.y - R * 0.1, R * 0.85, fade * 0.35)
          break
        default: {
          const never: never = f.kind
          void never
        }
      }
    }
    xf.reset(c)
    c.globalAlpha = 1
    prune(this.fields)
  }

  /** Lays out a fresh jagged path and its branches for a lightning beam. */
  private restrike(b: Beam) {
    const len = Math.hypot(b.x1 - b.x0, b.y1 - b.y0)
    const depth = len > 300 ? 6 : len > 100 ? 5 : 4
    b.path = S.boltPath(b.x0, b.y0, b.x1, b.y1, Math.min(26, 4 + len * 0.07), depth)
    b.forks = []
    const n = b.path.length >> 1
    const dir = Math.atan2(b.y1 - b.y0, b.x1 - b.x0)
    const forks = Math.min(6, 1 + Math.floor(len / 70))
    for (let i = 0; i < forks; i++) {
      const j = (2 + Math.floor(Math.random() * (n - 5))) * 2
      const a = dir + (Math.random() < 0.5 ? -1 : 1) * rnd(0.35, 1)
      const l = Math.min(60, 12 + len * rnd(0.08, 0.2))
      b.forks.push(S.boltPath(b.path[j], b.path[j + 1], b.path[j] + Math.cos(a) * l, b.path[j + 1] + Math.sin(a) * l, l * 0.2, 3))
    }
  }

  private bolt(g: GpuFx, p: number[], w: number, fl: number, col: RGB, core: RGB, many: boolean) {
    const day = this.atm.night < 1
    for (let i = 2; i < p.length; i += 2) {
      const x0 = p[i - 2], y0 = p[i - 1], x1 = p[i], y1 = p[i + 1]
      if (day) g.line(x0, y0, x1, y1, 4.5 * w, col, fl * 0.6)
      // The wide, faint glow spans two segments at a time.
      if (!many && (i & 2)) {
        const j = Math.min(p.length - 2, i + 2)
        g.line(x0, y0, p[j], p[j + 1], 8 * w, col, fl * 0.25, 1.2)
      }
      g.line(x0, y0, x1, y1, 3.4 * w, col, fl * 0.8, many ? 2 : 1.6)
      g.line(x0, y0, x1, y1, 1.6 * w, core, fl, 2.6)
    }
  }

  private drawBeams(c: CanvasRenderingContext2D) {
    const xf = this.xf
    const many = this.beams.length > 12
    for (const b of this.beams) {
      b.life--
      const t = sat(b.life / b.max)
      const age = b.max - b.life
      const dx = b.x1 - b.x0
      const dy = b.y1 - b.y0
      const len = Math.hypot(dx, dy) || 1
      const ang = Math.atan2(dy, dx)
      xf.reset(c)
      switch (b.style) {
        case 'zap': {
          if (age % 5 === 0) this.restrike(b)
          const w = Math.min(2, 0.8 + (b.width ?? 3) * 0.12)
          const fl = t * (age % 5 === 4 ? 0.6 : 1)
          if (this.gpu) {
            const g = this.gpu
            const col = rgbOf(b.color)
            const core = rgbOf(tintOf(b.color, '#ffffff', 0.7))
            this.bolt(g, b.path, w, fl, col, core, many)
            for (const f of b.forks) this.bolt(g, f, w * 0.55, fl, col, core, many)
            this.op(c, true)
            this.halo(c, b.x1, b.y1, 34, b.color, t * 0.8)
            this.halo(c, b.x0, b.y0, 18, b.color, t * 0.7)
            this.sprite(c, S.flareSprite(b.color), b.x1, b.y1, 16 + t * 8, t)
            break
          }
          const main = new Path2D()
          polyline(main, b.path)
          const forks = new Path2D()
          for (const f of b.forks) polyline(forks, f)
          c.strokeStyle = b.color
          if (this.atm.night < 1) {
            // Keeps the bolt legible against a bright sky.
            this.op(c, false)
            c.globalAlpha = fl * 0.6
            c.lineWidth = 4.5 * w
            c.stroke(main)
            c.lineWidth = 2 * w
            c.stroke(forks)
          }
          this.op(c, true)
          if (!many) {
            c.globalAlpha = fl * 0.12
            c.lineWidth = 16 * w
            c.stroke(main)
          }
          c.globalAlpha = fl * 0.25
          c.lineWidth = 8 * w
          c.stroke(main)
          c.lineWidth = 4 * w
          c.stroke(forks)
          c.globalAlpha = fl * 0.8
          c.lineWidth = 3.4 * w
          c.stroke(main)
          c.strokeStyle = tintOf(b.color, '#ffffff', 0.7)
          c.lineWidth = 1.1 * w
          c.stroke(forks)
          c.strokeStyle = '#ffffff'
          c.globalAlpha = fl
          c.lineWidth = 1.4 * w
          c.stroke(main)
          this.halo(c, b.x1, b.y1, 34, b.color, t * 0.8)
          this.halo(c, b.x0, b.y0, 18, b.color, t * 0.7)
          this.sprite(c, S.flareSprite(b.color), b.x1, b.y1, 16 + t * 8, t)
          break
        }
        case 'laser': {
          const w = Math.min(16, b.width ?? 3)
          const pulse = 1 + Math.sin(age * 1.3) * 0.08
          const h = (w * 2.6 + 7) * (0.45 + t * 0.55) * pulse
          const img = S.beamSprite(b.color)
          // A body pass keeps the color on bright skies; the additive pass makes it glow.
          this.op(c, false)
          c.globalAlpha = Math.min(1, t * 1.3) * 0.75
          xf.draw(c, img, b.x0, b.y0, ang, 0, -h * 0.8, len, h * 1.6)
          this.op(c, true)
          c.globalAlpha = t * (many ? 0.5 : 0.8)
          if (this.gpu) this.gpu.gain = 1.5
          xf.draw(c, img, b.x0, b.y0, ang, 0, -h * 1.5, len, h * 3)
          if (!many && len > 40) {
            // Energy pulses racing down the beam.
            const st = S.pulseSprite(b.color)
            const L = Math.min(110, len * 0.5)
            const n = Math.min(3, 1 + Math.floor(len / 200))
            c.globalAlpha = t * 0.6
            for (let i = 0; i < n; i++) {
              const p = ((age * 0.08 + i / n) % 1) * (len - L)
              xf.draw(c, st, b.x0, b.y0, ang, p, -h * 0.9, L, h * 1.8)
            }
          }
          if (this.gpu) this.gpu.gain = 1
          xf.reset(c)
          this.halo(c, b.x0, b.y0, w * 4 + 12, b.color, t * 0.8)
          this.halo(c, b.x1, b.y1, w * 5 + 16, b.color, t * 0.9)
          this.sprite(c, S.starSprite(b.color), b.x0, b.y0, w * 2 + 8, t)
          if (!many) this.sprite(c, S.flareSprite(b.color), b.x1, b.y1, w * 3 + 10 + (1 - t) * 6, t)
          else this.sprite(c, S.starSprite(b.color), b.x1, b.y1, w * 2 + 8, t)
          break
        }
        case 'sniper': {
          if (age === 1 || b.path.length < 4) {
            const p = b.path.length > 2 ? [b.x0, b.y0, ...b.path, b.x1, b.y1] : [b.x0, b.y0, b.x0 + dx / 2, b.y0 + dy / 2, b.x1, b.y1]
            b.path = p
          }
          const p = b.path
          const spread = 1 + (1 - t) * 2.5
          // Lingering vapor.
          this.op(c, false)
          c.globalAlpha = 1
          c.beginPath()
          ribbon(c, p, 1.5 * spread, 3 * spread, 24)
          c.fillStyle = fade(c, p, '#dfefff', 0.3 * t)
          c.fill()
          this.op(c, true)
          c.beginPath()
          ribbon(c, p, 0.5, 5 * (0.5 + t * 0.5), 24)
          c.fillStyle = fade(c, p, '#8fd0ff', 0.45 * t)
          c.fill()
          c.beginPath()
          ribbon(c, p, 0.15, 1.3 * (0.4 + t * 0.6), 24)
          c.fillStyle = fade(c, p, '#ffffff', Math.min(1, t * 1.5))
          c.fill()
          // Shock rings strung along the path.
          const n = p.length >> 1
          const rings = Math.min(7, Math.floor(len / 70))
          const ring = S.shockSprite('#bfe6ff')
          for (let i = 0; i < rings; i++) {
            const q = (i + 0.5) / rings
            let x: number
            let y: number
            let a = ang
            if (n > 4) {
              const j = Math.min(n - 2, Math.floor(q * (n - 1))) * 2
              x = p[j]
              y = p[j + 1]
              a = Math.atan2(p[j + 3] - y, p[j + 2] - x)
            } else {
              x = b.x0 + dx * q
              y = b.y0 + dy * q
            }
            const s = 6 + easeOut(sat((1 - t) * 1.6 - q * 0.2)) * 10
            c.globalAlpha = Math.min(1, t * 1.5)
            xf.draw(c, ring, x, y, a, -s * 0.4, -s, s * 0.8, s * 2)
          }
          xf.reset(c)
          this.sprite(c, S.flareSprite('#bfe6ff'), b.x1, b.y1, 14 + (1 - t) * 8, t)
          this.halo(c, b.x1, b.y1, 26, '#8fd0ff', t * 0.7)
          break
        }
        case 'dirt': {
          this.op(c, false)
          c.globalAlpha = Math.min(1, t * 1.3) * 0.8
          const reach = len * (0.3 + 0.7 * easeOut(Math.min(1, age / 14)))
          const w = 36 + (1 - t) * 14
          const img = S.spraySprite(b.color)
          xf.draw(c, img, b.x0, b.y0, ang, 0, -w, reach, w * 2)
          break
        }
        default: {
          const never: never = b.style
          void never
        }
      }
    }
    xf.reset(c)
    c.globalAlpha = 1
    this.op(c, false)
    prune(this.beams)
  }
}
