import type { GameState } from '../../shared/game'
import { dirOf } from '../../shared/math'
import type { BeamStyle, BlastStyle, Entity, FieldKind, ShotSim, SimEvent } from '../../shared/sim'
import { EMPTY, H, W } from '../../shared/terrain'
import { weapon, type WeaponDef } from '../../shared/weapons'
import { categoryOf, isTracer, type Category } from '../armory'
import { canvas, fbmTile, mix, rgb, rgba, sample, type Biome } from './biome'
import { SoftLayer } from './cache'
import type { Layers } from './layers'
import { ANCHORED, drawShape } from './shapes'

type PKind = 'spark' | 'smoke' | 'clod' | 'shard' | 'ember' | 'fire' | 'glint' | 'drop' | 'splash' | 'bubble' | 'rubble'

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
}

interface Blast {
  x: number
  y: number
  r: number
  life: number
  max: number
  color: string
  style: BlastStyle | 'muzzle' | 'ring'
  angle: number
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

const rnd = (a: number, b: number) => a + Math.random() * (b - a)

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

/** Noise-eroded puff sprite used for smoke, dust, and fire billows. */
function puffSprite(seed: number, light: [number, number, number], dark: [number, number, number], soft = 1) {
  const N = 64
  const [img, c] = canvas(N, N)
  const im = c.createImageData(N, N)
  const t = fbmTile(5, 8, 4)
  const ox = seed * 57
  const oy = seed * 91
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = (x - N / 2) / (N / 2)
      const dy = (y - N / 2) / (N / 2)
      const n = sample(t, x * 1.5 + ox | 0, y * 1.5 + oy | 0)
      const d = Math.sqrt(dx * dx + dy * dy)
      const e = Math.min(1, Math.max(0, (0.95 - d - (0.5 - n) * 0.7) * 1.8 * soft))
      const a = e * e * (3 - 2 * e) * Math.min(1, Math.max(0, (1 - d) * 4))
      const lit = Math.min(1, Math.max(0, 0.55 - (dx * 0.5 + dy * 0.8) * 0.6 + (sample(t, x * 2 + ox + 6, y * 2 + oy + 8) - n) * 4))
      const o = (y * N + x) * 4
      im.data[o] = dark[0] + (light[0] - dark[0]) * lit
      im.data[o + 1] = dark[1] + (light[1] - dark[1]) * lit
      im.data[o + 2] = dark[2] + (light[2] - dark[2]) * lit
      im.data[o + 3] = a * 255
    }
  }
  c.putImageData(im, 0, 0)
  return img
}
const FIREWORKS = new Set(['chain', 'crazyivan', 'pineapple', 'spider', 'firecracker', 'scatter'])
const BURROW = new Set(['groundhog', 'worm', 'homingworm', 'piledriver'])

function glowSprite(color: string) {
  const [img, c] = canvas(64, 64)
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,0.95)')
  g.addColorStop(0.12, rgba(color, 0.85))
  g.addColorStop(0.45, rgba(color, 0.3))
  g.addColorStop(1, rgba(color, 0))
  c.fillStyle = g
  c.fillRect(0, 0, 64, 64)
  return img
}

export class Fx {
  private ps: P[] = []
  private free: P[] = []
  private soft = new SoftLayer()
  private light = new SoftLayer()
  private gather = this.soft
  private layers: Layers | null = null

  /** Hands large additive light to layers the browser composites. */
  attach(layers: Layers | null) {
    this.layers = layers
    if (layers) this.light.host(layers.light, layers.lightCtx)
  }
  /** Device pixels per CSS pixel, which sets how finely large soft sprites are gathered. */
  dpr = 1
  private blasts: Blast[] = []
  private beams: Beam[] = []
  private popups: Popup[] = []
  private webs: { x: number; y: number; r: number; life: number }[] = []
  private embers: { x: number; y: number; life: number; max: number }[] = []
  private glows = new Map<string, HTMLCanvasElement>()
  private smokes = [0, 1, 2].map((i) => puffSprite(i, [214, 206, 200], [46, 44, 52]))
  private dust: HTMLCanvasElement[] = []
  private fires = new Map<string, HTMLCanvasElement[]>()
  private fields: Field[] = []
  /** Screen flash intensity from very large blasts. */
  flash = 0
  flashColor = '#ffd9a0'
  private def: WeaponDef | null = null
  private cat: Category = 'Explosive'
  private trails = new Map<Entity, number[]>()
  private tracerPaths: number[][] = []
  private tracerOwner = -1
  private tracerMap = new Map<Entity, number[]>()
  private seen = new WeakSet<Entity>()
  private sniperPath: number[] = []
  private state: GameState | null = null
  private biome!: Biome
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
    const d = biome.dirt
    this.dust = [3, 4].map((i) => puffSprite(i, [Math.min(255, d[0] + 70), Math.min(255, d[1] + 60), Math.min(255, d[2] + 50)], [d[0] * 0.45, d[1] * 0.45, d[2] * 0.45]))
    this.trails.clear()
    this.tracerPaths = []
    this.tracerOwner = -1
  }

  bind(state: GameState) {
    this.state = state
  }

  glow(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, a = 1) {
    let s = this.glows.get(color)
    if (!s) {
      s = glowSprite(color)
      this.glows.set(color, s)
    }
    const alpha = Math.max(0, Math.min(1, a))
    c.globalAlpha = alpha
    if (this.gather.min !== Infinity && this.gather.add(s, x, y, r, alpha)) return
    c.drawImage(s, x - r, y - r, r * 2, r * 2)
  }

  dispose() {
    this.soft.dispose()
    this.light.dispose()
  }

  private fireSprite(color: string, i: number) {
    let set = this.fires.get(color)
    if (!set) {
      const n = parseInt(color.slice(1), 16)
      const c0: [number, number, number] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
      const hot: [number, number, number] = [255, Math.min(255, c0[1] + 120), Math.min(255, c0[2] + 90)]
      set = [puffSprite(7, hot, c0, 0.9), puffSprite(8, hot, c0, 0.9)]
      this.fires.set(color, set)
    }
    return set[i & 1]
  }

  private add(kind: PKind, x: number, y: number, vx: number, vy: number, life: number, size: number, color: string, g = 0.1, drag = 0.98, grow = 0) {
    if (this.ps.length > 1800) return
    const p = this.free.pop()
    if (!p) {
      this.ps.push({ x, y, vx, vy, life, max: life, size, color, g, drag, kind, grow, rot: rnd(0, 6.28) })
      return
    }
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
    this.ps.push(p)
  }

  puff(x: number, y: number, size = 6, life = 60, vx = rnd(-0.4, 0.4), vy = rnd(-0.7, -0.2)) {
    this.add('smoke', x, y, vx, vy, life, size, '#888', -0.004, 0.96, size * 0.018)
  }

  clod(x: number, y: number, power = 2) {
    const b = this.biome
    const col = rgb(Math.random() < 0.5 ? b.soil[0] : b.dirt)
    this.add('clod', x, y, rnd(-power, power), rnd(-power * 1.6, -0.5), rnd(30, 55), rnd(1, 2.6), col, 0.14, 0.99)
  }

  blast(x: number, y: number, r: number, color: string, style: Blast['style'], life = 26, angle = 0) {
    if (this.blasts.length > 60) this.blasts.shift()
    this.blasts.push({ x, y, r, color, style, life, max: life, angle })
  }

  handle(events: SimEvent[]) {
    if (!this.biome) return
    for (const e of events) {
      if ('x' in e && !Number.isFinite(e.x + e.y)) continue
      if ('r' in e && !(e.r >= 0 && Number.isFinite(e.r))) continue
      switch (e.type) {
        case 'fire': {
          this.def = weapon(e.weapon)
          this.owner = e.tank
          this.cat = categoryOf(this.def)
          this.recoil[e.tank] = 1
          this.trails.clear()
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
          const muzzleCol = this.cat === 'Energy' ? this.def.color : '#ffb347'
          this.blast(x, y, 16, muzzleCol, 'muzzle', 11, Math.atan2(d.y, d.x))
          this.blast(x + d.x * 4, y + d.y * 4, 10, '#e8e4dc', 'ring', 34, Math.atan2(d.y, d.x))
          for (let i = 0; i < 7; i++) this.puff(x, y, rnd(3, 5), rnd(40, 70), d.x * rnd(0.5, 1.8) + rnd(-0.4, 0.4), d.y * rnd(0.5, 1.8) + rnd(-0.4, 0.4))
          for (let i = 0; i < 8; i++) this.add('spark', x, y, d.x * rnd(2, 5) + rnd(-1, 1), d.y * rnd(2, 5) + rnd(-1, 1), rnd(8, 16), 1.2, '#ffd27a', 0.05, 0.9)
          this.shake = Math.max(this.shake, 1.5)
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
          break
        }
        case 'beam': {
          const max = e.style === 'dirt' ? 36 : e.style === 'zap' ? 30 : e.style === 'laser' ? 18 : 26
          if (this.beams.length > 40) this.beams.shift()
          this.beams.push({ ...e, life: max, max, path: e.style === 'sniper' ? this.sniperPath.slice() : [] })
          if (e.style === 'dirt') {
            for (let i = 0; i < 50; i++) {
              const f = Math.random()
              this.clod(e.x0 + (e.x1 - e.x0) * f, e.y0 + (e.y1 - e.y0) * f, 2.5)
            }
            this.shake = Math.max(this.shake, 3)
          }
          if (e.style === 'zap') {
            this.blast(e.x1, e.y1, 18, e.color, 'electric', 20)
            this.shake = Math.max(this.shake, 3)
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
          for (let i = 0; i < 4; i++) this.add('smoke', e.x + rnd(-e.r, e.r) * 0.4, e.y, rnd(-0.6, 0.6), rnd(-0.5, 0), 50, 7, rgb(this.biome.dirt), 0, 0.95, 0.15)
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
    const n = Math.min(18, 8 + Math.floor(r / 2))
    const hue = [color, '#fff3c4', '#ffd166', color]
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd(-0.1, 0.1)
      const s = rnd(1.5, 2.5) + r * 0.08
      this.add('spark', x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(22, 40), 1.4, hue[i % 4], 0.05, 0.93)
    }
    for (let i = 0; i < 5; i++) this.add('glint', x + rnd(-r, r), y + rnd(-r, r), 0, 0, rnd(15, 30), 2.5, '#ffffff', 0)
  }

  explode(x: number, y: number, r: number, color: string, style: BlastStyle) {
    const kind = this.def?.kind ?? 'shell'
    const R = Math.max(6, r)
    const pack = kind === 'pack'
    const main = style === 'ice' ? '#bfeaff' : style === 'electric' ? (pack ? mix('#8fd0ff', color, 0.5) : '#8fd0ff') : style === 'dirt' ? '#d6a46b' : style === 'fire' || style === 'nuke' ? (pack ? mix('#ff9a3c', color, 0.3) : '#ff9a3c') : style === 'acid' ? '#8dff3a' : style === 'water' ? '#4fb8ff' : color
    const busy = this.ps.length > 900 ? 0.35 : this.ps.length > 500 ? 0.6 : 1
    const count = (n: number) => Math.max(1, Math.round(n * busy))
    this.blast(x, y, R, main, style, style === 'tiny' ? 16 : style === 'nuke' ? 70 : 30 + Math.min(24, r / 3))
    if (FIREWORKS.has(kind) && style !== 'dirt') this.fireworks(x, y, R, this.def!.color)
    if (r >= 70 && style !== 'dirt' && style !== 'water') {
      this.flash = Math.max(this.flash, Math.min(0.55, r / 180))
      this.flashColor = style === 'nuke' ? '#fff4dc' : main
    }
    if (style === 'firework') {
      this.fireworks(x, y, R, color)
      for (let i = 0; i < count(8); i++) this.add('glint', x + rnd(-R, R) * 1.4, y + rnd(-R, R) * 1.4, 0, 0.2, rnd(20, 50), 3, color, 0.01)
      for (let i = 0; i < count(2); i++) this.puff(x, y, R * 0.3 + 3, 60)
      for (let i = 0; i < count(4); i++) this.clod(x, y, 1.5 + r / 20)
    } else if (style === 'acid') {
      for (let i = 0; i < count(10); i++) this.add('splash', x, y, rnd(-2.5, 2.5), rnd(-3.5, -0.5), rnd(25, 45), rnd(1, 2), '#a3ff5a', 0.12)
      for (let i = 0; i < count(6); i++) this.add('bubble', x + rnd(-R, R) * 0.5, y + rnd(-R, R) * 0.3, rnd(-0.3, 0.3), rnd(-1, -0.4), rnd(30, 60), rnd(1.5, 3.5), '#c8ff8a', -0.01)
    } else if (style === 'water') {
      for (let i = 0; i < count(Math.min(24, 6 + r / 2)); i++) this.add('splash', x + rnd(-R, R) * 0.3, y, rnd(-2.2, 2.2), rnd(-4, -1), rnd(25, 50), rnd(0.8, 1.8), '#bfe6ff', 0.14)
    } else if (style === 'nuke') {
      for (let i = 0; i < count(26); i++) {
        const a = rnd(0, 6.28)
        this.add('fire', x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.2, Math.cos(a) * 1.6, Math.sin(a) * 0.8 - 1.2, rnd(30, 60), r * rnd(0.25, 0.45), '#ff7a2a', -0.02, 0.94, 0.25)
      }
      for (let i = 0; i < count(22); i++) this.puff(x + rnd(-0.3, 0.3) * r, y - (i / 22) * r * 0.9, r * rnd(0.2, 0.4), rnd(110, 180), rnd(-0.8, 0.8), rnd(-1.4, -0.5))
      for (let i = 0; i < count(12); i++) this.add('smoke', x, y - r, rnd(-2.2, 2.2), rnd(-0.6, 0.2), rnd(100, 160), r * 0.3, '#888', -0.005, 0.96, 0.15)
      for (let i = 0; i < count(40); i++) {
        const a = rnd(0, 6.28)
        this.add('spark', x, y, Math.cos(a) * rnd(3, 8), Math.sin(a) * rnd(3, 8), rnd(20, 40), 1.5, '#ffd27a', 0.06, 0.95)
      }
      for (let i = 0; i < count(30); i++) this.clod(x + rnd(-r, r) * 0.5, y, 6)
      for (let i = 0; i < count(10); i++) this.add('rubble', x, y, rnd(-4, 4), rnd(-6, -2), 90, rnd(2, 4), rgb(this.biome.rock), 0.16, 0.995)
      this.scorch(x, y, r)
      this.shake = 10
    } else if (style === 'ice') {
      for (let i = 0; i < count(10); i++) this.add('shard', x, y, rnd(-2.5, 2.5), rnd(-3, 0.5), rnd(20, 35), rnd(1.5, 3), '#dff6ff', 0.1)
      this.add('glint', x, y, 0, 0, 18, 5, '#ffffff', 0)
    } else if (style === 'electric') {
      for (let i = 0; i < count(16); i++) {
        const a = rnd(0, 6.28)
        this.add('spark', x, y, Math.cos(a) * 3.5, Math.sin(a) * 3.5, rnd(10, 20), 1.2, i % 2 ? '#bfe4ff' : main, 0.02, 0.9)
      }
    } else if (style === 'dirt') {
      for (let i = 0; i < count(Math.min(70, 10 + r)); i++) this.clod(x + rnd(-r, r) * 0.6, y + rnd(-r, r) * 0.3, 2 + r / 20)
      for (let i = 0; i < count(Math.min(16, 3 + r / 5)); i++) this.add('smoke', x + rnd(-r, r) * 0.7, y + rnd(-r, r) * 0.4, rnd(-1, 1), rnd(-1, 0), rnd(70, 110), Math.min(22, 5 + r * 0.25), rgb(this.biome.dirt), -0.003, 0.95, 0.25)
    } else {
      const n = count(Math.min(36, 6 + Math.floor(r / 1.6)))
      const fireCol = style === 'plasma' ? color : main
      for (let i = 0; i < n; i++) {
        const a = rnd(0, Math.PI * 2)
        const s = rnd(0.5, 1.5 + r / 10)
        this.add('spark', x, y, Math.cos(a) * s, Math.sin(a) * s - 1, rnd(15, 35), rnd(0.8, 1.6), style === 'plasma' ? color : '#ffc35a', 0.08, 0.95)
      }
      if (style !== 'tiny') {
        const fires = count(Math.min(16, 4 + Math.floor(r / 4)))
        for (let i = 0; i < fires; i++) {
          const a = rnd(0, 6.28)
          const d = rnd(0, r * 0.5)
          this.add('fire', x + Math.cos(a) * d, y + Math.sin(a) * d, Math.cos(a) * (0.6 + r * 0.02), Math.sin(a) * (0.6 + r * 0.02) - 0.4, rnd(18, 36), r * rnd(0.3, 0.5), fireCol, -0.012, 0.92, 0.18)
        }
        const smokes = count(Math.min(14, 4 + Math.floor(r / 4)))
        for (let i = 0; i < smokes; i++) this.puff(x + rnd(-r, r) * 0.5, y + rnd(-r, r) * 0.4, r * rnd(0.25, 0.45) + 3, rnd(70, 120), rnd(-0.8, 0.8), rnd(-1, -0.2))
        for (let i = 0; i < Math.min(14, r / 3) * busy; i++) this.add('ember', x, y, rnd(-2.5, 2.5), rnd(-3.5, -0.5), rnd(50, 100), rnd(0.8, 1.5), style === 'plasma' ? color : '#ffb04a', 0.04, 0.97)
        // Low dust that rolls out along the ground.
        for (let i = 0; i < count(6); i++) {
          const side = i % 2 ? 1 : -1
          this.add('smoke', x + side * r * 0.4, y + r * 0.2, side * rnd(1.2, 2.6), rnd(-0.4, 0), rnd(50, 80), r * 0.22 + 3, rgb(this.biome.dirt), -0.002, 0.94, 0.12)
        }
        if (r >= 16) for (let i = 0; i < count(Math.min(7, r / 6)); i++) this.add('rubble', x, y - 4, rnd(-2.8, 2.8), rnd(-5, -2), rnd(60, 100), rnd(1.4, 3), rgb(this.biome.rock), 0.16, 0.995)
      }
      const clods = count(BURROW.has(kind) || this.cat === 'Burrowing' ? 26 : Math.min(22, 4 + r / 2.5))
      for (let i = 0; i < clods; i++) this.clod(x + rnd(-r, r) * 0.4, y, 1.5 + r / 14)
      if (style !== 'tiny') this.scorch(x, y, r)
    }
    this.shake = Math.min(9, this.shake + r / 12)
  }

  private scorch(x: number, y: number, r: number) {
    const st = this.state
    if (!st) return
    const n = Math.min(16, 4 + r / 3)
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2)
      const ex = x + Math.cos(a) * (r + 1.5)
      const ey = y + Math.sin(a) * (r + 1.5)
      if (ex < 0 || ex >= W || ey < 0 || ey >= H) continue
      if (st.terrain.data[Math.floor(ey) * W + Math.floor(ex)] === EMPTY) continue
      const life = rnd(120, 260)
      this.embers.push({ x: ex, y: ey, life, max: life })
    }
    if (this.embers.length > 200) this.embers.splice(0, this.embers.length - 200)
  }

  /** Per-frame observation of live projectiles. */
  observe(sim: ShotSim) {
    this.owner = sim.owner
    this.def = sim.def
    this.cat = categoryOf(sim.def)
    const st = sim.state
    const kind = sim.def.kind
    for (const e of sim.entities) {
      if (!this.seen.has(e)) {
        this.seen.add(e)
        if (e.look === 'ice' && kind !== 'pack' && sim.entities.indexOf(e) === sim.entities.findIndex((q) => q.look === 'ice')) {
          this.blast(e.x, e.y, 26, '#bfeaff', 'ice', 30)
          for (let i = 0; i < 24; i++) this.add('shard', e.x, e.y, rnd(-3, 3), rnd(-3, 1), rnd(25, 45), rnd(1.5, 3.5), '#dff6ff', 0.08)
          for (let i = 0; i < 8; i++) this.add('glint', e.x + rnd(-20, 20), e.y + rnd(-20, 20), 0, 0, rnd(20, 40), 4, '#ffffff', 0)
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
      const keep = crowd ? 10 : this.cat === 'Precision' ? 60 : this.cat === 'Energy' ? 30 : e.look === 'spark' || e.look === 'bullet' ? 16 : 44
      if (tr.length > keep) tr.splice(0, tr.length - keep)

      if (e.shape && (ANCHORED.has(e.shape) || (e.vx === 0 && e.vy === 0))) continue
      if (crowd && (e.shape === 'bead' || this.time % 3)) continue
      switch (e.look) {
        case 'missile':
          if (this.time % 2 === 0) this.puff(e.x - e.vx, e.y - e.vy, 2.5, 40, rnd(-0.2, 0.2), rnd(-0.2, 0.2))
          break
        case 'worm': {
          const under = st.terrain.solid(e.x + e.vx * 2.5, e.y + e.vy * 2.5) || st.terrain.solid(e.x - e.vy * 2, e.y + e.vx * 2)
          if (under && e.age > 5) {
            if (this.time % 2 === 0) this.clod(e.x, e.y, 1.6)
            const top = st.terrain.surface(e.x)
            if (this.time % 3 === 0 && e.y - top < 120) {
              this.clod(e.x + rnd(-6, 6), top - 1, 1.4)
              if (this.time % 9 === 0) this.add('smoke', e.x, top - 2, rnd(-0.3, 0.3), -0.3, 40, 5, rgb(this.biome.dirt), 0, 0.95, 0.12)
            }
            this.shake = Math.max(this.shake, 0.8)
          }
          break
        }
        case 'fire':
          if (Math.random() < 0.12) this.add('ember', e.x, e.y - 4, rnd(-0.4, 0.4), rnd(-1.2, -0.4), rnd(25, 45), 1, '#ffb04a', -0.01)
          if (Math.random() < 0.05) this.add('drop', e.x, e.y, rnd(-0.5, 0.5), 0.2, 20, 1.6, '#ff8a2a', 0.12)
          if (Math.random() < 0.03) this.puff(e.x, e.y - 8, 4, 60)
          break
        case 'ice':
          if (Math.random() < 0.02) this.add('glint', e.x, e.y, 0, 0, 14, 3, '#ffffff', 0)
          break
        case 'roller':
          if (e.vy === 0 && this.time % 4 === 0) this.add('smoke', e.x, e.y, -e.vx * 0.1, -0.2, 30, 3, rgb(this.biome.dirt), 0, 0.95, 0.1)
          break
        case 'bomb':
          if (this.time % 3 === 0) this.puff(e.x, e.y, 2, 30, 0, 0)
          break
        case 'shell':
          if (this.time % 3 === 0) this.add('smoke', e.x, e.y, -e.vx * 0.05, -e.vy * 0.05, 36, 2.2, '#888', -0.002, 0.95, 0.08)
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
  }

  drawEmbers(c: CanvasRenderingContext2D, state: GameState) {
    if (!this.embers.length) return
    c.save()
    c.globalCompositeOperation = 'lighter'
    for (const m of this.embers) {
      m.life--
      if (!state.terrain.solid(m.x, m.y)) m.life = 0
      const t = m.life / m.max
      const fl = 0.7 + Math.sin(this.time * 0.2 + m.x) * 0.3
      this.glow(c, m.x, m.y, 3 + t * 3, t > 0.5 ? '#ff8a2a' : '#ff4a1a', t * fl)
    }
    c.restore()
    prune(this.embers)
  }

  drawTracerPaths(c: CanvasRenderingContext2D, state: GameState, live: boolean) {
    if (!this.tracerPaths.length) return
    if (!live && (state.turn !== this.tracerOwner || !state.tanks[state.turn].hints.length)) return
    c.save()
    c.fillStyle = 'rgba(103,232,249,0.55)'
    for (const p of this.tracerPaths) {
      for (let i = 0; i < p.length; i += 2) {
        c.beginPath()
        c.arc(p[i], p[i + 1], 1.1, 0, Math.PI * 2)
        c.fill()
      }
    }
    c.restore()
  }

  drawEntities(c: CanvasRenderingContext2D, sim: ShotSim, zoom: number) {
    const k = Math.max(1, Math.min(1.6, 0.9 / zoom))
    c.save()
    c.lineCap = 'round'
    c.lineJoin = 'round'
    for (const e of sim.entities) {
      if (e.hidden) continue
      const tr = this.trails.get(e)
      if (tr && tr.length > 4 && e.look !== 'fire' && e.look !== 'ice' && e.look !== 'worm' && !(e.shape && (ANCHORED.has(e.shape) || e.shape === 'hammer' || e.shape === 'turret'))) this.trail(c, e, tr, k)
    }
    for (const e of sim.entities) if (!e.hidden) this.entity(c, e, k)
    c.restore()
  }

  private glowFn = (c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, a?: number) => this.glow(c, x, y, r, color, a)

  private trail(c: CanvasRenderingContext2D, e: Entity, tr: number[], k: number) {
    const n = tr.length / 2
    const color = e.color
    const width = (Math.min(e.size, 8) * 1.1 + 1) * k
    const cat = this.cat
    c.globalCompositeOperation = cat === 'Terrain' ? 'source-over' : 'lighter'
    for (let i = 1; i < n; i++) {
      const t = i / n
      if (cat === 'Precision' && e.look === 'tracer' && i % 2) continue
      c.strokeStyle = rgba(color, (cat === 'Terrain' ? 0.5 : 0.7) * t)
      c.lineWidth = Math.max(0.3, width * t * (cat === 'Precision' ? 0.6 : 1))
      c.beginPath()
      c.moveTo(tr[i * 2 - 2], tr[i * 2 - 1])
      c.lineTo(tr[i * 2], tr[i * 2 + 1])
      c.stroke()
      if (cat === 'Explosive' || cat === 'Homing' || cat === 'Energy') {
        c.strokeStyle = `rgba(255,250,230,${0.6 * t * t})`
        c.lineWidth = Math.max(0.2, width * 0.35 * t)
        c.stroke()
      }
    }
    if (cat === 'Spread' && this.time % 3 === 0) this.add('spark', e.x, e.y, rnd(-0.3, 0.3), rnd(-0.3, 0.3), 14, 0.9, color, 0.02)
    if (cat === 'Burrowing' && this.time % 4 === 0) this.add('clod', e.x, e.y, 0, 0, 14, 1, color, 0.05)
    if (cat === 'Energy' && this.time % 4 === 0) this.add('glint', e.x, e.y, 0, 0, 12, 2, color, 0)
    if (cat === 'Elemental' && this.time % 5 === 0) this.add('bubble', e.x, e.y, rnd(-0.3, 0.3), -0.2, 18, 1.2, color, 0)
    c.globalCompositeOperation = 'source-over'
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
        const f = 0.8 + Math.sin(this.time * 0.4 + e.x) * 0.2 + Math.random() * 0.15
        c.globalCompositeOperation = 'lighter'
        this.glow(c, 0, -3, 14 * f * k, '#ff6a1a', 0.55)
        c.globalAlpha = 1
        c.fillStyle = 'rgba(255,120,30,0.75)'
        c.beginPath()
        c.ellipse(0, 0, 6 * k, 2 * k, 0, 0, Math.PI * 2)
        c.fill()
        const h = 9 * f * k
        const g = c.createLinearGradient(0, 0, 0, -h)
        g.addColorStop(0, 'rgba(255,240,170,0.95)')
        g.addColorStop(0.5, 'rgba(255,140,40,0.8)')
        g.addColorStop(1, 'rgba(255,60,20,0)')
        c.fillStyle = g
        c.beginPath()
        c.moveTo(-3.5 * k, 0)
        c.quadraticCurveTo(-3 * k, -h * 0.6, Math.sin(this.time * 0.3 + e.x) * 1.5, -h)
        c.quadraticCurveTo(3 * k, -h * 0.6, 3.5 * k, 0)
        c.fill()
        break
      }
      case 'ice': {
        c.rotate(e.age * 0.15 + e.x)
        const r = 2.6 * k
        c.fillStyle = '#e6f7ff'
        c.beginPath()
        c.moveTo(0, -r)
        c.lineTo(r * 0.8, 0)
        c.lineTo(0, r)
        c.lineTo(-r * 0.8, 0)
        c.closePath()
        c.fill()
        c.fillStyle = '#8ccff0'
        c.beginPath()
        c.moveTo(0, -r)
        c.lineTo(r * 0.8, 0)
        c.lineTo(0, r)
        c.closePath()
        c.fill()
        break
      }
      case 'missile': {
        c.rotate(a)
        c.globalCompositeOperation = 'lighter'
        this.glow(c, -s * 2.2, 0, s * 2.4, '#ffa040', 0.9)
        c.globalCompositeOperation = 'source-over'
        c.globalAlpha = 1
        c.fillStyle = '#e8edf5'
        c.beginPath()
        c.moveTo(s * 2.4, 0)
        c.lineTo(s * 1.2, -s * 0.6)
        c.lineTo(-s * 1.8, -s * 0.6)
        c.lineTo(-s * 1.8, s * 0.6)
        c.lineTo(s * 1.2, s * 0.6)
        c.closePath()
        c.fill()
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
        this.glow(c, 0, 0, s * 4, e.color === '#f8fafc' ? '#bfe8ff' : e.color, 0.9)
        c.globalAlpha = 1
        c.fillStyle = '#ffffff'
        const L = this.def?.kind === 'sniper' ? 14 : 5
        c.fillRect(-L * k, -0.7 * k, L * k, 1.4 * k)
        if (this.def?.kind === 'sniper') {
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
        this.glow(c, 0, 0, s * 5, e.color, 0.9)
        c.globalAlpha = 1
        c.strokeStyle = '#d8eeff'
        c.lineWidth = 0.9
        c.beginPath()
        for (let i = 0; i < 4; i++) {
          const t = rnd(0, 6.28)
          c.moveTo(0, 0)
          c.lineTo(Math.cos(t) * s * 1.6 + rnd(-2, 2), Math.sin(t) * s * 1.6 + rnd(-2, 2))
          c.lineTo(Math.cos(t) * s * 3, Math.sin(t) * s * 3)
        }
        c.stroke()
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
        this.glow(c, -s, 0, s * 3, e.color, 0.6)
        c.globalCompositeOperation = 'source-over'
        c.globalAlpha = 1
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
        this.glow(c, 0, 0, s * 4.4, e.color, 0.85)
        c.rotate(a)
        this.glow(c, -s * 1.6, 0, s * 2.4, '#ffb050', 0.9)
        c.globalCompositeOperation = 'source-over'
        c.globalAlpha = 1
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
    c.save()
    for (const w of this.webs) {
      w.life--
      const grow = Math.min(1, (60 - w.life) / 10)
      c.globalAlpha = Math.min(1, w.life / 30)
      c.strokeStyle = 'rgba(255,255,255,0.85)'
      c.lineWidth = 0.8
      c.beginPath()
      const R = w.r * grow
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2
        c.moveTo(w.x, w.y)
        c.lineTo(w.x + Math.cos(a) * R, w.y + Math.sin(a) * R)
      }
      for (let ring = 1; ring <= 4; ring++) {
        const rr = (R * ring) / 4
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * Math.PI * 2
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
    this.flash *= 0.88
    if (this.flash < 0.01) this.flash = 0
    this.drawFields(c)

    const st = this.state
    const soft = this.soft
    // Smoke behind everything else.
    let smoke = 0
    for (const p of this.ps) if (p.kind === 'smoke' && ++smoke > 3) break
    const gather = smoke > 3
    if (gather) soft.begin(c, 'source-over', this.dpr)
    for (const p of this.ps) {
      p.life--
      p.vx *= p.drag
      p.vy = p.vy * p.drag + p.g
      p.x += p.vx + (p.kind === 'smoke' || p.kind === 'ember' ? wind * 0.08 : 0)
      p.y += p.vy
      p.size += p.grow
      p.rot += 0.15
      if (p.kind === 'smoke') {
        const t = p.life / p.max
        const grow = Math.min(1, (p.max - p.life) / 6)
        const a = Math.min(1, t * 1.5) * 0.6 * grow
        const r = p.size * 1.25
        const set = p.color === '#888' ? this.smokes : this.dust
        const img = set[(p.max | 0) % set.length]
        if (!(gather && soft.add(img, p.x, p.y, r, a))) {
          c.globalAlpha = a
          c.drawImage(img, p.x - r, p.y - r, r * 2, r * 2)
        }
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
    if (gather) soft.end(c, 'source-over')
    c.globalAlpha = 1
    for (const p of this.ps) {
      const t = p.life / p.max
      if (p.kind === 'clod') {
        c.globalAlpha = Math.min(1, t * 2)
        c.fillStyle = p.color
        c.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size)
      } else if (p.kind === 'rubble') {
        c.globalAlpha = Math.min(1, t * 3)
        c.fillStyle = p.color
        c.beginPath()
        c.arc(p.x, p.y, p.size, 0, Math.PI * 2)
        c.fill()
        c.fillStyle = 'rgba(255,255,255,0.22)'
        c.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.6, p.size * 0.7, p.size * 0.4)
      } else if (p.kind === 'splash') {
        c.globalAlpha = Math.min(1, t * 1.6)
        c.fillStyle = p.color
        c.beginPath()
        c.arc(p.x, p.y, p.size, 0, Math.PI * 2)
        c.fill()
      } else if (p.kind === 'bubble') {
        c.globalAlpha = Math.min(1, t * 1.5) * 0.8
        c.strokeStyle = p.color
        c.lineWidth = 0.8
        c.beginPath()
        c.arc(p.x + Math.sin(p.rot) * 0.8, p.y, p.size, 0, Math.PI * 2)
        c.stroke()
      } else if (p.kind === 'shard') {
        c.globalAlpha = Math.min(1, t * 1.5)
        c.save()
        c.translate(p.x, p.y)
        c.rotate(p.rot)
        c.fillStyle = p.color
        c.beginPath()
        c.moveTo(0, -p.size * 1.4)
        c.lineTo(p.size * 0.6, 0)
        c.lineTo(0, p.size * 1.4)
        c.lineTo(-p.size * 0.6, 0)
        c.fill()
        c.restore()
      }
    }
    c.globalAlpha = 1

    this.drawBeams(c)

    c.globalCompositeOperation = 'lighter'
    let fires = 0
    for (const p of this.ps) if (p.kind === 'fire') fires++
    const lit = this.blasts.length > 0 || fires > 2
    const light = this.layers ? this.light : soft
    if (lit) {
      // Rings cover what lies beneath them, so they go down before the gathered light.
      for (const b of this.blasts) if (b.style === 'ring') this.drawRing(c, b)
      light.begin(c, 'lighter', this.dpr)
      this.gather = light
    }
    for (const b of this.blasts) {
      b.life--
      const t = 1 - b.life / b.max
      const inv = 1 - t
      switch (b.style) {
        case 'muzzle': {
          this.glow(c, b.x, b.y, b.r * 2.2, b.color, inv)
          c.globalAlpha = inv
          c.save()
          c.translate(b.x, b.y)
          c.rotate(b.angle)
          c.fillStyle = '#fff4d0'
          c.beginPath()
          const L = b.r * (1.2 - t * 0.5)
          c.moveTo(0, -3)
          c.lineTo(L, 0)
          c.lineTo(0, 3)
          c.moveTo(2, 0)
          c.lineTo(L * 0.5, -6)
          c.lineTo(5, 0)
          c.lineTo(L * 0.5, 6)
          c.fill()
          c.restore()
          break
        }
        case 'ring':
        case 'dirt':
          break
        case 'water': {
          const ease = 1 - (1 - t) ** 3
          c.globalAlpha = inv * 0.6
          c.strokeStyle = '#cdeeff'
          c.lineWidth = 1.5 * inv + 0.3
          c.beginPath()
          c.ellipse(b.x, b.y, b.r * (0.4 + ease), b.r * (0.15 + ease * 0.3), 0, 0, Math.PI * 2)
          c.stroke()
          this.glow(c, b.x, b.y, b.r * 1.3, b.color, inv * 0.35)
          break
        }
        case 'fire':
        case 'ice':
        case 'electric':
        case 'plasma':
        case 'nuke':
        case 'acid':
        case 'firework':
        case 'tiny': {
          const ease = 1 - (1 - t) ** 3
          // Wide ambient light cast over the nearby terrain.
          if (b.r > 10 && b.style !== 'tiny') this.glow(c, b.x, b.y, b.r * (2.4 + ease * 1.2), b.color, inv * inv * 0.32)
          this.glow(c, b.x, b.y, b.r * (1.2 + ease * 0.7), b.color, inv * 0.7)
          if (t < 0.25) this.glow(c, b.x, b.y, b.r * (0.8 - t), '#fff2d0', 0.8 - t * 3)
          if (b.style === 'nuke') {
            this.glow(c, b.x, b.y - ease * b.r * 0.4, b.r * (1 + ease), '#ff5a1a', inv * 0.6)
            c.globalAlpha = inv * 0.5
            c.strokeStyle = '#fff1d6'
            c.lineWidth = 4 * inv + 0.5
            c.beginPath()
            c.ellipse(b.x, b.y + b.r * 0.3, b.r * (0.6 + ease * 2), b.r * (0.15 + ease * 0.3), 0, 0, Math.PI * 2)
            c.stroke()
          }
          if (b.r > 8) {
            c.globalAlpha = inv * 0.7
            c.strokeStyle = b.style === 'fire' || b.style === 'nuke' ? '#ffe2b0' : b.color
            c.lineWidth = Math.max(0.4, (b.r / 10) * inv)
            c.beginPath()
            c.arc(b.x, b.y, b.r * (0.5 + ease * 1.3), 0, Math.PI * 2)
            c.stroke()
          }
          if (b.style === 'electric') {
            c.globalAlpha = inv
            c.strokeStyle = '#e0f2ff'
            c.lineWidth = 1
            c.beginPath()
            for (let i = 0; i < 6; i++) {
              const a = rnd(0, 6.28)
              c.moveTo(b.x, b.y)
              c.lineTo(b.x + Math.cos(a) * b.r * 0.6 + rnd(-3, 3), b.y + Math.sin(a) * b.r * 0.6 + rnd(-3, 3))
              c.lineTo(b.x + Math.cos(a) * b.r * 1.2, b.y + Math.sin(a) * b.r * 1.2)
            }
            c.stroke()
          }
          break
        }
        default: {
          const never: never = b.style
          void never
        }
      }
    }
    prune(this.blasts)

    c.lineCap = 'round'
    // Many overlapping billows wash out to white unless each is dimmed.
    const fireA = 0.5 * Math.min(1, 14 / Math.max(1, fires) + 0.35)
    for (const p of this.ps) {
      const t = p.life / p.max
      switch (p.kind) {
        case 'fire': {
          const r = p.size * 1.2
          const a = Math.min(1, t * 1.2) * fireA
          const img = this.fireSprite(t > 0.75 ? '#ffb050' : p.color, p.max | 0)
          if (lit && light.add(img, p.x, p.y, r, a)) break
          c.globalAlpha = a
          c.drawImage(img, p.x - r, p.y - r, r * 2, r * 2)
          break
        }
        case 'spark':
          c.globalAlpha = t
          c.strokeStyle = p.color
          c.lineWidth = p.size
          c.beginPath()
          c.moveTo(p.x, p.y)
          c.lineTo(p.x - p.vx * 2, p.y - p.vy * 2)
          c.stroke()
          break
        case 'ember':
          this.glow(c, p.x, p.y, p.size * 3, p.color, t * (0.6 + Math.random() * 0.4))
          break
        case 'drop':
          this.glow(c, p.x, p.y, p.size * 2.5, p.color, t)
          break
        case 'glint': {
          c.globalAlpha = Math.sin(t * Math.PI)
          c.strokeStyle = p.color
          c.lineWidth = 0.8
          const s = p.size
          c.beginPath()
          c.moveTo(p.x - s, p.y)
          c.lineTo(p.x + s, p.y)
          c.moveTo(p.x, p.y - s)
          c.lineTo(p.x, p.y + s)
          c.stroke()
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
    if (lit) {
      this.gather = soft
      if (this.layers) {
        if (light.keep()) this.layers.showLight()
      } else soft.end(c, 'lighter')
    }
    prune(this.ps, this.free)
    c.restore()

    // Score callouts at a constant screen size.
    const u = 1 / zoom
    const over = this.layers?.active ? this.layers : null
    const m = over ? c.getTransform() : null
    c.save()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    for (const p of this.popups) {
      p.life--
      const age = 80 - p.life
      p.y -= 0.45
      const pop = age < 8 ? 0.6 + (age / 8) * 0.6 : age < 14 ? 1.2 - ((age - 8) / 6) * 0.2 : 1
      const size = (16 + Math.min(10, Math.abs(p.points) / 8)) * u * pop
      const s = `${p.points > 0 ? '+' : ''}${p.points}`
      let g = c
      if (over && m) {
        const hw = (size * 0.5 * s.length + 4 * u) * m.a
        const hh = (size + 4 * u) * m.a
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
      g.font = `800 ${size * 1.15}px "Russo One", "Outfit", system-ui, sans-serif`
      g.lineJoin = 'round'
      g.lineWidth = 4 * u
      g.strokeStyle = 'rgba(10,14,24,0.9)'
      g.strokeText(s, p.x, p.y)
      g.fillStyle = p.points > 0 ? '#7dffa8' : '#ff6b6b'
      g.fillText(s, p.x, p.y)
    }
    prune(this.popups)
    c.restore()
  }

  private drawRing(c: CanvasRenderingContext2D, b: Blast) {
    const t = 1 - (b.life - 1) / b.max
    const inv = 1 - t
    c.save()
    c.globalCompositeOperation = 'source-over'
    c.globalAlpha = inv * 0.45
    c.translate(b.x + Math.cos(b.angle) * t * 14, b.y + Math.sin(b.angle) * t * 14)
    c.rotate(b.angle)
    c.strokeStyle = b.color
    c.lineWidth = 2.5 * inv + 0.5
    c.beginPath()
    c.ellipse(0, 0, 2 + t * 3, 4 + t * b.r, 0, 0, Math.PI * 2)
    c.stroke()
    c.restore()
  }

  private drawFields(c: CanvasRenderingContext2D) {
    c.lineCap = 'round'
    for (const f of this.fields) {
      f.life--
      const age = f.max - f.life
      const t = age / f.max
      const fade = Math.min(1, age / 8, f.life / 14)
      const R = f.r
      switch (f.kind) {
        case 'nova': {
          const ease = 1 - (1 - t) ** 3
          c.globalCompositeOperation = 'lighter'
          c.globalAlpha = (1 - t) * 0.7
          c.strokeStyle = f.color
          c.lineWidth = 6 * (1 - t) + 0.5
          c.beginPath()
          c.arc(f.x, f.y, R * (0.2 + ease * 0.9), 0, Math.PI * 2)
          c.stroke()
          c.lineWidth = 1.5
          c.beginPath()
          c.arc(f.x, f.y, R * ease * 0.7, 0, Math.PI * 2)
          c.stroke()
          c.globalCompositeOperation = 'source-over'
          break
        }
        case 'vortex': {
          c.globalCompositeOperation = 'lighter'
          this.glow(c, f.x, f.y, R * 0.6, f.color, fade * 0.35)
          c.globalAlpha = fade * 0.55
          c.strokeStyle = f.color
          c.lineWidth = 1.6
          for (let k = 0; k < 4; k++) {
            c.beginPath()
            for (let i = 0; i <= 20; i++) {
              const q = i / 20
              const a = -this.time * 0.12 + (k * Math.PI) / 2 + q * 3.2
              const rr = R * q * 0.85
              const px = f.x + Math.cos(a) * rr
              const py = f.y + Math.sin(a) * rr
              if (i) c.lineTo(px, py)
              else c.moveTo(px, py)
            }
            c.stroke()
          }
          c.globalCompositeOperation = 'source-over'
          if (age % 3 === 0) {
            const a = rnd(0, 6.28)
            const px = f.x + Math.cos(a) * R * 0.8
            const py = f.y + Math.sin(a) * R * 0.8
            this.add('spark', px, py, (f.x - px) / 25, (f.y - py) / 25, 24, 1.2, f.color, 0, 1)
          }
          break
        }
        case 'tornado': {
          const H0 = R * 2.6
          for (let i = 0; i < 9; i++) {
            const q = i / 8
            const w = R * (0.25 + q * 1.1)
            const y = f.y - q * H0
            const x = f.x + Math.sin(this.time * 0.15 + q * 3) * R * 0.3 * q
            c.globalAlpha = fade * (0.45 - q * 0.2)
            c.strokeStyle = i % 2 ? '#e5e7eb' : f.color
            c.lineWidth = 2.5
            c.beginPath()
            c.ellipse(x, y, w, w * 0.22, 0, this.time * 0.3 + i, this.time * 0.3 + i + 4.4)
            c.stroke()
          }
          if (age % 4 === 0) this.add('smoke', f.x + rnd(-R, R) * 0.5, f.y, rnd(-1, 1), -1, 30, R * 0.25, rgb(this.biome.dirt), -0.01, 0.95, 0.1)
          break
        }
        case 'wave': {
          c.globalAlpha = fade * 0.5
          c.fillStyle = f.color
          c.beginPath()
          c.moveTo(f.x - R, f.y + 8)
          c.quadraticCurveTo(f.x - R * 0.3, f.y - R * 0.9, f.x + R * 0.4, f.y - R * 0.5)
          c.quadraticCurveTo(f.x + R * 0.2, f.y - R * 0.1, f.x + R, f.y + 8)
          c.closePath()
          c.fill()
          if (age % 2 === 0) this.add('splash', f.x + rnd(-R, R) * 0.6, f.y - R * 0.4, rnd(-2, 2), rnd(-3, -1), 30, 1.3, '#dff3ff', 0.14)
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
          c.globalAlpha = fade * 0.35
          c.drawImage(this.smokes[0], f.x - R, f.y - R, R * 2, R * 2)
          break
        default: {
          const never: never = f.kind
          void never
        }
      }
    }
    c.globalAlpha = 1
    prune(this.fields)
  }

  private drawBeams(c: CanvasRenderingContext2D) {
    c.lineCap = 'round'
    c.lineJoin = 'round'
    for (const b of this.beams) {
      b.life--
      const t = b.life / b.max
      c.globalAlpha = t
      if (b.style === 'zap') {
        c.globalCompositeOperation = 'lighter'
        const pts = this.bolt(b.x0, b.y0, b.x1, b.y1, 10)
        for (const [w, col] of [[7, rgba(b.color, 0.35)], [3, b.color], [1.2, '#ffffff']] as const) {
          c.strokeStyle = col
          c.lineWidth = w
          c.beginPath()
          c.moveTo(pts[0], pts[1])
          for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1])
          c.stroke()
        }
        c.strokeStyle = '#cfe8ff'
        c.lineWidth = 0.9
        for (let f = 0; f < 3; f++) {
          const i = (2 + Math.floor(Math.random() * (pts.length / 2 - 4))) * 2
          const fx = pts[i] + rnd(-25, 25)
          const fy = pts[i + 1] + rnd(-25, 25)
          const fp = this.bolt(pts[i], pts[i + 1], fx, fy, 5)
          c.beginPath()
          c.moveTo(fp[0], fp[1])
          for (let j = 2; j < fp.length; j += 2) c.lineTo(fp[j], fp[j + 1])
          c.stroke()
        }
        this.glow(c, b.x1, b.y1, 22, b.color, t)
        c.globalCompositeOperation = 'source-over'
      } else if (b.style === 'laser') {
        const w = Math.min(16, b.width ?? 3)
        c.globalCompositeOperation = 'lighter'
        c.beginPath()
        c.moveTo(b.x0, b.y0)
        c.lineTo(b.x1, b.y1)
        c.globalAlpha = t * 0.3
        c.strokeStyle = b.color
        c.lineWidth = w * 3 + 4
        c.stroke()
        c.globalAlpha = t * 0.9
        c.lineWidth = w * (0.5 + t * 0.6) + 0.8
        c.stroke()
        c.strokeStyle = '#ffffff'
        c.lineWidth = w * 0.35 + 0.5
        c.stroke()
        this.glow(c, b.x0, b.y0, w * 3 + 6, b.color, t)
        this.glow(c, b.x1, b.y1, w * 3 + 8, b.color, t)
        c.globalCompositeOperation = 'source-over'
      } else if (b.style === 'sniper') {
        c.globalCompositeOperation = 'lighter'
        const path = b.path.length > 2 ? [b.x0, b.y0, ...b.path, b.x1, b.y1] : [b.x0, b.y0, b.x1, b.y1]
        for (const [w, col] of [[5, 'rgba(160,220,255,0.25)'], [1.4, '#ffffff']] as const) {
          c.strokeStyle = col
          c.lineWidth = w * (0.4 + t * 0.6)
          c.beginPath()
          c.moveTo(path[0], path[1])
          for (let i = 2; i < path.length; i += 2) c.lineTo(path[i], path[i + 1])
          c.stroke()
        }
        c.globalCompositeOperation = 'source-over'
      } else {
        const dx = b.x1 - b.x0
        const dy = b.y1 - b.y0
        const l = Math.hypot(dx, dy) || 1
        const nx = -dy / l
        const ny = dx / l
        const g = c.createLinearGradient(b.x0, b.y0, b.x1, b.y1)
        g.addColorStop(0, rgba(b.color, 0.5))
        g.addColorStop(1, rgba(b.color, 0))
        c.fillStyle = g
        c.beginPath()
        c.moveTo(b.x0 + nx * 8, b.y0 + ny * 8)
        c.lineTo(b.x1 + nx * 34, b.y1 + ny * 34)
        c.lineTo(b.x1 - nx * 34, b.y1 - ny * 34)
        c.lineTo(b.x0 - nx * 8, b.y0 - ny * 8)
        c.fill()
      }
    }
    c.globalAlpha = 1
    prune(this.beams)
  }

  private bolt(x0: number, y0: number, x1: number, y1: number, amp: number) {
    const n = 10
    const out = [x0, y0]
    const dx = x1 - x0
    const dy = y1 - y0
    const l = Math.hypot(dx, dy) || 1
    for (let i = 1; i < n; i++) {
      const f = i / n
      const o = rnd(-amp, amp)
      out.push(x0 + dx * f - (dy / l) * o, y0 + dy * f + (dx / l) * o)
    }
    out.push(x1, y1)
    return out
  }
}
