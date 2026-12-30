import type { GameState } from '../../shared/game'
import { Rng, clamp } from '../../shared/math'
import type { BlastStyle } from '../../shared/sim'
import { H, W } from '../../shared/terrain'
import { platform } from '../platform'
import { TEAM, canvas, mix, rgba, type Biome, type BiomeId, type PropKind } from './biome'
import { release } from './cache'
import { rgbOf, shockTint, type GpuFx } from './gpu-fx'
import type { Swarm } from './gpu-swarm'
import { boltPath, flames, glowSprite, haloSprite, shockMaster, shockSprite, starSprite } from './fx-sprites'

/** Living details layered over the battlefield: weather, wreckage, lingering fire and celebrations. */

type Ctx = CanvasRenderingContext2D
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const TAU = Math.PI * 2

export type Weather = 'clear' | 'rays' | 'rain' | 'storm' | 'mist' | 'flurry' | 'blizzard' | 'meteors' | 'ash' | 'sand'

const SKIES: Record<BiomeId, Weather[]> = {
  highland: ['clear', 'rays', 'rays', 'rain', 'storm'],
  mesa: ['clear', 'rays', 'sand'],
  twilight: ['clear', 'meteors', 'mist', 'storm'],
  arctic: ['clear', 'blizzard', 'meteors', 'rays'],
  volcanic: ['clear', 'ash', 'ash'],
  tropical: ['clear', 'rays', 'rain', 'storm'],
  sakura: ['clear', 'flurry', 'flurry', 'mist', 'rain'],
  ruins: ['clear', 'meteors', 'mist', 'storm'],
  autumn: ['clear', 'flurry', 'rays', 'mist', 'rain'],
  alien: ['clear', 'meteors', 'mist'],
  antarctica: ['clear', 'blizzard', 'rays'],
  hawaii: ['clear', 'rays', 'rain'],
  redwoods: ['rays', 'rays', 'mist', 'rain'],
  sanfrancisco: ['clear', 'mist', 'mist', 'rain'],
}

export const WEATHER_NAME: Record<Weather, string> = {
  clear: '', rays: 'Sunbeams', rain: 'Rainfall', storm: 'Thunderstorm', mist: 'Drifting Mist', flurry: 'Breezy', blizzard: 'Blizzard', meteors: 'Meteor Shower', ash: 'Ashfall', sand: 'Sandstorm',
}

const pinned = new URLSearchParams(location.search).get('weather') as Weather | null

/** Weather rolled from the match seed. */
export function weatherFor(seed: number, biome: BiomeId): Weather {
  if (pinned && pinned in WEATHER_NAME) return pinned
  return new Rng(Math.imul(seed ^ 0x77ea, 0x2c1b3c6d)).pick(SKIES[biome])
}

/** Color grade laid over the scenery, beneath the light of effects, for each kind of weather. */
export const WEATHER_GRADE: Partial<Record<Weather, string>> = {
  storm: 'linear-gradient(rgba(22,30,52,0.5), rgba(30,40,62,0.32) 55%, rgba(20,26,40,0.22))',
  rain: 'linear-gradient(rgba(50,62,84,0.36), rgba(60,72,92,0.22) 55%, rgba(40,48,64,0.14))',
  blizzard: 'linear-gradient(rgba(120,140,170,0.3), rgba(220,230,245,0.16))',
  mist: 'linear-gradient(rgba(200,210,230,0), rgba(200,210,230,0.14) 60%, rgba(200,210,230,0))',
  sand: 'linear-gradient(rgba(190,120,60,0.26), rgba(220,160,90,0.3))',
  ash: 'linear-gradient(rgba(40,20,16,0.2), rgba(255,90,30,0.08))',
  rays: 'linear-gradient(rgba(255,214,140,0.1), rgba(255,200,120,0.02) 55%, rgba(60,30,10,0.12))',
}

export interface FallenProp {
  img: HTMLCanvasElement
  x: number
  y: number
  w: number
  h: number
  kind: PropKind
}

interface Bit {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  rot: number
  spin: number
  color: string
  kind: 'leaf' | 'confetti' | 'casing' | 'fire' | 'star'
}

interface Wreck extends FallenProp {
  vx: number
  vy: number
  rot: number
  spin: number
  life: number
  rest: boolean
}

const STONY = new Set<PropKind>(['rock', 'crystal', 'shard', 'obsidian', 'vent', 'coral', 'lantern', 'pillar', 'arch', 'urn'])

export interface Hooks {
  smoke(x: number, y: number, size: number, life: number, dark: boolean): void
  dust(x: number, y: number, vx: number, size: number): void
  clod(x: number, y: number, power: number): void
  thunder(delay: number): void
  burst(x: number): void
  surface(x: number): number
}

export class Spectacle {
  weather: Weather = 'clear'
  private biome!: Biome
  private state!: GameState
  private bits: Bit[] = []
  private wrecks: Wreck[] = []
  private fires: { x: number; y: number; life: number; max: number; s: number }[] = []
  private rings: { x: number; y: number; r: number; life: number; max: number; color: string; flat: number }[] = []
  private marks: { x: number; y: number; life: number; color: string }[] = []
  private rockets: { x: number; y: number; vy: number; top: number; color: string }[] = []
  private air: { x: number; y: number; s: number; p: number }[] = []
  private meteors: { x: number; y: number; vx: number; vy: number; life: number }[] = []
  private splashes: number[] = []
  private bolt: { path: number[]; life: number } | null = null
  private nextBolt = 300
  private party = 0
  private partyColor = ''
  private time = 0
  private fog: HTMLCanvasElement | null = null
  private blast = { x: 0, y: 0, r: 0 }
  private blastAt = -100
  private budget = platform.effects
  /** Lightning brightness for the screen flash. */
  glare = 0
  /** The GPU pipeline and its extra effects while it takes this frame. */
  gpu: GpuFx | null = null
  swarm: Swarm | null = null

  /** Whether anything worth waking the GPU for is on screen. */
  get busy() {
    return this.fires.length + this.rings.length + this.marks.length + this.rockets.length + this.party > 0 || this.bits.some((b) => b.kind === 'fire' || b.kind === 'star')
  }

  private shine(c: Ctx, img: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
    if (this.gpu) {
      this.gpu.additive = true
      const ok = this.gpu.image(img, 0, 0, 0, x, y, w, h, c.globalAlpha)
      this.gpu.additive = false
      if (ok) return
    }
    c.drawImage(img, x, y, w, h)
  }

  constructor(private hooks: Hooks) {}

  reset(state: GameState, biome: Biome, weather: Weather) {
    this.dispose()
    this.state = state
    this.biome = biome
    this.weather = weather
    this.bits = []
    this.wrecks = []
    this.fires = []
    this.rings = []
    this.marks = []
    this.rockets = []
    this.meteors = []
    this.splashes = []
    this.bolt = null
    this.party = 0
    this.glare = 0
    this.nextBolt = 200
    const n = { clear: 0, rays: 14, rain: 140, storm: 200, mist: 0, flurry: 70, blizzard: 200, meteors: 0, ash: 90, sand: 110 }[weather]
    this.air = Array.from({ length: Math.round(n * this.budget) }, () => ({ x: Math.random(), y: Math.random(), s: rnd(0.5, 1.3), p: rnd(0, TAU) }))
    if (weather === 'mist' || weather === 'sand') this.fog = fogSprite(weather === 'sand' ? '#d9a866' : mix(biome.haze, '#ffffff', biome.moon ? 0 : 0.4))
  }

  bind(state: GameState) {
    this.state = state
  }

  dispose() {
    release(this.fog)
    this.fog = null
  }

  private add(kind: Bit['kind'], x: number, y: number, vx: number, vy: number, life: number, size: number, color: string) {
    if (this.bits.length > (kind === 'star' ? 480 : 320) * this.budget) return
    this.bits.push({ x, y, vx, vy, life, max: life, size, rot: rnd(0, TAU), spin: rnd(-0.25, 0.25), color, kind })
  }

  private ground(x: number, y: number) {
    return this.state.terrain.floorBelow(clamp(x, 0, W - 1), clamp(y, 0, H - 1))
  }

  // ---------- Events ----------

  launch(dx: number, tx: number, ty: number, power: number) {
    // An ejected casing and dust kicked out from under the hull.
    this.add('casing', tx - dx * 6, ty - 16, -Math.sign(dx || 1) * rnd(0.8, 1.6), rnd(-3.4, -2.6), 90, 1.6, '#e8b84a')
    const k = 0.5 + power / 100
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? 1 : -1
      this.hooks.dust(tx + side * 12, ty - 2, side * rnd(0.6, 1.4) * k, 4 + k * 2)
    }
  }

  explode(x: number, y: number, r: number, color: string, style: BlastStyle) {
    if (!Number.isFinite(x + y + r)) return
    if (r >= this.blast.r * 0.5 || this.time - this.blastAt > 30) {
      this.blast = { x, y, r }
      this.blastAt = this.time
    }
    const hot = style === 'fire' || style === 'nuke'
    if (r >= 22 && this.rings.length < 5 && style !== 'dirt' && style !== 'tiny' && style !== 'water') {
      const col = hot ? '#ffd9a0' : color
      const life = 18 + Math.min(16, r / 5)
      this.rings.push({ x, y, r: r * 2.3, life, max: life, color: col, flat: 1 })
      if (r >= 34) this.rings.push({ x, y: y + r * 0.2, r: r * 3.2, life: life + 8, max: life + 8, color: col, flat: 0.28 })
    }
    if (!hot || r < 20) return
    const wet = this.weather === 'rain' || this.weather === 'storm'
    // Burning fragments arc out of big blasts.
    if (this.bits.length < 120) {
      const n = Math.round(Math.min(7, r / 9) * this.budget)
      for (let i = 0; i < n; i++) this.add('fire', x, y - 4, rnd(-3.2, 3.2), rnd(-6.5, -3), rnd(50, 90), rnd(1.6, 2.6), '#ff9a3c')
    }
    // Craters keep smouldering for a while.
    if (this.fires.length < 8 * this.budget && this.state.terrain.solid(x, Math.min(H - 1, y + r + 6))) {
      const n = r > 40 ? 3 : 1
      for (let i = 0; i < n; i++) {
        const fx = clamp(x + rnd(-0.6, 0.6) * r, 2, W - 2)
        const fy = this.ground(fx, y - r * 0.5)
        if (fy >= H - 2) continue
        const life = rnd(260, 480) * (wet ? 0.4 : 1)
        this.fires.push({ x: fx, y: fy, life, max: life, s: rnd(5, 8) + Math.min(5, r / 12) })
      }
    }
  }

  hit(x: number, y: number, points: number, color: string) {
    if (this.marks.length < 4) this.marks.push({ x, y, life: 14, color: points > 0 ? '#fff1b8' : '#ff6b6b' })
    if (points >= 15 && this.rings.length < 6) this.rings.push({ x, y, r: 40 + Math.min(50, points), life: 22, max: 22, color, flat: 1 })
  }

  land(x: number, y: number, k: number) {
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1
      this.hooks.dust(x + side * rnd(6, 14), y - 2, side * rnd(0.8, 2) * k, 4 + 4 * k)
    }
    for (let i = 0; i < 6 * k; i++) this.hooks.clod(x + rnd(-12, 12), y - 2, 2)
  }

  /** A pulse on the ground under the tank whose turn begins. */
  ping(x: number, y: number, color: string) {
    this.rings.push({ x, y, r: 60, life: 36, max: 36, color, flat: 0.3 })
    this.rings.push({ x, y: y - 10, r: 44, life: 26, max: 26, color, flat: 1 })
  }

  topple(p: FallenProp) {
    const dir = Math.sign(p.x - this.blast.x) || 1
    const near = clamp(1 - Math.hypot(p.x - this.blast.x, p.y - this.blast.y) / (this.blast.r * 2 + 40), 0.2, 1)
    if (STONY.has(p.kind)) {
      for (let i = 0; i < 10; i++) this.hooks.clod(p.x + rnd(-8, 8), p.y - rnd(2, p.h * 0.4), 3)
      for (let i = 0; i < 3; i++) this.hooks.dust(p.x + rnd(-8, 8), p.y - rnd(4, 16), rnd(-1, 1), 8)
      return
    }
    const cols = p.kind === 'penguin' ? ['#ffffff', '#2a3040'] : p.kind === 'cherry' ? ['#ffb7d5', '#ff8fc0'] : p.kind === 'maple' ? ['#ff9a3c', '#e0522a'] : p.kind === 'flowers' ? this.biome.flowers : this.biome.foliage
    const n = Math.round(Math.min(18, 6 + p.h / 6) * this.budget)
    for (let i = 0; i < n; i++) this.add('leaf', p.x + rnd(-p.w, p.w) * 0.25, p.y - rnd(0.3, 0.8) * p.h, rnd(-2, 2) + dir * 1.5 * near, rnd(-3.5, -0.5), rnd(60, 120), rnd(1.4, 2.6), cols[i % cols.length])
    if (this.wrecks.length > 8) return
    const heavy = p.h > 100 ? 0.4 : 1
    this.wrecks.push({ ...p, vx: dir * rnd(0.6, 2) * near * heavy, vy: -rnd(1.5, 3.5) * near * heavy, rot: 0, spin: dir * rnd(0.04, 0.1) * heavy, life: 110, rest: false })
  }

  celebrate(seat: number | null) {
    this.party = 420
    this.partyColor = seat === null ? '#ffd166' : TEAM[seat]
    const t = this.state.tanks[seat ?? 0]
    for (let i = 0; i < 70 * this.budget; i++) this.add('confetti', t.x, t.y - 14, rnd(-4, 4), rnd(-8, -3), rnd(120, 200), rnd(2.2, 3.4), this.festive(i))
  }

  private festive(i: number) {
    return i % 2 ? this.partyColor : ['#ffd166', '#ffffff', '#ff6b9a', '#8fd0ff'][(i >> 1) % 4]
  }

  // ---------- Drawing ----------

  /** Behind the terrain, in screen space: meteors and lightning. */
  drawSky(c: Ctx, cw: number, horizon: number) {
    if (this.weather === 'meteors') {
      if (Math.random() < 0.05 && this.meteors.length < 5) {
        const d = Math.random() < 0.7 ? -1 : 1
        this.meteors.push({ x: rnd(0.1, 0.9) * cw, y: rnd(0.02, 0.5) * horizon, vx: d * rnd(6, 10), vy: rnd(2.5, 4.5), life: 40 })
      }
      if (this.meteors.length) {
        c.save()
        c.globalCompositeOperation = 'lighter'
        c.lineCap = 'round'
        for (const m of this.meteors) {
          m.x += m.vx
          m.y += m.vy
          m.life--
          const a = Math.sin((m.life / 40) * Math.PI)
          const g = c.createLinearGradient(m.x, m.y, m.x - m.vx * 12, m.y - m.vy * 12)
          g.addColorStop(0, `rgba(255,255,255,${a})`)
          g.addColorStop(1, 'rgba(160,200,255,0)')
          c.strokeStyle = g
          c.lineWidth = 2.6
          c.beginPath()
          c.moveTo(m.x, m.y)
          c.lineTo(m.x - m.vx * 12, m.y - m.vy * 12)
          c.stroke()
        }
        this.meteors = this.meteors.filter((m) => m.life > 0)
        c.restore()
      }
    }
    if (this.weather === 'storm') {
      if (--this.nextBolt <= 0) {
        this.nextBolt = rnd(360, 900)
        const x = rnd(0.15, 0.85) * cw
        this.bolt = { path: boltPath(x, -10, x + rnd(-80, 80), horizon, 60, 6), life: 26 }
        this.glare = 0.22
        this.hooks.thunder(rnd(0.3, 1.2))
      }
      if (this.bolt) {
        const b = this.bolt
        b.life--
        const a = (b.life / 26) * (b.life % 7 < 2 ? 0.4 : 1)
        c.save()
        c.globalCompositeOperation = 'lighter'
        c.lineJoin = 'round'
        c.beginPath()
        for (let i = 0; i < b.path.length; i += 2) c.lineTo(b.path[i], b.path[i + 1])
        c.strokeStyle = `rgba(140,170,255,${a * 0.35})`
        c.lineWidth = 9
        c.stroke()
        c.strokeStyle = `rgba(240,245,255,${a})`
        c.lineWidth = 2
        c.stroke()
        c.restore()
        if (b.life <= 0) this.bolt = null
      }
    }
  }

  /** Over the terrain and under the tanks, in world space. */
  drawGround(c: Ctx, wind: number) {
    this.time++
    this.glare = this.glare < 0.01 ? 0 : this.glare * 0.9
    if (this.fog) {
      c.save()
      c.imageSmoothingQuality = 'low'
      const drift = 0.15 + wind * 0.08
      for (let i = 0; i < 5; i++) {
        const w = 760
        const x = ((((i * 300 + this.time * drift * (1 + i * 0.2)) % 1500) + 1500) % 1500) - 600
        const y = this.hooks.surface(x + w / 2)
        c.globalAlpha = this.weather === 'sand' ? 0.4 : 0.55
        c.drawImage(this.fog, x, Math.min(y, 420) - 150 + (i % 2) * 50, w, 220)
      }
      c.restore()
    }
    if (this.wrecks.length) {
      const m = c.getTransform()
      for (const w of this.wrecks) {
        w.life--
        if (!w.rest) {
          w.vy += 0.16
          w.x += w.vx
          w.y += w.vy
          w.rot += w.spin
          if (w.vy > 0 && (this.state.terrain.solid(w.x, w.y) || w.y > H + 40)) {
            w.rest = true
            this.hooks.dust(w.x, w.y - 3, 0.5, 7)
          }
        } else if (Math.abs(w.rot) < 1.4) w.rot += Math.sign(w.spin) * 0.06
        const co = Math.cos(w.rot) * m.a
        const si = Math.sin(w.rot) * m.a
        c.setTransform(co, si, -si, co, m.e + w.x * m.a, m.f + w.y * m.a)
        c.globalAlpha = Math.min(1, w.life / 40)
        c.drawImage(w.img, -w.w / 2, -w.h, w.w, w.h)
      }
      c.setTransform(m)
      c.globalAlpha = 1
      this.wrecks = this.wrecks.filter((w) => w.life > 0)
    }
    if (this.fires.length) {
      const fl = flames()
      const glow = haloSprite('#ff7a2a')
      c.save()
      for (const f of this.fires) {
        f.life--
        if (!this.state.terrain.solid(f.x, f.y + 2)) f.y = this.ground(f.x, f.y)
        if (f.y >= H - 1) f.life = 0
        const k = Math.min(1, f.life / 120, (f.max - f.life) / 20)
        const s = f.s * (0.4 + 0.6 * k)
        if (this.gpu) this.swarm?.smoulder(f.x, f.y, s, k)
        c.globalCompositeOperation = 'lighter'
        c.globalAlpha = 0.35 * k
        c.drawImage(glow, f.x - s * 3, f.y - s * 3.4, s * 6, s * 6)
        c.globalCompositeOperation = 'source-over'
        c.globalAlpha = k
        c.drawImage(fl[(Math.floor(this.time / 4) + (f.x | 0)) & 7], f.x - s, f.y - s * 1.9, s * 2, s * 2.2)
        if (Math.random() < 0.035 * this.budget) this.hooks.smoke(f.x, f.y - s * 1.5, 3 + s * 0.3, 110, true)
      }
      c.restore()
      this.fires = this.fires.filter((f) => f.life > 0)
    }
  }

  /** Over the action, in world space. */
  drawFront(c: Ctx, wind: number, x0: number, x1: number, y0: number, y1: number) {
    if (this.party > 0) {
      this.party--
      if (this.party % (this.party > 260 ? 14 : 30) === 0) {
        const top = y0 + (y1 - y0) * rnd(0.16, 0.4)
        this.rockets.push({ x: rnd(x0 + 80, x1 - 80), y: top + 180, vy: -9, top, color: Math.random() < 0.4 ? this.partyColor : ['#ffb020', '#ff4f8b', '#2fd67a', '#3fa8ff', '#b46bff'][(Math.random() * 5) | 0] })
      }
      if (this.party > 250) for (let i = 0; i < 2; i++) this.add('confetti', rnd(x0, x1), y0 + rnd(0, 60), rnd(-0.5, 0.5), rnd(1.5, 2.5), 220, rnd(3, 4.4), this.festive(this.party + i))
    }
    if (!this.bits.length && !this.rings.length && !this.marks.length && !this.rockets.length) return
    c.save()
    c.lineCap = 'round'
    const T = this.state.terrain
    for (const b of this.bits) {
      b.life--
      b.rot += b.spin
      switch (b.kind) {
        case 'leaf':
        case 'confetti':
          b.vx = b.vx * 0.96 + Math.sin(b.rot) * 0.04
          b.vy = Math.min(b.kind === 'leaf' ? 1.1 : 2.2, b.vy * 0.97 + 0.1)
          b.x += b.vx + wind * 0.12
          b.y += b.vy
          c.globalAlpha = Math.min(1, b.life / 25)
          c.fillStyle = b.color
          c.fillRect(b.x - b.size, b.y - b.size * 0.6, b.size * 2, b.size * (0.3 + Math.abs(Math.sin(b.rot * 1.3))))
          break
        case 'casing':
          b.vy += 0.18
          b.x += b.vx
          b.y += b.vy
          if (T.solid(b.x, b.y)) {
            b.y -= 2
            b.vy *= -0.4
            b.vx *= 0.6
            b.spin *= 0.5
          }
          c.globalAlpha = Math.min(1, b.life / 20)
          c.strokeStyle = b.color
          c.lineWidth = b.size * 1.3
          c.beginPath()
          c.moveTo(b.x - Math.cos(b.rot) * 2, b.y - Math.sin(b.rot) * 2)
          c.lineTo(b.x + Math.cos(b.rot) * 2, b.y + Math.sin(b.rot) * 2)
          c.stroke()
          break
        default:
          break
      }
    }
    c.globalCompositeOperation = 'lighter'
    for (const b of this.bits) {
      if (b.kind === 'fire') {
        b.vy += 0.14
        b.x += b.vx
        b.y += b.vy
        if (b.vy > 0 && T.solid(b.x, b.y)) {
          b.life = 0
          if (this.fires.length < 8 * this.budget && Math.random() < 0.3) this.fires.push({ x: b.x, y: this.ground(b.x, b.y - 8), life: 200, max: 200, s: 5 })
          continue
        }
        if (this.time % 5 === 0) this.hooks.smoke(b.x, b.y, 2.2, 36, true)
        const r = b.size * 4
        c.globalAlpha = Math.min(1, b.life / 20)
        this.shine(c, glowSprite(b.color), b.x - r, b.y - r, r * 2, r * 2)
        this.gpu?.lamp(b.x, b.y, 60, '#ff9a3c', 0.4)
      }
    }
    this.drawStars(c)
    for (const r of this.rockets) {
      r.y += r.vy
      c.globalAlpha = 1
      this.shine(c, glowSprite('#ffd9a0'), r.x - 6, r.y - 6, 12, 12)
      this.gpu?.lamp(r.x, r.y, 90, '#ffd9a0', 0.5)
      if (r.y <= r.top) {
        const n = Math.round(40 * this.budget)
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU
          const s = (i % 2 ? 6 : 3.6) * rnd(0.85, 1.1)
          this.add('star', r.x, r.y, Math.cos(a) * s, Math.sin(a) * s, rnd(55, 80), 3.2, i % 2 ? r.color : '#ffe9a0')
        }
        this.rings.push({ x: r.x, y: r.y, r: 90, life: 24, max: 24, color: r.color, flat: 1 })
        this.marks.push({ x: r.x, y: r.y, life: 14, color: r.color })
        this.hooks.burst(r.x)
        if (this.gpu) this.swarm?.burst(r.x, r.y, r.color)
      }
    }
    for (const r of this.rings) {
      r.life--
      const u = 1 - r.life / r.max
      const s = r.r * (0.25 + 0.75 * (1 - (1 - u) ** 3))
      if (this.gpu && r.color[0] === '#' && r.color.length === 7) {
        this.gpu.additive = true
        const ok = this.gpu.tinted(shockMaster(), r.x, r.y, s, s * r.flat, shockTint(r.color), (1 - u) * 0.45)
        this.gpu.additive = false
        if (ok) continue
      }
      c.globalAlpha = (1 - u) * (this.gpu ? 0.45 : 0.7)
      this.shine(c, shockSprite(r.color), r.x - s, r.y - s * r.flat, s * 2, s * 2 * r.flat)
    }
    for (const m of this.marks) {
      m.life--
      const u = m.life / 14
      const s = 26 + (1 - u) * 22
      c.globalAlpha = u
      this.gpu?.lamp(m.x, m.y, 120, m.color, u)
      this.shine(c, starSprite(m.color), m.x - s * 1.4, m.y - s, s * 2.8, s * 2)
    }
    c.restore()
    this.bits = this.bits.filter((b) => b.life > 0)
    this.rings = this.rings.filter((r) => r.life > 0)
    this.marks = this.marks.filter((m) => m.life > 0)
    this.rockets = this.rockets.filter((r) => r.y > r.top)
  }

  /** Firework sparks, batched by color and blended so they read on bright skies too. */
  private drawStars(c: Ctx) {
    const groups = new Map<string, Bit[]>()
    for (const b of this.bits) {
      if (b.kind !== 'star') continue
      b.vx *= 0.95
      b.vy = b.vy * 0.95 + 0.06
      b.x += b.vx
      b.y += b.vy
      const g = groups.get(b.color)
      if (g) g.push(b)
      else groups.set(b.color, [b])
    }
    if (!groups.size) return
    if (this.gpu) {
      for (const [color, g] of groups) {
        const col = rgbOf(color)
        for (const b of g) {
          const a = Math.min(1, (b.life / b.max) * 1.8)
          this.gpu.line(b.x, b.y, b.x - b.vx * 6, b.y - b.vy * 6 + 0.5, 3, col, a * 0.8)
          this.gpu.streak(b.x, b.y, -b.vx * 6, -b.vy * 6 + 0.5, 4, col, a, 1.6)
        }
      }
      return
    }
    c.globalCompositeOperation = 'source-over'
    for (const [color, g] of groups) {
      c.globalAlpha = Math.min(1, (g[0].life / g[0].max) * 1.8)
      c.strokeStyle = color
      c.lineWidth = 3.4
      c.beginPath()
      for (const b of g) {
        c.moveTo(b.x, b.y)
        c.lineTo(b.x - b.vx * 6, b.y - b.vy * 6 + 0.5)
      }
      c.stroke()
    }
    c.globalCompositeOperation = 'lighter'
  }

  /** Precipitation in front of everything, in screen space. */
  drawAir(c: Ctx, cw: number, ch: number, wind: number, cam: { scale: number; ox: number; oy: number }) {
    if (!this.air.length) return
    const t = this.time
    c.save()
    const wrap = (p: { x: number; y: number }) => {
      if (p.x > 1.05) p.x -= 1.1
      else if (p.x < -0.05) p.x += 1.1
      if (p.y > 1.02) p.y -= 1.04
      else if (p.y < -0.03) p.y += 1.04
    }
    switch (this.weather) {
      case 'rain':
      case 'storm': {
        const slant = 0.12 + wind * 0.05
        const fall = this.weather === 'storm' ? 17 : 13
        c.strokeStyle = 'rgba(210,228,255,0.45)'
        c.lineWidth = 1.3
        c.beginPath()
        for (const p of this.air) {
          const v = fall * p.s
          p.x += (v * slant) / cw
          p.y += v / ch
          wrap(p)
          const x = p.x * cw
          const y = p.y * ch
          c.moveTo(x, y)
          c.lineTo(x - v * slant * 1.4, y - v * 1.4)
        }
        c.stroke()
        // Splashes where drops meet the ground.
        for (let i = 0; i < 3; i++) {
          const sx = rnd(0, cw)
          const wx = clamp(Math.round((sx - cam.ox) / cam.scale), 0, W - 1)
          this.splashes.push(sx, this.hooks.surface(wx) * cam.scale + cam.oy, 10)
        }
        c.strokeStyle = 'rgba(220,235,255,0.4)'
        c.beginPath()
        for (let i = 0; i < this.splashes.length; i += 3) {
          const l = --this.splashes[i + 2]
          const r = (10 - l) * 0.5
          c.moveTo(this.splashes[i] - r, this.splashes[i + 1] - r * 0.6)
          c.lineTo(this.splashes[i], this.splashes[i + 1])
          c.lineTo(this.splashes[i] + r, this.splashes[i + 1] - r * 0.6)
        }
        c.stroke()
        while (this.splashes.length && this.splashes[2] <= 0) this.splashes.splice(0, 3)
        break
      }
      case 'blizzard':
      case 'ash':
      case 'sand': {
        const w = this.weather
        const vx = w === 'blizzard' ? 3 + wind * 0.4 : w === 'sand' ? 7 + wind * 0.4 : 0.6 + wind * 0.2
        const vy = w === 'blizzard' ? 2 : w === 'sand' ? 0.2 : 0.7
        c.fillStyle = w === 'blizzard' ? 'rgba(255,255,255,0.9)' : w === 'sand' ? 'rgba(250,215,160,0.5)' : 'rgba(50,44,44,0.7)'
        c.beginPath()
        for (const p of this.air) {
          p.x += (vx * p.s + Math.sin(t * 0.03 + p.p) * 0.5) / cw
          p.y += (vy * p.s) / ch
          wrap(p)
          const r = (w === 'blizzard' ? 2.6 : 2) * p.s
          if (w === 'sand') c.rect(p.x * cw, p.y * ch, 26 * p.s, 1.6)
          else {
            c.moveTo(p.x * cw + r, p.y * ch)
            c.arc(p.x * cw, p.y * ch, r, 0, TAU)
          }
        }
        c.fill()
        if (w === 'ash') {
          c.globalCompositeOperation = 'lighter'
          const g = glowSprite('#ff8a2a')
          for (let i = 0; i < this.air.length; i += 3) {
            const p = this.air[i]
            c.globalAlpha = 0.5 + 0.4 * Math.sin(t * 0.1 + p.p)
            c.drawImage(g, p.x * cw - 8, (1 - p.y) * ch - 8, 16, 16)
          }
        }
        break
      }
      case 'flurry': {
        const cols = this.biome.id === 'sakura' ? ['#ffc2dc', '#ff9cc6'] : ['#f0a03a', '#d9582b']
        for (let k = 0; k < 2; k++) {
          c.fillStyle = cols[k]
          c.globalAlpha = 0.85
          c.beginPath()
          for (let i = k; i < this.air.length; i += 2) {
            const p = this.air[i]
            p.x += (1.2 * p.s + wind * 0.3 + Math.sin(t * 0.02 + p.p) * 0.6) / cw
            p.y += (0.9 * p.s) / ch
            wrap(p)
            const x = p.x * cw
            const y = p.y * ch
            const a = t * 0.04 + p.p
            c.moveTo(x + Math.cos(a) * 5 * p.s, y + Math.sin(a) * 5 * p.s)
            c.ellipse(x, y, 5 * p.s, 0.8 + Math.abs(Math.sin(a * 1.3)) * 2.6 * p.s, a, 0, TAU)
          }
          c.fill()
        }
        break
      }
      case 'rays': {
        // Dust glinting in the light.
        c.globalCompositeOperation = 'lighter'
        const g = glowSprite(this.biome.glow)
        for (const p of this.air) {
          p.x += (0.2 + Math.sin(t * 0.01 + p.p) * 0.2) / cw
          p.y += (-0.15 * p.s) / ch
          wrap(p)
          c.globalAlpha = 0.25 + 0.25 * Math.sin(t * 0.05 + p.p)
          const r = 4 * p.s
          c.drawImage(g, p.x * cw - r, p.y * ch - r, r * 2, r * 2)
        }
        break
      }
      case 'clear':
      case 'mist':
      case 'meteors':
        break
      default: {
        const never: never = this.weather
        void never
      }
    }
    c.restore()
  }
}

/** A fan of soft sunbeams around the center of the image. */
export function rayFan(color: string) {
  const tint = mix(color, '#ffd890', 0.6)
  const ray = raySprite(tint)
  const [cv, g] = canvas(512, 512)
  g.translate(256, 256)
  const core = g.createRadialGradient(0, 0, 0, 0, 0, 150)
  core.addColorStop(0, rgba(tint, 0.6))
  core.addColorStop(1, rgba(tint, 0))
  g.fillStyle = core
  g.fillRect(-150, -150, 300, 300)
  const r = new Rng(5)
  for (let i = 0; i < 18; i++) {
    g.rotate(TAU / 18 + r.range(-0.05, 0.05))
    const w = r.range(24, 70)
    g.globalAlpha = r.range(0.45, 1)
    g.drawImage(ray, -w / 2, 0, w, r.range(170, 256))
  }
  release(ray)
  return cv
}

function raySprite(color: string) {
  const [cv, g] = canvas(64, 256)
  const across = g.createLinearGradient(0, 0, 64, 0)
  across.addColorStop(0, rgba(color, 0))
  across.addColorStop(0.5, rgba(color, 1))
  across.addColorStop(1, rgba(color, 0))
  g.fillStyle = across
  g.fillRect(0, 0, 64, 256)
  g.globalCompositeOperation = 'destination-in'
  const along = g.createLinearGradient(0, 0, 0, 256)
  along.addColorStop(0, 'rgba(0,0,0,0)')
  along.addColorStop(0.12, 'rgba(0,0,0,1)')
  along.addColorStop(0.6, 'rgba(0,0,0,0.5)')
  along.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = along
  g.fillRect(0, 0, 64, 256)
  return cv
}

function fogSprite(color: string) {
  const [cv, g] = canvas(256, 80)
  const r = new Rng(11)
  for (let i = 0; i < 14; i++) {
    const x = r.range(60, 196)
    const y = r.range(32, 50)
    const s = r.range(18, 28)
    g.save()
    g.translate(x, y)
    g.scale(2.2, 1)
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, s)
    grad.addColorStop(0, rgba(color, 0.5))
    grad.addColorStop(1, rgba(color, 0))
    g.fillStyle = grad
    g.fillRect(-s, -s, s * 2, s * 2)
    g.restore()
  }
  return cv
}
