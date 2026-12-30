import type { BlastStyle, Entity, Look as EntityLook } from '../../shared/sim'
import { H, W, type Terrain } from '../../shared/terrain'
import { hex, type Biome, type RGB } from './biome'
import { Look, lampOf, type GpuFx } from './gpu-fx'

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const TAU = Math.PI * 2

const SPARK = 0
const EMBER = 1
const MOTE = 2
const FLAME = 3
const SMOKE = 4
const CHIP = 5
const DROP = 6

interface Bit {
  kind: number
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  wait: number
  size: number
  grow: number
  g: number
  drag: number
  rot: number
  spin: number
  seed: number
  a: number
  c: RGB
  /** Leaves a smoke trail. */
  trail: boolean
}

interface Glow {
  x: number
  y: number
  reach: number
  power: number
  c: RGB
  life: number
  max: number
  flicker: number
}

interface Wave {
  x: number
  y: number
  r0: number
  r1: number
  s: number
  life: number
  max: number
}

interface Heat {
  x: number
  y: number
  r: number
  s: number
  life: number
  max: number
}

const WHITE: RGB = [1, 1, 1]
const FIRE: RGB = [1, 0.52, 0.18]
const HOT: RGB = [1, 0.72, 0.32]
const COOL: RGB = [1, 0.3, 0.08]
const RAMP: RGB[] = Array.from({ length: 8 }, (_, i) => {
  const t = i / 7
  return [1, 0.28 + t * 0.6, 0.06 + t * t * 0.5] as RGB
})

const unit = (c: RGB, k = 1): RGB => [(c[0] / 255) * k, (c[1] / 255) * k, (c[2] / 255) * k]
const blend = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

const ICE: RGB = [0.8, 0.92, 1]
const WATER: RGB = [0.55, 0.8, 1]

const tints = new Map<RGB, RGB>()
/** Fire warmed toward a blast's color; shared so lights of one hue can merge. */
function tintOf(c: RGB) {
  let t = tints.get(c)
  if (!t) {
    if (tints.size > 300) tints.clear()
    tints.set(c, (t = blend(WHITE, c, 0.25)))
  }
  return t
}
const embers = new Map<RGB, RGB>()
function emberOf(c: RGB) {
  let t = embers.get(c)
  if (!t) {
    if (embers.size > 300) embers.clear()
    embers.set(c, (t = blend(FIRE, c, 0.4)))
  }
  return t
}

function prune(list: { life: number }[]) {
  let n = 0
  for (let i = 0; i < list.length; i++) if (list[i].life > 0) list[n++] = list[i]
  list.length = n
}

/** Light each kind of projectile carries. */
const CARRY: Record<EntityLook, number> = { shell: 0.7, bullet: 0.45, missile: 0.9, tracer: 0.6, worm: 0.3, fire: 0.6, ice: 0.35, spark: 0.6, roller: 0.35, dirt: 0, spider: 0.3, zap: 0.9, bomb: 0.7 }

/** The extra particles, lingering light, shockwaves and heat that only the GPU path draws. */
export class Swarm {
  private bits: Bit[] = []
  private free: Bit[] = []
  private glows: Glow[] = []
  private waves: Wave[] = []
  private heats: Heat[] = []
  private smoke: RGB = [0.5, 0.5, 0.5]
  private soot: RGB = [0.25, 0.24, 0.25]
  private dust: RGB = [0.6, 0.5, 0.4]
  private rock: RGB = [0.4, 0.35, 0.3]
  private terrain: Terrain | null = null
  private time = 0
  private carried = 0
  /** Area the live smoke and fire will cover at their fullest. */
  private load = 0
  /** Share of the usual particles the blast being spawned may add. */
  private share = 1
  private recent: { x: number; y: number; r: number; t: number }[] = []

  constructor(private gpu: GpuFx) {}

  reset(b: Biome) {
    this.clear()
    const night = b.moon || b.stars
    const haze = unit(hex(b.haze))
    const sun = unit(hex(b.sun))
    this.smoke = night ? blend(blend([0.5, 0.48, 0.5], haze, 0.35), sun, 0.1) : blend(blend([0.66, 0.63, 0.61], sun, 0.25), haze, 0.15)
    this.soot = blend(this.smoke, [0.2, 0.18, 0.18], 0.6)
    const d = unit(b.dirt)
    this.dust = blend(blend(d, [1, 0.94, 0.86], night ? 0.25 : 0.35), haze, 0.12)
    this.rock = blend(unit(b.rock), d, 0.5)
  }

  clear() {
    for (const p of this.bits) this.free.push(p)
    this.bits.length = 0
    this.glows.length = this.waves.length = this.heats.length = 0
    this.recent.length = 0
    this.load = 0
    this.share = 1
  }

  bind(t: Terrain) {
    this.terrain = t
  }

  get busy() {
    return this.bits.length + this.glows.length + this.waves.length + this.heats.length > 0
  }

  private get cap() {
    return 3200 * this.gpu.density
  }

  private count(n: number) {
    const load = this.bits.length / this.cap
    const k = this.gpu.density * (load > 0.7 ? 0.2 : load > 0.4 ? 0.5 : 1)
    const v = n * k * this.share
    return Math.floor(v) + (Math.random() < v % 1 ? 1 : 0)
  }

  /** Like `count`, for billows of about `size`, thinned as they fill the screen. */
  private billows(n: number, size: number) {
    const room = this.gpu.fillBudget
    const used = this.load / room
    // One blast alone may take a good part of the budget, never all of it.
    const want = n * this.gpu.density * size * size * 9
    const own = want > room ? Math.max(0.5, room / want) : 1
    const left = used < 0.6 ? 1 : Math.max(0.25, 1 - (used - 0.6))
    return this.count(n * own * left)
  }

  /** Area a billow covers around the middle of its life. */
  private weight(p: Bit) {
    const s = (p.size + p.grow * p.max * 0.5) * (p.kind === SMOKE ? 1.3 : 1)
    return 4 * s * s
  }

  private add(kind: number, x: number, y: number, vx: number, vy: number, life: number, size: number, c: RGB, g = 0.1, drag = 0.96): Bit {
    const p = this.free.pop() ?? ({} as Bit)
    p.kind = kind
    p.x = x
    p.y = y
    p.vx = vx
    p.vy = vy
    p.life = p.max = life
    p.wait = 0
    p.size = size
    p.grow = 0
    p.g = g
    p.drag = drag
    p.rot = rnd(0, TAU)
    p.spin = rnd(-0.02, 0.02)
    p.seed = Math.random()
    p.a = 1
    p.c = c
    p.trail = false
    if (this.bits.length < this.cap) this.bits.push(p)
    return p
  }

  private spray(kind: number, x: number, y: number, n: number, s0: number, s1: number, l0: number, l1: number, size: number, c: RGB, g: number, drag: number, up = 0) {
    for (let i = this.count(n); i > 0; i--) {
      const a = up ? -Math.PI / 2 + rnd(-1.7, 1.7) : rnd(0, TAU)
      const s = rnd(s0, s1) * (0.4 + 0.6 * Math.sqrt(Math.random()))
      this.add(kind, x, y, Math.cos(a) * s, Math.sin(a) * s - up, rnd(l0, l1), size * rnd(0.6, 1.3), c, g, drag)
    }
  }

  private puff(x: number, y: number, vx: number, vy: number, life: number, size: number, c: RGB, a: number, wait = 0) {
    const p = this.add(SMOKE, x, y, vx, vy, life, size, c, -0.006, 0.95)
    // Very large puffs swell less, which keeps their cost in bounds.
    p.grow = (size > 30 ? 30 * 0.012 + (size - 30) * 0.005 : size * 0.012) + 0.05
    p.a = a
    p.wait = wait
    this.load += this.weight(p)
    return p
  }

  private flame(x: number, y: number, vx: number, vy: number, life: number, size: number, c: RGB = WHITE, wait = 0) {
    const p = this.add(FLAME, x, y, vx, vy, life, size, c, -0.03, 0.9)
    p.grow = size > 30 ? 30 * 0.015 + (size - 30) * 0.007 : size * 0.015
    p.wait = wait
    p.a = 0.6
    this.load += this.weight(p)
    return p
  }

  glow(x: number, y: number, reach: number, c: RGB, power: number, life: number, flicker = 0) {
    // A light landing on a fresh one of the same hue feeds it.
    for (let i = this.glows.length - 1; i >= 0; i--) {
      const o = this.glows[i]
      if (o.c === c && o.max - o.life < 12 && Math.abs(o.x - x) + Math.abs(o.y - y) < Math.min(o.reach, reach) * 0.3) {
        o.power = Math.min(2.4, Math.max(o.power, power) + Math.min(o.power, power) * 0.3)
        o.reach = Math.min(620, Math.max(o.reach, reach))
        o.life = o.max = Math.max(o.life, life)
        return
      }
    }
    if (this.glows.length > 40) this.glows.shift()
    this.glows.push({ x, y, reach: Math.min(reach, 620), power, c, life, max: life, flicker })
  }

  wave(x: number, y: number, r: number, s: number, life = 26) {
    if (this.waves.length > 8) this.waves.shift()
    this.waves.push({ x, y, r0: r * 0.12, r1: r, s, life, max: life })
  }

  heat(x: number, y: number, r: number, s: number, life: number) {
    if (this.heats.length > 8) this.heats.shift()
    this.heats.push({ x, y, r, s, life, max: life })
  }

  muzzle(x: number, y: number, dx: number, dy: number, color: string, energy: boolean) {
    const c = energy ? lampOf(color) : FIRE
    this.glow(x + dx * 8, y + dy * 8, 170, c, 1.3, 16)
    this.wave(x, y, 46, 3, 14)
    for (let i = this.count(22); i > 0; i--) {
      const s = rnd(2, 8)
      this.add(SPARK, x, y, dx * s + rnd(-1.3, 1.3), dy * s + rnd(-1.3, 1.3), rnd(8, 22), rnd(0.7, 1.2), energy ? c : HOT, 0.06, 0.9)
    }
    if (!energy) {
      this.heat(x + dx * 10, y + dy * 10, 26, 3, 40)
      for (let i = this.count(5); i > 0; i--) {
        const s = rnd(0.6, 2.4)
        this.puff(x + dx * 6, y + dy * 6, dx * s + rnd(-0.4, 0.4), dy * s + rnd(-0.4, 0.4), rnd(50, 90), rnd(6, 10), this.smoke, 0.35, 2)
      }
    }
  }

  hit(x: number, y: number, points: number) {
    const n = Math.min(50, 10 + Math.abs(points))
    this.spray(SPARK, x, y, n, 2, 7, 14, 34, 1.1, points > 0 ? HOT : COOL, 0.14, 0.95, 1)
  }

  explode(x: number, y: number, r: number, color: string, style: BlastStyle, grounded: boolean, stacked = false) {
    const R = Math.max(6, r)
    // Blasts piling onto one spot share a budget.
    let near = 0
    const rec = this.recent
    for (let i = rec.length - 1; i >= 0; i--) {
      const o = rec[i]
      const age = this.time - o.t
      if (age > 60) {
        rec.splice(0, i + 1)
        break
      }
      const d = (o.r + R) * 1.2 + 10
      if (Math.abs(o.x - x) < d && Math.abs(o.y - y) < d) near += 1 - age / 60
    }
    if (rec.length > 40) rec.shift()
    rec.push({ x, y, r: R, t: this.time })
    this.share = stacked ? 0.45 : style === 'nuke' ? 1 : Math.max(0.4, 1 / (1 + near * 0.25))
    this.burstAt(x, y, R, color, style, grounded, stacked)
    this.share = 1
  }

  private burstAt(x: number, y: number, R: number, color: string, style: BlastStyle, grounded: boolean, stacked: boolean) {
    const k = Math.min(2.2, Math.sqrt(R / 30))
    const c = lampOf(color)
    const up = grounded ? 1 : 0
    const reach = 130 + R * 4.8
    const lift = grounded ? y - R * 0.35 : y
    const amount = Math.min(2.5, 0.35 + R / 32)
    switch (style) {
      case 'fire':
      case 'nuke': {
        const nuke = style === 'nuke'
        const tint = tintOf(c)
        this.glow(x, lift, reach * (nuke ? 1.5 : 1), FIRE, nuke ? 2.4 : 1.2 + Math.min(0.8, R / 60), nuke ? 170 : 40 + R * 0.6, 0.12)
        if (R >= 12 && this.share > 0.45) this.wave(x, y, R * (nuke ? 5 : 3.4) + 30, Math.min(14, 3 + R * 0.16), nuke ? 50 : 22 + Math.min(16, R / 4))
        if (!stacked && this.share > 0.45) this.heat(x, y - R * 0.6, R * 1.5 + 14, Math.min(6, 2.5 + R / 15), nuke ? 220 : 90 + R)
        const m = nuke ? 2.2 : amount
        this.spray(SPARK, x, y - 2, 70 * m, 4 * k, 10 * k, 18, 55, 1.1, HOT, 0.13, 0.955, up)
        this.spray(EMBER, x, y - R * 0.3, 26 * m, 0.5, 3.5 * k, 60, 150, 2.6, HOT, -0.004, 0.96, up * 0.8)
        // Billows roll out around the painted fireball.
        const B = R > 110 ? 110 + (R - 110) * 0.5 : R
        const flames = Math.min(16, 4 + R / 4) * (nuke ? 1.5 : 1)
        const nf = this.billows(flames, B * 0.47 + 4)
        // Fewer billows each burn a little stronger.
        const boost = Math.min(1.3, 1 + 0.5 * Math.max(0, 1 - nf / Math.max(1, flames * this.gpu.density)))
        for (let i = nf; i > 0; i--) {
          const a = grounded ? -Math.PI / 2 + rnd(-1.6, 1.6) : rnd(0, TAU)
          const s = rnd(0.6, 2.6) * k
          const d = R * rnd(0.2, 0.7)
          this.flame(x + Math.cos(a) * d, lift + Math.sin(a) * d, Math.cos(a) * s, Math.sin(a) * s, rnd(26, 50) * (nuke ? 2 : 1), B * rnd(0.35, 0.6) + 4, tint, rnd(0, 8)).a = 0.6 * boost
        }
        const puffs = Math.min(14, 3 + R / 5) * (nuke ? 1.6 : 1)
        const np = this.billows(puffs, (B * 0.52 + 6) * 1.5)
        const thick = Math.min(1.3, 1 + 0.5 * Math.max(0, 1 - np / Math.max(1, puffs * this.gpu.density)))
        for (let i = np; i > 0; i--) {
          const q = rnd(-1, 1)
          this.puff(x + q * R * 0.7, y - rnd(0.1, 0.9) * R, q * rnd(0.4, 1.4) * k, -rnd(0.5, 1.8) * k, rnd(90, 170), B * rnd(0.4, 0.65) + 6, i % 2 ? this.soot : this.smoke, 0.5 * thick, rnd(10, 40))
        }
        if (grounded && R >= 14) {
          for (let i = this.count(Math.min(8, R / 7)); i > 0; i--) {
            const p = this.add(EMBER, x, y - 4, rnd(-4, 4) * Math.min(1.4, k), rnd(-7, -3.5), rnd(45, 80), 4, HOT, 0.14, 0.99)
            p.trail = true
          }
          this.spray(CHIP, x, y - 3, 24 * m, 2 * k, 6 * k, 40, 80, 1.3, this.rock, 0.16, 0.99, 1.5)
          for (let i = this.billows(6 * m, B * 0.3 + 5); i > 0; i--) {
            const side = i % 2 ? 1 : -1
            this.puff(x + side * R * 0.6, y - 4, side * rnd(1.5, 3.5) * k, -rnd(0, 0.4), rnd(50, 90), B * 0.3 + 5, this.dust, 0.4).g = 0
          }
        }
        return
      }
      case 'tiny':
        this.glow(x, y - 3, 70 + R * 4, emberOf(c), 0.8, 16)
        this.spray(SPARK, x, y, 14, 1.5, 4.5, 10, 26, 0.9, HOT, 0.12, 0.94, up)
        if (Math.random() < 0.5 * this.gpu.density) this.flame(x, y, 0, -0.4, 18, R + 4)
        return
      case 'plasma':
      case 'electric': {
        const zap = style === 'electric'
        this.glow(x, lift, reach * 1.1, c, 1.4 + Math.min(0.6, R / 60), zap ? 30 : 44, zap ? 0.5 : 0.08)
        if (R >= 10) this.wave(x, y, R * 3.2 + 24, Math.min(12, 3 + R * 0.15), 24)
        this.spray(SPARK, x, y, 45 * amount, 3.5 * k, 9 * k, 12, zap ? 26 : 40, 1.1, c, zap ? 0.04 : 0.02, zap ? 0.9 : 0.93)
        this.spray(MOTE, x, y, 30 * amount, 0.5, 3.5 * k, 30, 80, 3, c, -0.008, 0.95)
        const np = zap ? 0 : this.billows(4 * amount, R * 0.5 + 6)
        const haze = np ? blend(this.soot, c, 0.3) : c
        for (let i = np; i > 0; i--) this.puff(x + rnd(-R, R) * 0.5, y + rnd(-R, R) * 0.5, rnd(-0.6, 0.6), rnd(-0.8, 0), rnd(50, 90), R * 0.5 + 6, haze, 0.3, 8)
        return
      }
      case 'firework': {
        this.glow(x, y, reach, c, 1.3, 40, 0.2)
        const n = this.count(Math.min(90, 30 + R * 1.5))
        const sp = 2.4 + R * 0.11
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + rnd(-0.05, 0.05)
          const s = sp * (i % 3 ? rnd(0.85, 1.1) : rnd(0.45, 0.6))
          this.add(SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(30, 60), 1.3, i % 3 ? c : HOT, 0.045, 0.94)
        }
        for (let i = this.count(16 * amount); i > 0; i--) this.add(MOTE, x + rnd(-R, R) * 1.8, y + rnd(-R, R) * 1.8, 0, 0.3, rnd(10, 24), 3.5, WHITE, 0.02, 1).wait = rnd(15, 45)
        return
      }
      case 'ice': {
        const ice = lampOf('#7cc8ff')
        this.glow(x, lift, reach * 0.8, ice, 1, 34)
        if (R >= 12) this.wave(x, y, R * 2.6 + 20, 4, 20)
        this.spray(SPARK, x, y, 40 * amount, 1.5 * k, 6 * k, 16, 40, 1, ice, 0.1, 0.95)
        this.spray(MOTE, x, y, 24 * amount, 0.4, 2.5 * k, 40, 90, 2.4, ice, 0.01, 0.95)
        for (let i = this.billows(5 * amount, R * 0.5 + 6); i > 0; i--) this.puff(x + rnd(-R, R) * 0.6, y + rnd(-R, R) * 0.4, rnd(-1, 1), rnd(-0.3, 0.3), rnd(50, 80), R * 0.5 + 6, ICE, 0.3, 4).g = 0.004
        return
      }
      case 'acid':
        this.glow(x, lift, reach * 0.7, c, 0.8, 50)
        this.spray(DROP, x, y, 30 * amount, 1.5 * k, 5 * k, 20, 45, 1, c, 0.14, 0.98, up)
        this.spray(MOTE, x, y, 16 * amount, 0.3, 1.5, 40, 80, 2.5, c, -0.015, 0.96)
        return
      case 'water':
        this.spray(DROP, x, y, 50 * amount, 1.5 * k, 6 * k, 20, 50, 0.9, WATER, 0.15, 0.98, up * 1.5)
        if (R >= 14) this.wave(x, y, R * 2.4 + 16, 3.5, 20)
        return
      case 'dirt':
        this.spray(CHIP, x, y - 2, 50 * amount, 2 * k, 6.5 * k, 40, 80, 1.4, this.rock, 0.16, 0.99, up * 1.5)
        for (let i = this.billows(Math.min(14, 4 + R / 6), Math.min(40, R * 0.4 + 6) * 1.4); i > 0; i--) {
          const q = rnd(-1, 1)
          this.puff(x + q * R * 0.6, y - rnd(0, 0.6) * R, q * rnd(0.8, 2.4) * k, -rnd(0.3, 1.8) * k, rnd(70, 120), Math.min(40, R * 0.4 + 6), this.dust, 0.45, rnd(0, 8))
        }
        if (R >= 40) this.wave(x, y, R * 2.2, 5, 24)
        return
      default: {
        const never: never = style
        void never
      }
    }
  }

  beam(x0: number, y0: number, x1: number, y1: number, color: string, style: string) {
    if (style === 'dirt') return
    const c = lampOf(style === 'sniper' ? '#8fd0ff' : color)
    const len = Math.hypot(x1 - x0, y1 - y0)
    const n = Math.min(5, Math.max(1, Math.round(len / 140)))
    const busy = this.glows.length > 24
    for (let i = 0; i < n && !busy; i++) {
      const t = (i + 0.5) / n
      this.glow(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 150, c, 0.7, style === 'zap' ? 24 : 18, style === 'zap' ? 0.5 : 0.1)
    }
    this.glow(x1, y1, 200, c, 1.3, 24, style === 'zap' ? 0.5 : 0.1)
    this.spray(SPARK, x1, y1, 24, 2, 7, 10, 30, 1, c, 0.1, 0.93)
    if (style === 'laser' && !busy) this.heat(x1, y1 - 10, 40, 3.5, 40)
    if (style === 'sniper') this.wave(x1, y1, 70, 5, 18)
  }

  /** Motes drawn into a vortex. */
  pull(x: number, y: number, r: number, c: RGB) {
    if (Math.random() > this.gpu.density) return
    const a = rnd(0, TAU)
    const d = r * rnd(0.7, 1.2)
    const ux = Math.cos(a)
    const uy = Math.sin(a)
    const s = d / 26
    this.add(SPARK, x + ux * d, y + uy * d, -ux * s - uy * s * 0.5, -uy * s + ux * s * 0.5, 24, 1.1, c, 0, 1)
  }

  burst(x: number, y: number, color: string) {
    this.explode(x, y, 40, color, 'firework', false)
  }

  /** Light and trailing sparks for live projectiles. */
  carry(list: readonly Entity[], skip: (e: Entity) => boolean) {
    this.carried = 0
    const share = Math.min(1, 6 / Math.max(1, list.length))
    for (const e of list) {
      if (e.hidden || e.dead || !Number.isFinite(e.x + e.y)) continue
      const power = CARRY[e.look] ?? 0.4
      if (!power) continue
      const hot = e.look === 'fire' || e.look === 'missile'
      const c = hot ? FIRE : lampOf(e.color)
      const size = Math.min(12, e.size)
      if (this.carried++ < 24) this.gpu.lamp(e.x, e.y, 90 + size * 10 + power * 40, c, power * (0.4 + 0.6 * share), 22)
      if (skip(e) || Math.random() > share * this.gpu.density) continue
      const moving = Math.abs(e.vx) + Math.abs(e.vy) > 0.5
      switch (e.look) {
        case 'missile':
        case 'bomb':
        case 'shell':
          if (!moving) break
          this.add(SPARK, e.x - e.vx, e.y - e.vy, -e.vx * 0.2 + rnd(-0.8, 0.8), -e.vy * 0.2 + rnd(-0.8, 0.8), rnd(10, 24), 0.9, HOT, 0.05, 0.94)
          if (e.look === 'missile') {
            this.flame(e.x - e.vx * 1.5, e.y - e.vy * 1.5, -e.vx * 0.1, -e.vy * 0.1, 12, size * 1.3 + 3).a = 0.6
            if (this.time % 2 === 0) this.puff(e.x - e.vx * 2, e.y - e.vy * 2, rnd(-0.2, 0.2), rnd(-0.2, 0.2), rnd(50, 80), 6, this.smoke, 0.28, 4)
          }
          break
        case 'fire':
          if (Math.random() < 0.25) this.add(EMBER, e.x, e.y - 6, rnd(-0.5, 0.5), rnd(-1.6, -0.6), rnd(30, 60), 2.2, HOT, -0.01, 0.98)
          if (Math.random() < 0.12) this.flame(e.x + rnd(-3, 3), e.y - 6, rnd(-0.2, 0.2), -0.8, 22, 7 + size).a = 0.55
          if (this.carried < 4) this.gpu.haze(e.x, e.y - 22, 26, 3)
          break
        case 'spark':
        case 'zap':
        case 'tracer':
          if (moving) this.add(MOTE, e.x, e.y, rnd(-0.6, 0.6), rnd(-0.6, 0.6), rnd(14, 30), 2.6, c, 0, 0.95)
          break
        case 'ice':
          if (Math.random() < 0.3) this.add(MOTE, e.x, e.y, rnd(-0.4, 0.4), rnd(-0.2, 0.4), rnd(16, 30), 2, c, 0.02, 0.96)
          break
        case 'bullet':
          if (moving && Math.random() < 0.4) this.add(SPARK, e.x, e.y, e.vx * 0.3 + rnd(-0.4, 0.4), e.vy * 0.3 + rnd(-0.4, 0.4), 10, 0.7, c, 0, 0.9)
          break
      }
    }
  }

  /** A small fire burning in a crater. */
  smoulder(x: number, y: number, s: number, k: number) {
    const fl = 0.85 + Math.sin(this.time * 0.31 + x) * 0.1 + Math.sin(this.time * 0.77 + x * 2) * 0.06
    this.gpu.lamp(x, y - s, 70 + s * 7, FIRE, 0.75 * k * fl, 18)
    this.gpu.haze(x, y - s * 3, s * 3.2, 3.5 * k, 1.5)
    if (Math.random() < 0.12 * k * this.gpu.density) this.add(EMBER, x + rnd(-s, s) * 0.5, y - s, rnd(-0.4, 0.4), rnd(-1.4, -0.6), rnd(40, 80), 2, HOT, -0.008, 0.98)
    if (Math.random() < 0.1 * k * this.gpu.density) this.flame(x + rnd(-s, s) * 0.4, y - s * 0.8, rnd(-0.15, 0.15), -0.7, 26, s * 0.9).a = 0.5 * k
  }

  /** Advances everything and hands this frame's light and distortion to the pipeline. */
  step(wind: number) {
    this.time++
    const g = this.gpu
    for (const l of this.glows) {
      l.life--
      const t = l.life / l.max
      const rise = Math.min(1, (l.max - l.life + 1) / 3)
      const fl = l.flicker ? 1 - l.flicker * Math.random() : 1
      g.lamp(l.x, l.y, l.reach * (0.8 + 0.2 * t), l.c, l.power * t * t * (0.6 + 0.4 * t) * 1.15 * rise * fl, 34)
    }
    prune(this.glows)
    for (const w of this.waves) {
      w.life--
      const t = 1 - w.life / w.max
      const e = 1 - (1 - t) ** 2.4
      g.shock(w.x, w.y, w.r0 + (w.r1 - w.r0) * e, 8 + w.r1 * 0.09, w.s * (1 - t) ** 1.3)
    }
    prune(this.waves)
    for (const h of this.heats) {
      h.life--
      const t = h.life / h.max
      g.haze(h.x, h.y - (1 - t) * h.r * 0.5, h.r, h.s * Math.min(1, t * 1.8))
    }
    prune(this.heats)

    const T = this.terrain
    const bits = this.bits
    let n = 0
    let load = 0
    for (let i = 0; i < bits.length; i++) {
      const p = bits[i]
      if ((p.kind === SMOKE || p.kind === FLAME) && p.life > 1) {
        const s = p.size * (p.kind === SMOKE ? 1.3 : 1)
        // Fading puffs count for less.
        load += 4 * s * s * (p.wait > 0 ? 1.8 : 0.4 + 0.9 * (p.life / p.max))
      }
      if (p.wait > 0) {
        p.wait--
        bits[n++] = p
        continue
      }
      if (--p.life <= 0) {
        if (this.free.length < 4000) this.free.push(p)
        continue
      }
      p.vx *= p.drag
      p.vy = p.vy * p.drag + p.g
      p.x += p.vx
      p.y += p.vy
      p.size += p.grow
      p.rot += p.spin
      if (p.kind === SMOKE || p.kind === EMBER || p.kind === MOTE) {
        p.x += wind * 0.08
        if (p.kind !== SMOKE && !p.trail) p.x += Math.sin(this.time * 0.08 + p.seed * 40) * 0.35
      }
      if ((p.kind === SPARK || p.kind === CHIP || p.kind === DROP || p.trail) && T && p.vy > 0 && p.x > 0 && p.x < W && p.y > 0 && p.y < H && T.solid(p.x, p.y)) {
        if (p.kind === DROP) p.life = Math.min(p.life, 2)
        else {
          p.y -= p.vy + 0.5
          p.vy *= -0.4
          p.vx *= 0.6
          if (p.kind === SPARK) p.life *= 0.7
          if (p.trail) p.life = Math.min(p.life, 6)
        }
      }
      bits[n++] = p
    }
    bits.length = n
    this.load = load
    for (let i = 0; i < n; i++) {
      const p = bits[i]
      if (p.trail && p.wait <= 0 && (this.time + i) % 3 === 0) this.puff(p.x, p.y, 0, -0.2, 34, 3.5, this.soot, 0.4)
    }
  }

  /** Smoke and debris, queued behind the painted effects. */
  drawBack() {
    const g = this.gpu
    for (const p of this.bits) {
      if (p.wait > 0) continue
      const t = 1 - p.life / p.max
      if (p.kind === SMOKE) {
        const a = p.a * Math.min(1, t * 8) * (1 - t) ** 1.2
        if (a < 0.015) continue
        g.shape(Look.Billow, p.x, p.y, p.size * 1.3, p.size * 1.3, p.rot, p.c, a, t * 0.55, t, p.seed, true)
      } else if (p.kind === CHIP) {
        g.shape(Look.Chip, p.x, p.y, p.size, p.size * 0.8, p.rot + t * 12, p.c, Math.min(1, (1 - t) * 3), 0, 0, 0, true)
      }
    }
    g.flushBehind()
  }

  /** Fire billows over the painted fireballs. */
  drawFire() {
    const g = this.gpu
    for (const p of this.bits) {
      if (p.wait > 0 || p.kind !== FLAME) continue
      const t = 1 - p.life / p.max
      const a = p.a * Math.min(1, t * 10) * (1 - t * t)
      if (a < 0.015) continue
      g.shape(Look.Flame, p.x, p.y, p.size, p.size, p.rot, p.c, a, 0.95 - t * 0.9, t, p.seed)
    }
  }

  /** Sparks and embers over everything else. */
  drawFront() {
    const g = this.gpu
    const boost = g.dark ? 1 : 0.85
    for (const p of this.bits) {
      if (p.wait > 0) continue
      const t = p.life / p.max
      switch (p.kind) {
        case SPARK: {
          const c = p.c === HOT ? RAMP[Math.min(7, (t * 8) | 0)] : p.c
          g.streak(p.x, p.y, -p.vx * 3.2, -p.vy * 3.2, p.size * 1.5, c, Math.min(1, t * 1.8), 1.8 * boost)
          break
        }
        case EMBER: {
          const c = RAMP[Math.min(7, (t * 7) | 0)]
          const fl = 0.65 + 0.35 * Math.sin(this.time * 0.4 + p.seed * 50)
          const s = p.size * (0.6 + t * 0.6)
          if (p.trail) g.streak(p.x, p.y, -p.vx * 3, -p.vy * 3, s * 0.8, c, 1, 2.4)
          g.shape(Look.Glow, p.x, p.y, s * 1.6, s * 1.6, 0, c, Math.min(1, t * 2) * fl, 2 * boost)
          break
        }
        case MOTE: {
          const fl = 0.7 + 0.3 * Math.sin(this.time * 0.5 + p.seed * 50)
          const s = p.size * (0.5 + t * 0.7) * 1.6
          g.shape(Look.Glow, p.x, p.y, s, s, 0, p.c, Math.min(1, t * 1.6) * fl, 1.8 * boost)
          break
        }
        case DROP:
          g.streak(p.x, p.y, -p.vx * 1.8, -p.vy * 1.8, p.size * 1.3, p.c, Math.min(1, t * 2) * 0.7, 0.9)
          break
      }
    }
  }
}
