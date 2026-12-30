import { Rng, clamp } from '../../shared/math'
import { H, W } from '../../shared/terrain'
import { canvas, fbmTile, hash, hex, mix, rgba, sample, type Biome, type RGB } from './biome'
import { alphaBounds, copyRect, release, sized, type Box } from './cache'
import { buildRange } from './range'
import { SPAN, buildRidge, type Ridge } from './ridges'
import { bakeAir, bakeCloud, bakeCorona, bakeDisc, bakeRays, bakeTwin, bakeUpper } from './sky-bake'

interface RangeCache {
  cv: HTMLCanvasElement
  x0: number
  x1: number
  top: number
  bottom: number
  cover: number
  s: number
  k: number
  cw: number
  open?: boolean
}

interface Cloud {
  x: number
  y: number
  s: number
  v: number
  img: HTMLCanvasElement
  a: number
  i: number
  /** This cloud prescaled to device pixels. */
  plate?: HTMLCanvasElement
  plateW?: number
  /** Device-pixel placement for the current frame. */
  dx: number
  dy: number
  dw: number
  dh: number
  on: boolean
}

interface Scaled {
  cv: HTMLCanvasElement
  ox: number
  oy: number
}

interface Mote {
  x: number
  y: number
  s: number
  p: number
}

export interface Cam {
  /** CSS pixels per world unit. */
  scale: number
  ox: number
  oy: number
  cw: number
  ch: number
}

const MOTION: Record<Biome['moteKind'], number> = { snow: 0.45, leaf: 0.22, dust: 0.05, firefly: 0, ember: -0.5 }
const lerp3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** Tint the sky of a randomized background. Mutates the per-match copy so the ground picks up the same light. */
function varyBiome(b: Biome, seed: number) {
  if (b.varied) return
  b.varied = true
  const r = new Rng(Math.imul(seed ^ 0x71a7, 0x9e3779b1))
  const tint = r.pick(b.tints)
  const amount = tint === '#ffffff' ? 0 : r.range(0.1, 0.2)
  if (amount) {
    b.sky = b.sky.map((c, i) => mix(c, tint, amount * (0.6 + i * 0.2))) as Biome['sky']
    b.cloud = [mix(b.cloud[0], tint, amount * 0.6), mix(b.cloud[1], tint, amount)]
    b.ridges = b.ridges.map((c, i) => mix(c, tint, amount * (0.7 - i * 0.15))) as Biome['ridges']
    b.haze = mix(b.haze, tint, amount)
    b.glow = mix(b.glow, tint, amount)
    b.sun = mix(b.sun, tint, amount * 0.5)
  }
  b.cloudAlpha = clamp(b.cloudAlpha * r.range(0.8, 1.2), 0, 1)
}

export class SkyLayer {
  private ridges: Ridge[] = []
  private clouds: Cloud[] = []
  private stars: { x: number; y: number; r: number; p: number }[] = []
  private motes: Mote[] = []
  private fly: HTMLCanvasElement | null = null
  private birds: { x: number; y: number; s: number; p: number }[] = []
  sunX = 0.3
  private sunY = 0.2
  private sunSize = 1
  private skyline = 1
  private biome!: Biome
  private rays: HTMLCanvasElement | null = null
  private upper: HTMLCanvasElement | null = null
  private layers: RangeCache[] = []
  private lastView = ''
  private sharedKey = ''
  private disc: HTMLCanvasElement | null = null
  private flare: HTMLCanvasElement | null = null
  private twin: HTMLCanvasElement | null = null
  private halo: HTMLCanvasElement | null = null
  private corona: HTMLCanvasElement | null = null
  private starfield: HTMLCanvasElement | null = null
  private back: HTMLCanvasElement | null = null
  private front: HTMLCanvasElement | null = null
  private frontTop = 0
  private plateKey = ''
  private pendingKey = ''
  private strip = 0
  private frontAt = 0
  private mask: HTMLCanvasElement | null = null
  private frontSolid = 0
  private travel: HTMLCanvasElement | null = null
  private travelKey = ''
  private travelSun = 0
  private travelCam: Cam | null = null
  private travelStrip = 0
  private k = 1
  private ox = 0
  private scales = new Map<HTMLCanvasElement, Map<string, Scaled>>()
  private base: HTMLCanvasElement | null = null
  private baseKey = ''
  private baseSun = 0
  private glow: HTMLCanvasElement | null = null
  private glowKey = ''
  private seed = 0
  /** Baked atmosphere that already carries the glow around the sun. */
  private air: HTMLCanvasElement | null = null
  private airKey = ''
  private airSun = 0
  /** Device row below which the resting view's terrain hides the sky. */
  private floor = Infinity
  private rayPlate: HTMLCanvasElement | null = null
  private rayKey = ''
  private rayRot = 0
  private raySun = 0
  private rayX = 0
  private rayY = 0
  private haze: HTMLCanvasElement | null = null
  private hazeKey = ''
  private hazeY = 0
  private crops = new Map<HTMLCanvasElement, Box>()
  private dots = new Map<number, HTMLCanvasElement>()
  private dotScale = 0
  private flares: HTMLCanvasElement[] = []
  private flareKey = ''
  private moteCol = ''
  /** Whether the last draw used the cached plates. */
  plated = false
  /** Horizontal direction toward the light: -1 left, 1 right. */
  get lightDir() {
    return this.sunX < 0.5 ? -1 : 1
  }

  /** `ground` is the battlefield's surface height across the world, which landmarks are placed around. */
  setup(biome: Biome, seed: number, ground?: (x: number) => number) {
    this.dispose()
    if (biome.vary) varyBiome(biome, seed)
    this.biome = biome
    const rng = new Rng(seed ^ 0x51ab)
    const right = rng.next() < (biome.vary ? 0.5 : 0.4)
    this.sunX = right ? rng.range(0.68, 0.8) : rng.range(0.2, 0.32)
    this.sunY = biome.sunY + rng.range(-0.04, 0.04)
    this.sunSize = biome.sunSize
    this.skyline = 1
    let cover = 1
    let puffs = 1
    if (biome.vary) {
      this.sunX = right ? rng.range(0.58, 0.86) : rng.range(0.14, 0.42)
      this.sunY = clamp(biome.sunY + rng.range(-0.12, 0.12), 0.14, 0.62)
      this.sunSize = biome.sunSize * rng.range(0.8, 1.25)
      this.skyline = rng.range(0.75, 1.15)
      cover = rng.pick([0.3, 0.6, 1, 1.5])
      puffs = rng.range(0.75, 1.4)
    }
    const cloudCount = Math.round(16 * cover)
    const farCount = Math.round(7 * cover)
    this.seed = seed
    const sprites = [0, 1, 2].map((k) => bakeCloud(biome, seed + k * 97, this.lightDir) ?? this.cloudSprite(seed + k * 97))
    this.upper = bakeUpper(biome, seed) ?? this.upperSky(seed)
    this.disc = bakeDisc(biome) ?? this.discSprite()
    this.flare = this.flareSprite()
    this.twin = biome.focal === 'twinmoons' ? (bakeTwin(biome) ?? this.twinSprite()) : null
    this.halo = this.haloSprite(biome.glow)
    this.corona = bakeCorona(biome, seed) ?? this.coronaSprite(seed)
    this.starfield = biome.stars ? this.starSprite(seed) : null
    this.ridges = biome.ridges.map((_, i) => buildRange(biome, i, seed, this.lightDir, this.skyline, ground) ?? buildRidge(biome, i, rng, seed, this.lightDir, this.skyline))
    this.clouds = Array.from({ length: cloudCount }, (_, i) => {
      const far = i < farCount
      return {
        i,
        x: rng.range(-SPAN / 2, SPAN / 2) + W / 2,
        y: far ? rng.range(100, 190) : rng.range(-260, 110),
        s: far ? rng.range(0.5, 0.8) : biome.vary ? Math.max(0.92, rng.range(1, 1.8) * puffs) : rng.range(1, 1.8),
        v: far ? 0.03 : rng.range(0.06, 0.13),
        img: sprites[i % 3],
        a: far ? 0.6 : 0.95,
        dx: 0,
        dy: 0,
        dw: 0,
        dh: 0,
        on: false,
      }
    })
    this.stars = biome.stars ? Array.from({ length: 70 }, () => ({ x: rng.next(), y: rng.next() ** 1.4 * 0.7, r: rng.range(0.7, 1.6), p: rng.range(0, 6.28) })) : []
    const count = { snow: 90, firefly: biome.id === 'alien' ? 50 : 28, ember: 60, leaf: biome.id === 'sakura' || biome.id === 'autumn' ? 64 : 40, dust: 40 }[biome.moteKind]
    if (biome.moteKind === 'firefly' || biome.moteKind === 'ember') {
      const [fc, f] = canvas(32, 32)
      const gr = f.createRadialGradient(16, 16, 0, 16, 16, 16)
      gr.addColorStop(0, rgba(biome.mote, 0.9))
      gr.addColorStop(0.3, rgba(biome.mote, 0.3))
      gr.addColorStop(1, rgba(biome.mote, 0))
      f.fillStyle = gr
      f.fillRect(0, 0, 32, 32)
      this.fly = fc
    }
    this.motes = Array.from({ length: count }, () => ({ x: rng.range(-200, W + 200), y: rng.range(-100, H), s: rng.range(0.5, 1.8), p: rng.range(0, 6.28) }))
    const birdy = !biome.moon && biome.id !== 'volcanic' && biome.id !== 'arctic'
    this.birds = birdy ? Array.from({ length: 5 }, (_, k) => ({ x: 0.1 + k * 0.018 + rng.range(0, 0.01), y: 0.3 + (k % 2) * 0.02 + k * 0.008, s: rng.range(0.8, 1.2), p: rng.range(0, 6) })) : []
    if (biome.vary && birdy && rng.next() < 0.3) this.birds = this.birds.length ? [] : Array.from({ length: 4 }, (_, k) => ({ x: 0.55 + k * 0.018 + rng.range(0, 0.01), y: 0.26 + (k % 2) * 0.02 + k * 0.008, s: rng.range(0.8, 1.2), p: rng.range(0, 6) }))
    this.rays = bakeRays(biome, seed)
    if (this.rays) return
    // Soft shafts built from nested wedges, since canvas filters are missing on many Safari versions.
    const [rc, r] = canvas(512, 512)
    r.translate(256, 256)
    r.globalCompositeOperation = 'lighter'
    for (let i = 0; i < 11; i++) {
      const a = Math.PI * 0.08 + (i / 10) * Math.PI * 0.84 + rng.range(-0.06, 0.06)
      const w = rng.range(0.03, 0.08)
      const g = r.createRadialGradient(0, 0, 10, 0, 0, 240)
      g.addColorStop(0, rgba(biome.glow, 0.1))
      g.addColorStop(0.5, rgba(biome.glow, 0.032))
      g.addColorStop(1, rgba(biome.glow, 0))
      r.fillStyle = g
      for (let k = 0; k < 6; k++) {
        const ww = w * (0.3 + k * 0.22)
        r.beginPath()
        r.moveTo(0, 0)
        r.arc(0, 0, 240, a - ww, a + ww)
        r.closePath()
        r.fill()
      }
    }
    this.rays = rc
  }

  dispose() {
    const imgs = [this.fly, this.rays, this.upper, ...this.layers.map((l) => l.cv), this.disc, this.flare, this.twin, this.halo, this.corona, this.starfield, this.back, this.front, this.mask, ...this.clouds.map((c) => c.img), ...this.clouds.map((c) => c.plate), ...this.dots.values(), ...this.flares]
    for (const img of new Set(imgs)) release(img)
    for (const set of this.scales.values()) for (const o of set.values()) release(o.cv)
    this.scales.clear()
    release(this.base)
    release(this.travel)
    this.travel = null
    this.travelKey = ''
    release(this.glow)
    release(this.air)
    this.air = null
    this.airKey = ''
    release(this.rayPlate)
    release(this.haze)
    this.base = this.glow = this.rayPlate = this.haze = null
    this.mask = null
    this.crops.clear()
    this.dots.clear()
    this.dotScale = 0
    this.flares = []
    this.flareKey = ''
    this.plated = false
    this.layers = []
    this.sharedKey = ''
    this.back = this.front = null
    this.plateKey = this.pendingKey = ''
    this.fly = this.rays = this.upper = this.disc = this.flare = this.twin = this.halo = this.corona = this.starfield = null
    for (const r of this.ridges) r.dispose?.()
    this.ridges = []
    this.clouds = []
  }

  private starSprite(seed: number) {
    const b = this.biome
    const [img, c] = canvas(1024, 512)
    const rng = new Rng(seed + 5)
    // A faint milky band, then a dusting of fixed stars.
    for (let k = 0; k < 2200; k++) {
      const t = rng.next()
      const band = rng.next() < 0.5
      const x = t * 1024
      const y = band ? 60 + t * 260 + (rng.next() + rng.next() + rng.next() - 1.5) * 60 : rng.next() ** 1.3 * 460
      if (y < 0 || y > 512) continue
      const col = b.focal === 'twinmoons' ? (k % 3 ? '#c0fff8' : '#e0c0ff') : k % 5 ? '#ffffff' : '#bcd0ff'
      c.fillStyle = rgba(col, rng.range(0.15, 0.7) * (1 - y / 560))
      const s = rng.next() < 0.05 ? 1.8 : 1
      c.fillRect(x, y, s, s)
    }
    return img
  }

  private haloSprite(col: string) {
    const [img, c] = canvas(256, 256)
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128)
    g.addColorStop(0, rgba(col, this.biome.moon ? 0.45 : 0.65))
    g.addColorStop(0.1, rgba(col, this.biome.moon ? 0.24 : 0.34))
    g.addColorStop(0.3, rgba(col, 0.1))
    g.addColorStop(1, rgba(col, 0))
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
    return img
  }

  /** The focal ring or flare that frames each biome's sun or moon. */
  private coronaSprite(seed: number) {
    const b = this.biome
    const S = 384
    const [img, c] = canvas(S, S)
    const m = S / 2
    const R = S / 6.4
    const ring = (r: number, w: number, col: string, a: number) => {
      c.strokeStyle = rgba(col, a)
      c.lineWidth = w
      c.beginPath()
      c.arc(m, m, r, 0, Math.PI * 2)
      c.stroke()
    }
    const flare = (col: string, a: number, len: number) => {
      for (const sx of [1, -1]) {
        const g = c.createLinearGradient(m, m, m + sx * len, m)
        g.addColorStop(0, rgba(col, a))
        g.addColorStop(1, rgba(col, 0))
        c.fillStyle = g
        c.beginPath()
        c.moveTo(m, m - R * 0.18)
        c.lineTo(m + sx * len, m)
        c.lineTo(m, m + R * 0.18)
        c.fill()
      }
    }
    const rays = (n: number, col: string, a: number, len: number) => {
      for (let k = 0; k < n; k++) {
        const ang = (k / n) * Math.PI * 2 + hash(k, seed & 255) * 0.2
        const L = R * (1.3 + hash(k, 3, seed & 255) * len)
        const g = c.createLinearGradient(m + Math.cos(ang) * R, m + Math.sin(ang) * R, m + Math.cos(ang) * L, m + Math.sin(ang) * L)
        g.addColorStop(0, rgba(col, a))
        g.addColorStop(1, rgba(col, 0))
        c.fillStyle = g
        c.beginPath()
        c.moveTo(m + Math.cos(ang - 0.05) * R * 0.95, m + Math.sin(ang - 0.05) * R * 0.95)
        c.lineTo(m + Math.cos(ang) * L, m + Math.sin(ang) * L)
        c.lineTo(m + Math.cos(ang + 0.05) * R * 0.95, m + Math.sin(ang + 0.05) * R * 0.95)
        c.fill()
      }
    }
    switch (b.focal) {
      case 'sun':
        rays(24, b.sun, 0.1, 1.2)
        flare('#fff4d8', 0.25, m * 0.7)
        break
      case 'sunset':
      case 'sunrise':
        flare(b.glow, 0.5, m)
        ring(R * 1.25, 3, b.sun, 0.18)
        break
      case 'dawn':
        // Ice halo with sun dogs.
        for (let k = 0; k < 6; k++) ring(R * 2.5 + k * 1.4, 2, ['#ffd0c0', '#fff0c0', '#c0fff0', '#c0e0ff', '#e0c0ff', '#ffffff'][k], 0.08)
        for (const sx of [-1, 1]) {
          const x = m + sx * R * 2.5
          const g = c.createRadialGradient(x, m, 0, x, m, R * 0.35)
          g.addColorStop(0, 'rgba(255,240,230,0.7)')
          g.addColorStop(1, 'rgba(255,240,230,0)')
          c.fillStyle = g
          c.fillRect(x - R, m - R, R * 2, R * 2)
        }
        break
      case 'aurora':
        ring(R * 1.8, 2, '#7ff0e0', 0.15)
        break
      case 'ember':
        rays(30, '#ff6a20', 0.1, 1.2)
        flare('#ff8a30', 0.55, m)
        for (let k = 0; k < 40; k++) {
          const a = hash(k, 9) * Math.PI * 2
          const d = R * (1.2 + hash(k, 10) * 1.8)
          c.fillStyle = rgba('#ffb060', 0.6)
          c.fillRect(m + Math.cos(a) * d, m + Math.sin(a) * d, 2, 2)
        }
        break
      case 'tropical':
        rays(20, '#ffffff', 0.08, 1.2)
        rays(30, b.glow, 0.08, 0.8)
        flare('#ffffff', 0.35, m * 0.8)
        break
      case 'fullmoon':
        for (let k = 0; k < 10; k++) ring(R * 1.9 + k * 1.5, 3, b.glow, 0.035)
        ring(R * 2.9, 1.5, '#d0e0ff', 0.12)
        flare('#c0d8ff', 0.25, m * 0.9)
        break
      case 'amber':
        rays(24, '#ffd080', 0.1, 1.2)
        ring(R * 1.4, 4, '#ffc060', 0.15)
        flare(b.glow, 0.4, m)
        break
      case 'twinmoons':
        // A planetary ring.
        c.save()
        c.translate(m, m)
        c.rotate(-0.32)
        for (let k = 0; k < 9; k++) {
          c.strokeStyle = rgba(k % 2 ? '#e0a0ff' : '#80fff0', 0.12 + (k % 3) * 0.06)
          c.lineWidth = 2.4
          c.beginPath()
          c.ellipse(0, 0, R * (1.5 + k * 0.13), R * (0.34 + k * 0.03), 0, 0, Math.PI * 2)
          c.stroke()
        }
        c.restore()
        break
      default: {
        const never: never = b.focal
        return never
      }
    }
    return img
  }

  private twinSprite() {
    const S = 192
    const [img, c] = canvas(S, S)
    const g = c.createRadialGradient(S * 0.38, S * 0.35, 4, S / 2, S / 2, S / 2 - 2)
    g.addColorStop(0, '#f4d8ff')
    g.addColorStop(0.6, '#b070f0')
    g.addColorStop(1, '#4a2088')
    c.fillStyle = g
    c.beginPath()
    c.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2)
    c.fill()
    c.clip()
    c.fillStyle = 'rgba(60,20,110,0.22)'
    for (let k = 0; k < 9; k++) {
      c.beginPath()
      c.arc(hash(k, 1) * S, hash(k, 2) * S, 6 + hash(k, 3) * 16, 0, Math.PI * 2)
      c.fill()
    }
    return img
  }

  /** High cirrus for day skies, an aurora band for twilight. */
  private upperSky(seed: number) {
    const b = this.biome
    const w = 512
    const h = 192
    const [img, c] = canvas(w, h)
    const im = c.createImageData(w, h)
    const t = fbmTile(11, 4, 5)
    const o = seed & 255
    if (b.focal === 'twinmoons') {
      // Nebula clouds.
      const a = hex('#20e0c8')
      const z = hex('#b04cff')
      const pink = hex('#ff70c8')
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const n = sample(t, (x >> 1) + o, (y * 1.3) | 0)
          const n2 = sample(t, (x * 1.5 + o + 90) | 0, ((y * 2) + 40) | 0)
          const band = Math.exp(-((y - (h * 0.45 + Math.sin((x / w) * Math.PI * 2) * 30)) ** 2) / 3600)
          const v = clamp((n * 0.65 + n2 * 0.35 - 0.34) * 2.6, 0, 1) * band * Math.min(1, y / 40, (h - y) / 40)
          let cc = lerp3(a, z, clamp((n2 - 0.35) * 3, 0, 1))
          cc = lerp3(cc, pink, clamp((n - 0.6) * 4, 0, 0.7))
          const k = (y * w + x) * 4
          im.data[k] = cc[0]
          im.data[k + 1] = cc[1]
          im.data[k + 2] = cc[2]
          im.data[k + 3] = v * 210
        }
    } else if (b.focal === 'fullmoon') {
      const cc = hex('#8aa0d0')
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const n = sample(t, (x >> 1) + o, (y * 2) | 0)
          const band = Math.exp(-((y - (40 + (x / w) * 110)) ** 2) / 900)
          const k = (y * w + x) * 4
          im.data[k] = cc[0]
          im.data[k + 1] = cc[1]
          im.data[k + 2] = cc[2]
          im.data[k + 3] = clamp((n - 0.35) * 2, 0, 1) * band * 70 * Math.sin((x / w) * Math.PI)
        }
    } else if (b.focal === 'aurora') {
      const a = hex('#40ffc0')
      const z = hex('#c070ff')
      for (let x = 0; x < w; x++) {
        const mid = 130 + (sample(t, x >> 1, o) - 0.5) * 60 + Math.sin((x / w) * Math.PI * 4) * 12
        const curtain = (0.45 + sample(t, x * 2, o)) * 1.3 * (0.35 + 0.65 * clamp(sample(t, x >> 1, 40) * 2.6 - 0.7, 0, 1))
        for (let y = 0; y < h; y++) {
          const d = y - mid
          const v = d > 0 ? Math.exp(-d / 5) : Math.exp(d / 34)
          const col = lerp3(a, z, clamp(-d / 50, 0, 1))
          const k = (y * w + x) * 4
          im.data[k] = col[0]
          im.data[k + 1] = col[1]
          im.data[k + 2] = col[2]
          im.data[k + 3] = clamp(v * curtain * 1.5, 0, 1) * 210 * Math.min(1, y / 40, (h - y) / 20)
        }
      }
    } else {
      const col = hex(b.focal === 'ember' ? '#2a1014' : b.cloud[0])
      const edge = hex(b.glow)
      const op = b.focal === 'ember' ? 170 : 120
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const n = sample(t, (x >> 1) + o, (y * 2 + (x >> 2)) | 0)
          const n2 = sample(t, x + o, (y * 3) | 0)
          const fade = Math.sin((y / h) * Math.PI)
          const v = clamp((n * 0.7 + n2 * 0.3 - 0.52) * 3.2, 0, 1) * fade
          const cc = lerp3(col, edge, y / h)
          const k = (y * w + x) * 4
          im.data[k] = cc[0]
          im.data[k + 1] = cc[1]
          im.data[k + 2] = cc[2]
          im.data[k + 3] = v * op * Math.min(1, x / 30, (w - x) / 30)
        }
    }
    c.putImageData(im, 0, 0)
    return img
  }

  private discSprite() {
    const b = this.biome
    const S = 256
    const [img, c] = canvas(S, S)
    const R = 120
    const g = c.createRadialGradient(S / 2 - 28, S / 2 - 28, 8, S / 2, S / 2, R)
    g.addColorStop(0, b.focal === 'ember' ? '#ffe0a0' : '#ffffff')
    g.addColorStop(0.7, b.sun)
    g.addColorStop(1, mix(b.sun, b.glow, 0.6))
    c.fillStyle = g
    c.beginPath()
    c.arc(S / 2, S / 2, R, 0, Math.PI * 2)
    c.fill()
    if (b.moon) {
      c.clip()
      const t = fbmTile(5, 4, 5)
      const im = c.getImageData(0, 0, S, S)
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const k = (y * S + x) * 4
          const n = sample(t, x, y)
          const maria = n > 0.52 ? 0.18 : 0
          const dx = (x - S / 2) / R
          const dy = (y - S / 2) / R
          const limb = (b.focal === 'fullmoon' ? 1 - (dx * dx + dy * dy) * 0.18 : clamp(0.55 + (-dx - dy * 0.6 + 0.6) * 0.45, 0.35, 1)) - maria
          im.data[k] *= limb
          im.data[k + 1] *= limb
          im.data[k + 2] *= limb + 0.05
        }
      c.putImageData(im, 0, 0)
      if (b.focal === 'fullmoon') {
        c.save()
        c.beginPath()
        c.arc(S / 2, S / 2, R, 0, Math.PI * 2)
        c.clip()
        for (let k = 0; k < 22; k++) {
          const a = hash(k, 1) * Math.PI * 2
          const d = Math.sqrt(hash(k, 2)) * R * 0.85
          const x = S / 2 + Math.cos(a) * d
          const y = S / 2 + Math.sin(a) * d
          const rr = 3 + hash(k, 3) ** 2 * 14
          c.fillStyle = 'rgba(90,100,140,0.16)'
          c.beginPath()
          c.arc(x, y, rr, 0, Math.PI * 2)
          c.fill()
          c.strokeStyle = 'rgba(255,255,255,0.3)'
          c.lineWidth = 1.2
          c.stroke()
        }
        c.restore()
      }
    } else if (b.focal === 'sunset' || b.focal === 'ember' || b.focal === 'amber') {
      // Haze bands across a low sun.
      c.save()
      c.beginPath()
      c.arc(S / 2, S / 2, R, 0, Math.PI * 2)
      c.clip()
      c.fillStyle = rgba(b.ridges[0], 0.35)
      for (let k = 0; k < 5; k++) c.fillRect(0, S * 0.62 + k * 18, S, 3 + k * 2.5)
      c.restore()
    }
    return img
  }

  private flareSprite() {
    const [img, c] = canvas(64, 64)
    const g = c.createRadialGradient(32, 32, 14, 32, 32, 32)
    g.addColorStop(0, rgba(this.biome.glow, 0.05))
    g.addColorStop(0.75, rgba(this.biome.glow, 0.22))
    g.addColorStop(1, rgba(this.biome.glow, 0))
    c.fillStyle = g
    c.fillRect(0, 0, 64, 64)
    return img
  }

  /** Cumulus built from a density field and lit toward the sun. */
  private cloudSprite(seed: number): HTMLCanvasElement {
    const b = this.biome
    const rng = new Rng(seed)
    const w = 240
    const h = 108
    const dens = new Float32Array(w * h)
    const t = fbmTile(9, 8, 5)
    const so = seed & 255
    const blobs: [number, number, number][] = []
    const n = 7 + rng.int(3)
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n
      const r = 10 + Math.sin(u * Math.PI) ** 1.3 * rng.range(14, 26)
      blobs.push([28 + u * 184 + rng.range(-6, 6), 80 - r * 0.6, r])
    }
    blobs.push([120, 82, 90])
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 0
        for (let k = 0; k < blobs.length; k++) {
          const [bx, by, br] = blobs[k]
          const dx = x - bx
          const dy = (y - by) * (k === blobs.length - 1 ? 7 : 1)
          const q = 1 - Math.sqrt(dx * dx + dy * dy) / br
          if (q > 0) v = Math.max(v, q)
        }
        if (v <= 0) continue
        const nz = sample(t, x * 2 + so, y * 2 + so)
        const flat = clamp((92 - y) / 10, 0, 1)
        dens[y * w + x] = clamp((v * 2.2 + (nz - 0.5) * 1.3) * flat, 0, 1)
      }
    const [img, c] = canvas(w, h)
    const im = c.createImageData(w, h)
    const hi = lerp3(hex(b.cloud[0]), hex(b.glow), 0.2)
    const lo = lerp3(hex(b.cloud[1]), hex(b.sky[1]), 0.25)
    const L = this.lightDir
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : dens[y * w + x])
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = dens[y * w + x]
        if (v <= 0) continue
        let occ = 0
        for (let k = 1; k <= 6; k++) occ += at(x + L * k * 2, y - k * 3)
        const lightAmt = clamp(1 - occ * 0.13 - (y / h) * 0.35 + 0.15, 0, 1)
        const o = (y * w + x) * 4
        im.data[o] = lo[0] + (hi[0] - lo[0]) * lightAmt
        im.data[o + 1] = lo[1] + (hi[1] - lo[1]) * lightAmt
        im.data[o + 2] = lo[2] + (hi[2] - lo[2]) * lightAmt
        im.data[o + 3] = clamp(v * 2.4, 0, 1) * 245
      }
    c.putImageData(im, 0, 0)
    const [out, o2] = canvas(360, 162)
    o2.imageSmoothingQuality = 'high'
    o2.drawImage(img, 0, 0, 360, 162)
    return out
  }

  /**
   * Draws in CSS pixel space. While the camera rests, the sky and the lit skyline are kept as
   * native-resolution images, so each frame only adds the drifting clouds and birds.
   */
  draw(c: CanvasRenderingContext2D, cam: Cam, time: number, wind: number, anchor: Cam, prepared?: boolean, hidden = Infinity) {
    const { cw, ch } = cam
    const horizon = Math.max(ch * 0.45, Math.min(ch, anchor.oy + 420 * anchor.scale))
    const m = c.getTransform()
    this.stepClouds(cam, wind, anchor, m.a)
    if (!(prepared ?? this.preparePlates(c.canvas, m, cam, time, anchor))) {
      this.floor = Infinity
      this.paintMovingBack(c, m, cam, time, anchor)
      this.paintMeteor(c, cw, ch, time)
      this.drawClouds(c)
      this.drawRanges(c, cam, anchor)
      this.paintBirds(c, cw, horizon, time)
      this.paintAir(c, cam, time, anchor)
      return
    }
    const back = this.back!
    const front = this.front!
    const end = Math.min(front.height, hidden)
    const backEnd = Math.min(end, this.frontSolid + 1)
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.imageSmoothingEnabled = false
    copyRect(c, back, 0, 0, back.width, end)
    c.restore()
    if (this.biome.stars && time % 700 < 30) {
      c.save()
      c.beginPath()
      c.rect(0, 0, cw, backEnd / m.a)
      c.clip()
      this.paintMeteor(c, cw, ch, time)
      c.restore()
    }
    this.drawClouds(c, backEnd)
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.imageSmoothingEnabled = false
    copyRect(c, front, 0, this.frontTop, front.width, backEnd)
    c.restore()
    this.paintBirds(c, cw, horizon, time)
  }

  /**
   * While the camera travels, the sky is kept as one padded image that follows the
   * sun's slight parallax and is refreshed a strip at a time.
   */
  private paintMovingBack(c: CanvasRenderingContext2D, m: DOMMatrix, cam: Cam, time: number, anchor: Cam) {
    const target = c.canvas
    const k = m.a
    if (this.stars.length || cam.cw >= cam.ch) {
      this.paintBack(c, cam, time, anchor)
      return
    }
    const { horizon, sx, sy } = this.sun(cam, anchor)
    const sunPx = Math.round(sx * k)
    const pad = Math.ceil(target.width * 0.1)
    const key = `${target.width}x${target.height}:${horizon},${sy},${k}`
    const plate = (this.travel ??= document.createElement('canvas'))
    const w = target.width + pad * 2
    const fresh = key !== this.travelKey || Math.abs(sunPx - this.travelSun) > pad
    if (fresh || time % 2 === 0) {
      if (plate.width !== w) plate.width = w
      if (plate.height !== target.height) plate.height = target.height
      const g = plate.getContext('2d', { alpha: false })!
      if (fresh) {
        this.travelKey = key
        this.travelSun = sunPx
        this.travelCam = { ...cam }
        this.travelStrip = 0
      }
      g.save()
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.globalAlpha = 1
      g.globalCompositeOperation = 'source-over'
      g.imageSmoothingEnabled = true
      g.imageSmoothingQuality = 'low'
      if (!fresh) {
        const n = 16
        const i = this.travelStrip++ % n
        const x0 = Math.floor((w * i) / n)
        const x1 = Math.floor((w * (i + 1)) / n)
        g.beginPath()
        g.rect(x0, 0, x1 - x0, plate.height)
        g.clip()
      }
      g.setTransform(k, 0, 0, k, pad, 0)
      this.paintBack(g, this.travelCam!, time, anchor)
      g.restore()
    }
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.imageSmoothingEnabled = false
    c.drawImage(plate, pad - (sunPx - this.travelSun), 0, target.width, target.height, 0, 0, target.width, target.height)
    c.restore()
  }

  /** Keeps the sky plates current. Returns false when the sky has to be painted directly. */
  preparePlates(target: HTMLCanvasElement, m: DOMMatrix, cam: Cam, time: number, anchor: Cam, floor = Infinity) {
    if (floor > this.floor) this.plateKey = ''
    this.floor = floor
    const key = `${target.width}x${target.height}:${cam.scale},${cam.ox},${cam.oy}:${anchor.scale},${anchor.ox},${anchor.oy}`
    const still = key === this.pendingKey
    this.pendingKey = key
    if (!still) {
      this.plateKey = ''
      this.plated = false
      return false
    }
    const fresh = key !== this.plateKey
    this.plateKey = key
    this.plated = true
    const back = (this.back ??= document.createElement('canvas'))
    const front = (this.front ??= document.createElement('canvas'))
    // The upper sky drifts a twentieth of a pixel per frame, so the sky image is refreshed one strip at a time.
    if (fresh) {
      release(this.travel)
      this.travel = null
      this.travelKey = ''
      const g = this.plateCtx(back, target, m, false)
      this.paintBack(g, cam, time, anchor)
      this.paintAir(g, cam, time, anchor)
      this.strip = 0
    } else if (time % 2 === 0) {
      const g = back.getContext('2d')!
      const n = 16
      const i = this.strip++ % n
      const x0 = Math.floor((back.width * i) / n)
      const x1 = Math.floor((back.width * (i + 1)) / n)
      // Below the opaque skyline the back plate is hidden.
      const y1 = Math.min(back.height, this.frontSolid + 1)
      g.save()
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.beginPath()
      g.rect(x0, 0, x1 - x0, y1)
      g.clip()
      g.setTransform(m)
      this.paintBack(g, cam, time, anchor)
      this.paintAir(g, cam, time, anchor)
      g.restore()
    }
    if (fresh || time - this.frontAt >= 90) {
      const g = this.plateCtx(front, target, m, true)
      const shared = cam.scale === anchor.scale && cam.ox === anchor.ox && cam.oy === anchor.oy && cam.cw >= cam.ch
      if (shared) {
        this.drawRanges(g, cam, anchor)
        this.paintAir(g, cam, time, anchor)
        this.maskRanges(g, this.layers[0]?.cv ?? null, this.layers[0]?.top ?? 0)
      } else {
        const mask = (this.mask = sized(this.mask, target.width, target.height))
        const mg = this.plateCtx(mask, target, m, true)
        this.drawRanges(mg, cam, anchor)
        g.save()
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.drawImage(mask, 0, 0)
        g.restore()
        this.paintAir(g, cam, time, anchor)
        this.maskRanges(g, mask, 0)
      }
      if (fresh) this.measureFront(shared ? this.layers[0].cv : this.mask!, shared ? this.layers[0].top : 0)
      // Below the opaque skyline the back plate carries the skyline itself.
      const bg = back.getContext('2d')!
      bg.save()
      bg.setTransform(1, 0, 0, 1, 0, 0)
      bg.globalAlpha = 1
      bg.globalCompositeOperation = 'source-over'
      bg.imageSmoothingEnabled = false
      copyRect(bg, front, 0, this.frontSolid, front.width, front.height)
      bg.restore()
      this.frontAt = time
    }
    return true
  }

  /** Finds the row below which the skyline hides everything behind it. */
  private measureFront(src: HTMLCanvasElement, top: number) {
    const h = src.height
    const probe = sized(null, 128, Math.max(1, Math.ceil(h / 4)))
    const g = probe.getContext('2d', { willReadFrequently: true })!
    g.imageSmoothingQuality = 'medium'
    g.drawImage(src, 0, 0, probe.width, probe.height)
    const d = g.getImageData(0, 0, probe.width, probe.height).data
    let first = -1
    let solid = probe.height
    for (let y = 0; y < probe.height; y++) {
      let any = false
      let all = true
      for (let x = 0; x < probe.width; x++) {
        const a = d[(y * probe.width + x) * 4 + 3]
        if (a > 0) any = true
        if (a < 255) all = false
      }
      if (any && first < 0) first = y
      if (!all) solid = probe.height
      else if (solid === probe.height) solid = y
    }
    const f = h / probe.height
    if (!this.sharedKey) this.frontTop = first < 0 ? h - 1 : Math.max(0, Math.floor((first - 2) * f))
    this.frontSolid = Math.min(this.front!.height, top + Math.ceil((solid + 2) * f))
    release(probe)
  }

  /** Keeps the light on the front image only where the skyline is. */
  private maskRanges(g: CanvasRenderingContext2D, src: HTMLCanvasElement | null, top: number) {
    if (!src) return
    g.save()
    g.setTransform(1, 0, 0, 1, 0, 0)
    if (this.sharedKey) this.frontTop = top
    g.clearRect(0, 0, g.canvas.width, top)
    g.beginPath()
    g.rect(0, top, src.width, src.height)
    g.clip()
    g.globalCompositeOperation = 'destination-in'
    g.drawImage(src, 0, top)
    g.restore()
  }

  private plateCtx(plate: HTMLCanvasElement, target: HTMLCanvasElement, m: DOMMatrix, clear: boolean) {
    if (plate.width !== target.width) plate.width = target.width
    if (plate.height !== target.height) plate.height = target.height
    const g = plate.getContext('2d', { alpha: clear })!
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    if (clear) g.clearRect(0, 0, plate.width, plate.height)
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'low'
    g.setTransform(m)
    return g
  }

  sun(cam: Cam, anchor: Cam) {
    const { cw, ch } = cam
    const horizon = Math.max(ch * 0.45, Math.min(ch, anchor.oy + 420 * anchor.scale))
    const sx = this.sunX * cw + (cam.ox - anchor.ox) * 0.05
    const sy = Math.max(cw < ch ? 150 : 100, this.sunY * horizon)
    const R = Math.max(16, Math.min(44, Math.min(cw, ch) * 0.048)) * this.sunSize
    return { horizon, sx, sy, R }
  }

  private crop(img: HTMLCanvasElement) {
    let crop = this.crops.get(img)
    if (!crop) this.crops.set(img, (crop = alphaBounds(img)))
    return crop
  }

  /** A sprite prescaled to device pixels and cropped to its visible texels. */
  private scaled(img: HTMLCanvasElement, w: number, h: number, k: number): Scaled {
    const dw = Math.max(1, Math.round(w * k))
    const dh = Math.max(1, Math.round(h * k))
    const key = `${dw}x${dh}`
    let set = this.scales.get(img)
    if (!set) this.scales.set(img, (set = new Map()))
    let out = set.get(key)
    if (out) return out
    if (set.size > 3) {
      for (const o of set.values()) release(o.cv)
      set.clear()
    }
    const crop = this.crop(img)
    const fx = dw / img.width
    const fy = dh / img.height
    const ox = Math.floor(crop.x0 * fx)
    const oy = Math.floor(crop.y0 * fy)
    const cw = Math.max(1, Math.ceil(crop.x1 * fx) - ox)
    const ch = Math.max(1, Math.ceil(crop.y1 * fy) - oy)
    const [cv, g] = canvas(cw, ch)
    g.imageSmoothingQuality = 'low'
    g.drawImage(img, -ox, -oy, dw, dh)
    out = { cv, ox, oy }
    set.set(key, out)
    return out
  }

  /** Draws a sprite at (x, y, w, h) in CSS pixels from its device-resolution copy. */
  private sprite(c: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
    const k = this.k
    const o = this.ox
    // Very large soft sprites are cheaper to keep at their own size than as a device-sized copy.
    if (w * h * k * k > 1_200_000) {
      const q = c.imageSmoothingQuality
      c.imageSmoothingEnabled = true
      c.imageSmoothingQuality = 'low'
      c.drawImage(img, x, y, w, h)
      c.imageSmoothingQuality = q
      c.imageSmoothingEnabled = false
      return
    }
    const s = this.scaled(img, w, h, k)
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.drawImage(s.cv, o + Math.round(x * k) + s.ox, Math.round(y * k) + s.oy)
    c.setTransform(k, 0, 0, k, o, 0)
  }

  private paintBack(c: CanvasRenderingContext2D, cam: Cam, time: number, anchor: Cam) {
    const b = this.biome
    const { cw, ch } = cam
    const { horizon, sx, sy, R } = this.sun(cam, anchor)
    const t = c.getTransform()
    const k = (this.k = t.a)
    const o = (this.ox = t.e)
    const W0 = c.canvas.width - o * 2
    const H0 = Math.min(c.canvas.height, this.floor)
    // The gradient and the broad glow around the sun never animate. The image is padded
    // sideways so it can follow the sun's slight parallax while the camera pans.
    const sunPx = Math.round(sx * k)
    const pad = this.stars.length || cw >= ch ? 0 : Math.ceil(W0 * 0.2)
    // Baked air is broad and soft, so it tolerates a little drift before it is repainted.
    const slack = this.air && !pad ? Math.ceil(W0 * 0.03) : 0
    const baseKey = `${W0}x${H0}:${horizon},${sy},${pad || slack ? 0 : sunPx}`
    if (baseKey !== this.baseKey || !this.base || Math.abs(sunPx - this.baseSun) > (slack || pad - o)) {
      this.baseKey = baseKey
      this.baseSun = sunPx
      const base = (this.base = sized(this.base, W0 + pad * 2, H0))
      const g = base.getContext('2d', { alpha: false })!
      g.setTransform(k, 0, 0, k, pad, 0)
      g.imageSmoothingQuality = 'low'
      const full = c.canvas.height
      const airKey = `${base.width}x${full}:${horizon},${sy}`
      if (airKey !== this.airKey || Math.abs(sunPx - this.airSun) > (pad ? 0 : W0 * 0.03)) {
        release(this.air)
        this.airKey = airKey
        this.airSun = sunPx
        this.air = bakeAir(b, this.seed, -pad / k, base.width / k, full / k, horizon, sx, sy, R)
      }
      const air = this.air
      if (air && !pad) this.baseKey = `${W0}x${H0}:${horizon},${sy},0`
      if (air) {
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.drawImage(air, 0, 0, base.width, full)
        g.setTransform(k, 0, 0, k, pad, 0)
      } else {
        const grad = g.createLinearGradient(0, 0, 0, horizon)
        grad.addColorStop(0, b.sky[0])
        grad.addColorStop(0.38, b.sky[1])
        grad.addColorStop(0.72, b.sky[2])
        grad.addColorStop(1, b.sky[3])
        g.fillStyle = grad
        g.fillRect(-pad / k, 0, cw + (pad * 2) / k, ch)
      }
      if (this.starfield) g.drawImage(this.starfield, 0, 0, cw, horizon)
      if (!this.stars.length && !air) this.paintGlow(g, cw, ch, sx, sy, pad / k)
    }
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.imageSmoothingEnabled = false
    const bx = (pad ? pad - (sunPx - this.baseSun) : 0) - o
    if (bx >= 0 && bx + c.canvas.width <= this.base.width) c.drawImage(this.base, bx, 0, c.canvas.width, H0, 0, 0, c.canvas.width, H0)
    else {
      c.drawImage(this.base, -bx, 0)
      if (bx < 0) c.drawImage(this.base, 0, 0, 1, H0, 0, 0, -bx, H0)
      const right = this.base.width - bx
      if (right < c.canvas.width) c.drawImage(this.base, this.base.width - 1, 0, 1, H0, right, 0, c.canvas.width - right, H0)
    }
    c.setTransform(k, 0, 0, k, o, 0)
    if (this.stars.length) {
      c.fillStyle = '#fff'
      for (const s of this.stars) {
        const tw = 0.45 + 0.55 * Math.sin(time * 0.03 + s.p)
        c.globalAlpha = clamp(tw * (1 - s.y / 0.8), 0, 1)
        c.fillRect(s.x * cw, s.y * horizon, s.r, s.r)
      }
      c.globalAlpha = 1
    }
    if (this.stars.length && !this.air) {
      if (this.glowKey !== baseKey || !this.glow) {
        this.glowKey = baseKey
        const glow = (this.glow = sized(this.glow, W0, H0))
        const g = glow.getContext('2d')!
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.clearRect(0, 0, W0, H0)
        g.setTransform(k, 0, 0, k, 0, 0)
        this.paintGlow(g, cw, ch, sx, sy)
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.drawImage(this.glow, o, 0)
      c.setTransform(k, 0, 0, k, o, 0)
    }

    if (this.upper) {
      const uw = Math.max(cw, 600) * 1.2
      const drift = (time * 0.05) % uw
      const glowy = b.focal === 'aurora' || b.focal === 'twinmoons'
      c.globalAlpha = glowy ? 0.85 + Math.sin(time * 0.012) * 0.15 : 0.8
      if (b.stars) c.globalCompositeOperation = 'screen'
      const uh = Math.max(160, horizon * (glowy ? 0.68 : 0.5))
      const edge = o / k
      for (let i = -1; i < 2; i++) if (i * uw + drift < cw + edge && i * uw + drift + uw > -edge) this.sprite(c, this.upper, i * uw + drift, horizon * 0.02, uw, uh)
      if (b.focal === 'aurora') {
        c.globalAlpha = 0.45
        for (let i = -1; i < 3; i++) {
          const ux = i * uw - drift + uw * 0.37
          if (ux < cw + edge && ux + uw > -edge) this.sprite(c, this.upper, ux, horizon * 0.1, uw, uh * 0.8)
        }
      }
      c.globalCompositeOperation = 'source-over'
      c.globalAlpha = 1
    }

    if (this.twin) {
      const tx = sx - this.lightDir * R * 3.4
      const ty = sy + R * 1.3
      const tr = R * 0.55
      c.globalCompositeOperation = 'lighter'
      const tg = c.createRadialGradient(tx, ty, 0, tx, ty, tr * 4)
      tg.addColorStop(0, 'rgba(190,110,255,0.45)')
      tg.addColorStop(1, 'rgba(190,110,255,0)')
      c.fillStyle = tg
      c.fillRect(tx - tr * 4, ty - tr * 4, tr * 8, tr * 8)
      c.globalCompositeOperation = 'source-over'
      this.sprite(c, this.twin, tx - tr, ty - tr, tr * 2, tr * 2)
    }
    // Halo and bloom are pre-rendered sprites rather than per-frame gradients.
    c.globalCompositeOperation = 'lighter'
    if (this.halo) this.sprite(c, this.halo, sx - R * 10, sy - R * 10, R * 20, R * 20)
    const CR = R * 3.2
    if (this.corona && b.focal === 'twinmoons') this.sprite(c, this.corona, sx - CR, sy - CR, CR * 2, CR * 2)
    c.globalCompositeOperation = 'source-over'
    if (this.disc) this.sprite(c, this.disc, sx - R, sy - R, R * 2, R * 2)
    c.globalCompositeOperation = 'lighter'
    if (this.corona && b.focal === 'twinmoons') {
      // The near half of the ring passes in front of the planet.
      c.save()
      c.imageSmoothingEnabled = true
      c.translate(sx, sy)
      c.rotate(-0.32)
      c.beginPath()
      c.rect(-CR, 0, CR * 2, CR)
      c.clip()
      c.rotate(0.32)
      c.drawImage(this.corona, -CR, -CR, CR * 2, CR * 2)
      c.restore()
    } else if (this.corona) {
      c.globalAlpha = 0.7 + Math.sin(time * 0.015) * 0.1
      this.sprite(c, this.corona, sx - CR, sy - CR, CR * 2, CR * 2)
      c.globalAlpha = 1
    }
    if (!b.moon && this.halo) {
      c.globalAlpha = 0.7
      this.sprite(c, this.halo, sx - R * 4, sy - R * 4, R * 8, R * 8)
      c.globalAlpha = 1
    }
    c.globalCompositeOperation = 'source-over'
    c.imageSmoothingEnabled = true
  }

  /** Broad atmospheric scattering across the whole sky. */
  private paintGlow(c: CanvasRenderingContext2D, cw: number, ch: number, sx: number, sy: number, pad = 0) {
    const b = this.biome
    const wide = c.createRadialGradient(sx, sy, 0, sx, sy, Math.max(cw, ch) * 0.9)
    wide.addColorStop(0, rgba(b.glow, b.moon ? 0.2 : 0.34))
    wide.addColorStop(0.3, rgba(b.glow, 0.1))
    wide.addColorStop(1, rgba(b.glow, 0))
    c.fillStyle = wide
    c.fillRect(-pad, 0, cw + pad * 2, ch)
  }

  private paintMeteor(c: CanvasRenderingContext2D, cw: number, ch: number, time: number) {
    const b = this.biome
    if (b.stars) {
      const ph = time % 700
      if (ph < 30) {
        const sx0 = cw * (0.2 + ((time / 700) | 0) % 5 * 0.12)
        const sy0 = ch * 0.12
        c.strokeStyle = `rgba(255,255,255,${1 - ph / 30})`
        c.lineWidth = 1.5
        c.beginPath()
        c.moveTo(sx0 + ph * 8, sy0 + ph * 3)
        c.lineTo(sx0 + ph * 8 - 50, sy0 + ph * 3 - 19)
        c.stroke()
      }
    }
  }

  /** Advances the clouds and places them in device pixels. */
  private stepClouds(cam: Cam, wind: number, anchor: Cam, k: number) {
    const { cw, ch } = cam
    const cs = Math.max(anchor.scale, 0.55)
    const cox = anchor.ox + (cam.ox - anchor.ox) * 0.2
    const coy = anchor.oy + (cam.oy - anchor.oy) * 0.2
    const skyLift = Math.max(0, anchor.oy) / cs
    const left = W / 2 - SPAN / 2
    for (const cl of this.clouds) {
      cl.x += wind === 0 ? cl.v : wind * 0.06 * (cl.s + 0.3)
      if (cl.x > left + SPAN) cl.x -= SPAN
      if (cl.x < left) cl.x += SPAN
      cl.on = false
      const w = 360 * cl.s * cs * 0.75
      const h = 162 * cl.s * cs * 0.75
      let px = cox + cl.x * cs - w / 2
      if (cw < ch) {
        if (cl.i % 2) continue
        const loop = cw + w * 2
        px = ((((cl.x * cs * 0.5) % loop) + loop) % loop) - w + (cam.ox - anchor.ox) * 0.1
      }
      if (px > cw || px + w < 0) continue
      let py = coy + (cl.y - (cl.s > 0.9 ? skyLift * 0.45 : 0)) * cs - h / 2
      if (cw < ch) py = ch * (cl.s > 0.9 ? 0.12 + ((cl.y + 260) / 400) * 0.3 : 0.36 + (cl.y - 80) / 1200) + (cam.oy - anchor.oy) * 0.2
      if (py > ch || py + h < 0) continue
      const crop = this.crop(cl.img)
      const fx = (w * k) / cl.img.width
      const fy = (h * k) / cl.img.height
      const dw = Math.max(1, Math.round((crop.x1 - crop.x0) * fx))
      const dh = Math.max(1, Math.round((crop.y1 - crop.y0) * fy))
      if (!cl.plate || cl.plateW !== dw) {
        cl.plate = sized(cl.plate ?? null, dw, dh)
        cl.plateW = dw
        const g = cl.plate.getContext('2d')!
        g.clearRect(0, 0, dw, dh)
        g.imageSmoothingQuality = 'low'
        g.drawImage(cl.img, crop.x0, crop.y0, crop.x1 - crop.x0, crop.y1 - crop.y0, 0, 0, dw, dh)
      }
      cl.dw = dw
      cl.dh = cl.plate.height
      cl.dx = Math.round(px * k + crop.x0 * fx)
      cl.dy = Math.round(py * k + crop.y0 * fy)
      cl.on = true
    }
  }

  private drawClouds(c: CanvasRenderingContext2D, end = Infinity) {
    const alpha = this.biome.cloudAlpha
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.imageSmoothingEnabled = false
    for (const cl of this.clouds) {
      if (!cl.on || !cl.plate || cl.dy >= end) continue
      c.globalAlpha = cl.a * alpha
      const h = Math.min(cl.dh, end - cl.dy)
      c.drawImage(cl.plate, 0, 0, cl.dw, h, cl.dx, cl.dy, cl.dw, h)
    }
    c.restore()
  }

  private paintBirds(c: CanvasRenderingContext2D, cw: number, horizon: number, time: number) {
    const b = this.biome
    if (this.birds.length) {
      c.strokeStyle = b.id === 'mesa' ? 'rgba(60,20,40,0.55)' : 'rgba(30,40,55,0.5)'
      c.lineWidth = 1.3
      c.lineCap = 'round'
      c.beginPath()
      for (const bd of this.birds) {
        const bx = (((bd.x + time * 0.00012) % 1.2) - 0.1) * cw
        const by = bd.y * horizon + Math.sin(time * 0.01 + bd.p) * 6
        const flap = Math.sin(time * 0.16 + bd.p) * 3.5 * bd.s
        const sz = 6 * bd.s
        c.moveTo(bx - sz, by - flap)
        c.quadraticCurveTo(bx - sz / 2, by - 3 - flap * 0.4, bx, by)
        c.quadraticCurveTo(bx + sz / 2, by - 3 - flap * 0.4, bx + sz, by - flap)
      }
      c.stroke()
    }
  }

  private paintAir(c: CanvasRenderingContext2D, cam: Cam, time: number, anchor: Cam) {
    const b = this.biome
    const { cw } = cam
    const { horizon, sx, sy, R } = this.sun(cam, anchor)
    const k = (this.k = c.getTransform().a)
    this.ox = 0
    const W0 = c.canvas.width
    const H0 = c.canvas.height
    // Light shafts spill over the ranges.
    if (this.rays && b.focal !== 'twinmoons') {
      const rr = R * 18
      const rot = Math.sin(time * 0.002) * 0.05
      // The shafts turn so slowly that one prescaled copy serves until its rim moves a few pixels.
      const sunPx = Math.round(sx * k)
      const pad = cw >= cam.ch ? 0 : Math.ceil(W0 * 0.12)
      const floor = Math.min(H0, this.floor)
      const key = `${W0}x${H0}:${sy},${R},${floor}`
      if (key !== this.rayKey || !this.rayPlate || Math.abs(rot - this.rayRot) * rr * k > 6 || Math.abs(sunPx - this.raySun) > pad) {
        this.rayKey = key
        this.rayRot = rot
        this.raySun = sunPx
        const crop = this.crop(this.rays)
        const u = (rr * 2) / this.rays.width
        const slack = rr * 0.06
        const x0 = clamp(Math.floor((sx + (crop.x0 - 256) * u - slack) * k), -pad, W0 + pad)
        const x1 = clamp(Math.ceil((sx + (crop.x1 - 256) * u + slack) * k), -pad, W0 + pad)
        const y0 = clamp(Math.floor((sy + (crop.y0 - 256) * u - slack) * k), 0, floor)
        const y1 = clamp(Math.ceil((sy + (crop.y1 - 256) * u + slack) * k), 0, floor)
        const plate = (this.rayPlate = sized(this.rayPlate, Math.max(1, x1 - x0), Math.max(1, y1 - y0)))
        this.rayX = x0
        this.rayY = y0
        const g = plate.getContext('2d')!
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.clearRect(0, 0, plate.width, plate.height)
        g.setTransform(k, 0, 0, k, -x0, -y0)
        g.translate(sx, sy)
        g.rotate(rot)
        g.drawImage(this.rays, -rr, -rr, rr * 2, rr * 2)
      }
      c.save()
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.imageSmoothingEnabled = false
      c.globalAlpha = (b.moon ? 0.14 : 0.24) + Math.sin(time * 0.01) * 0.05
      c.globalCompositeOperation = 'screen'
      c.drawImage(this.rayPlate, this.rayX + sunPx - this.raySun, this.rayY)
      c.restore()
    }

    const top = horizon - 160 * anchor.scale
    const hh = 160 * anchor.scale + 40
    const key = `${W0}:${top},${hh},${k}`
    if (key !== this.hazeKey || !this.haze) {
      this.hazeKey = key
      const y0 = Math.floor(top * k)
      const plate = (this.haze = sized(this.haze, W0, Math.max(1, Math.ceil((top + hh) * k) - y0)))
      this.hazeY = y0
      const g = plate.getContext('2d')!
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, plate.width, plate.height)
      g.setTransform(k, 0, 0, k, 0, -y0)
      const hz = g.createLinearGradient(0, top, 0, horizon + 40)
      hz.addColorStop(0, rgba(b.haze, 0))
      hz.addColorStop(0.7, rgba(b.haze, Math.min(0.45, 0.22 * b.hazeAmt)))
      hz.addColorStop(1, rgba(b.haze, 0))
      g.fillStyle = hz
      g.fillRect(0, top, cw, hh)
    }
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.imageSmoothingEnabled = false
    c.drawImage(this.haze, 0, this.hazeY)
    c.restore()
  }

  /**
   * Renders the skyline as vectors at the canvas's own pixel density.
   * A fixed camera shares one cached image; a travelling camera keeps one image per range,
   * padded past the view so panning only shifts it, and redraws once a new zoom settles.
   */
  private drawRanges(c: CanvasRenderingContext2D, cam: Cam, anchor: Cam) {
    const { cw, ch } = cam
    const target = c.canvas
    const k = target.width / Math.max(1, cw)
    const view = `${cam.scale},${cam.ox},${cam.oy}`
    const moving = view !== this.lastView
    this.lastView = view
    const shared = cam.scale === anchor.scale && cam.ox === anchor.ox && cam.oy === anchor.oy && cw >= ch
    const placed = this.ridges.map((r) => {
      const rs = Math.max(anchor.scale + (cam.scale - anchor.scale) * r.depth, 0.6)
      const cx = cw / 2 + (cam.ox + (W / 2) * cam.scale - cw / 2) * r.depth
      const baseY = anchor.oy + r.y * anchor.scale + (cam.oy - anchor.oy) * r.depth * 0.5
      return { r, rs, x: cx + (r.x - W / 2) * rs, y: baseY - (rs - anchor.scale) * 300 }
    })
    const paintRange = (g: CanvasRenderingContext2D, r: Ridge, s: number, x0: number, x1: number, top: number) => {
      if (r.endless) {
        g.setTransform(s, 0, 0, s, -x0 * s, -top * s)
        r.draw(g, x0, x1, 1 / s)
        return
      }
      for (let t = Math.floor(x0 / r.w); t * r.w < x1; t++) {
        const o = t * r.w
        g.setTransform(s, 0, 0, s, (o - x0) * s, -top * s)
        r.draw(g, x0 - o, x1 - o, 1 / s)
      }
    }
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    if (shared) {
      const key = `${target.width}x${target.height}:${view}`
      let L = this.layers[0]
      if (!L || this.layers.length !== 1 || this.sharedKey !== key) {
        for (const o of this.layers) o.cv.width = o.cv.height = 0
        const spans = placed.map(({ r, rs, x, y }) => {
          const [top] = r.bounds(-x / rs, (cw - x) / rs)
          return y + top * rs
        })
        const last = placed[placed.length - 1]
        const y0 = clamp(Math.floor(Math.min(...spans) * k), 0, target.height - 1)
        const y1 = clamp(Math.ceil((last.y + last.r.h * last.rs) * k) + 1, y0 + 1, target.height)
        const [cv, g] = canvas(target.width, y1 - y0)
        for (const { r, rs, x, y } of placed) {
          const s = rs * k
          paintRange(g, r, s, -x / rs, (cw - x) / rs, (y0 / k - y) / rs)
          const fy = (y + r.h * rs) * k - y0
          g.setTransform(1, 0, 0, 1, 0, 0)
          g.fillStyle = r.color
          g.fillRect(0, fy - 1, cv.width, cv.height)
        }
        L = this.layers[0] = { cv, x0: 0, x1: 0, top: y0, bottom: y1, cover: 0, s: 0, k, cw }
        this.layers.length = 1
        this.sharedKey = key
      }
      c.drawImage(L.cv, 0, L.top)
      if (L.bottom < target.height) {
        c.fillStyle = this.ridges[this.ridges.length - 1].color
        c.fillRect(0, L.bottom, target.width, target.height - L.bottom)
      }
      c.restore()
      return
    }
    if (this.sharedKey) {
      for (const o of this.layers) o.cv.width = o.cv.height = 0
      this.layers = []
      this.sharedKey = ''
    }
    const slack = clamp((4608 / k - cw) / 2, 8, 64)
    placed.forEach(({ r, rs, x, y }, i) => {
      if (r.warm && cw < ch) {
        const reach = W * 0.5 * r.depth + cw / 2 / rs + 120
        r.warm(r.w / 2 - reach, r.w / 2 + reach, 1 / (rs * k))
      }
      // Left edge of the view in range units.
      const left = -x / rs
      const right = left + cw / rs
      const s = rs * k
      let L = this.layers[i]
      const sameScale = L && Math.abs(L.s - s) < 1e-4
      const ahead = placed[i + 1]
      const covered = !L || L.bottom >= r.h || (ahead ? ahead.y + L.cover * ahead.rs <= y + L.bottom * rs : y + L.bottom * rs >= ch)
      const fitsTop = !L || L.open || y + L.top * rs <= 0
      const inside = L && left >= L.x0 && right <= L.x1 && covered && fitsTop
      const reuse = inside && L.cw === cw && (sameScale || (moving && L.k === k && Math.abs(L.s / s - 1) < 0.35))
      if (!reuse) {
        const x0 = left - slack / rs
        const x1 = right + slack / rs
        const [peak, low] = r.bounds(x0, x1)
        const viewTop = -y / rs - 80
        const top = Math.max(peak, viewTop)
        let bottom = Math.min(r.h, (ch - y) / rs + 80)
        let cover = 0
        if (ahead) {
          // The next range hides everything below its lowest crest.
          const nl = (x + x0 * rs - ahead.x) / ahead.rs
          const nr = (x + x1 * rs - ahead.x) / ahead.rs
          cover = ahead.r.bounds(nl - 400, nr + 400)[1]
          const hidden = (ahead.y + cover * ahead.rs - y) / rs + 80
          bottom = clamp(Math.max(hidden, low), top + 1, r.h)
        }
        bottom = clamp(bottom, top + 1, Math.max(top + 1, r.h))
        const w = Math.ceil((x1 - x0) * s)
        const h = Math.ceil((bottom - top) * s)
        const cv = L?.cv ?? document.createElement('canvas')
        if (cv.width !== w) cv.width = w
        if (cv.height !== h) cv.height = h
        const g = cv.getContext('2d')!
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.clearRect(0, 0, w, h)
        paintRange(g, r, s, x0, x1, top)
        L = this.layers[i] = { cv, x0, x1, top, bottom, cover, s, k, cw, open: top === peak }
      }
      const dx = (x + L.x0 * rs) * k
      const dy = (y + L.top * rs) * k
      if (Math.abs(L.s - s) < 1e-4) {
        c.drawImage(L.cv, Math.round(dx), Math.round(dy))
      } else {
        const f = s / L.s
        c.drawImage(L.cv, dx, dy, L.cv.width * f, L.cv.height * f)
      }
      const fy = Math.round((y + L.bottom * rs) * k)
      if (fy < target.height) {
        c.fillStyle = r.color
        c.fillRect(0, fy - 1, target.width, target.height - fy + 1)
      }
    })
    c.restore()
  }

  /** Subtle lens ghosts drawn over the finished scene. */
  drawFlare(c: CanvasRenderingContext2D, cam: Cam, anchor: Cam) {
    const b = this.biome
    if (b.moon || !this.flare) return
    const { cw, ch } = cam
    const horizon = Math.max(ch * 0.45, Math.min(ch, anchor.oy + 420 * anchor.scale))
    const sx = this.sunX * cw + (cam.ox - anchor.ox) * 0.05
    const sy = Math.max(cw < ch ? 150 : 100, this.sunY * horizon)
    const R = Math.max(16, Math.min(44, Math.min(cw, ch) * 0.048)) * this.sunSize
    const dx = cw / 2 - sx
    const dy = ch / 2 - sy
    const k = c.getTransform().a
    const key = `${R},${k},${c.imageSmoothingQuality}`
    if (key !== this.flareKey) {
      for (const f of this.flares) release(f)
      this.flareKey = key
      this.flares = FLARES.map(([, s]) => {
        const d = Math.max(1, Math.round(R * s * 2 * k))
        const [img, g] = canvas(d, d)
        g.imageSmoothingQuality = c.imageSmoothingQuality
        g.drawImage(this.flare!, 0, 0, d, d)
        return img
      })
    }
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.imageSmoothingEnabled = false
    c.globalCompositeOperation = 'lighter'
    for (let i = 0; i < FLARES.length; i++) {
      const [t, , a] = FLARES[i]
      const img = this.flares[i]
      const x = Math.round((sx + dx * t) * k - img.width / 2)
      const y = Math.round((sy + dy * t) * k - img.height / 2)
      c.globalAlpha = a
      c.drawImage(img, x, y)
    }
    c.restore()
  }

  /** Advances the ambient particles in world space. */
  private stepMotes(x0: number, x1: number, y0: number, y1: number, time: number, wind: number) {
    const span = x1 - x0
    const speed = wind * 0.32
    const fall = MOTION[this.biome.moteKind]
    for (const m of this.motes) {
      m.x += speed * m.s + (wind === 0 ? Math.sin(time * 0.01 + m.p) * 0.15 + 0.05 : 0)
      m.y += fall * m.s + Math.sin(time * 0.03 + m.p) * 0.2
      if (m.x > x1 + 20) m.x -= span + 40
      if (m.x < x0 - 20) m.x += span + 40
      if (m.y > y1) m.y = y0
      if (m.y < y0 - 20) m.y = y1
    }
  }

  /** Ambient particles in world space. */
  drawMotes(c: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number, time: number, wind: number) {
    this.stepMotes(x0, x1, y0, y1, time, wind)
    this.paintMotes(c, x0, x1, y0, y1, time, wind)
  }

  private paintMotes(c: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number, time: number, wind: number) {
    const b = this.biome
    const span = x1 - x0
    const kind = b.moteKind
    const glowing = kind === 'firefly' || kind === 'ember'
    const t = c.getTransform()
    const s = t.a
    if (Math.abs(s - this.dotScale) > this.dotScale * 0.02 || this.moteCol !== b.mote) {
      for (const d of this.dots.values()) release(d)
      this.dots.clear()
      this.dotScale = s
      this.moteCol = b.mote
    }
    c.save()
    c.fillStyle = b.mote
    for (const m of this.motes) {
      const a = glowing ? 0.3 + 0.6 * Math.abs(Math.sin(time * 0.04 + m.p)) : 0.55 * m.s
      if (kind === 'leaf') {
        c.globalAlpha = Math.min(1, a)
        c.beginPath()
        c.ellipse(m.x, m.y, 2.2 * m.s, 1 * m.s * Math.abs(Math.sin(time * 0.05 + m.p)) + 0.2, time * 0.03 + m.p, 0, Math.PI * 2)
        c.fill()
        continue
      }
      const r = (kind === 'snow' ? 1.3 : 1) * m.s
      const q = Math.round(r * s * 4)
      let dot = this.dots.get(q)
      if (!dot) {
        const rr = q / 4
        const d = Math.ceil(rr * 2) + 2
        const [img, g] = canvas(d, d)
        g.fillStyle = b.mote
        g.beginPath()
        g.arc(d / 2, d / 2, rr, 0, Math.PI * 2)
        g.fill()
        dot = img
        this.dots.set(q, img)
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.globalAlpha = Math.min(1, a)
      c.drawImage(dot, Math.round(t.e + m.x * s - dot.width / 2), Math.round(t.f + m.y * s - dot.height / 2))
      if (glowing && this.fly) {
        c.setTransform(t)
        c.globalCompositeOperation = 'lighter'
        const fr = 4.5 * m.s
        c.globalAlpha = a * 0.5
        c.drawImage(this.fly, m.x - fr, m.y - fr, fr * 2, fr * 2)
        c.globalCompositeOperation = 'source-over'
      }
    }
    c.setTransform(t)
    c.globalAlpha = 1
    if (wind !== 0) {
      const dir = Math.sign(wind)
      const mag = Math.abs(wind)
      c.strokeStyle = 'rgba(255,255,255,0.16)'
      c.lineWidth = 1
      c.lineCap = 'round'
      c.beginPath()
      for (let i = 0; i < 10; i++) {
        const len = 20 + mag * 6
        const travel = (time * (1 + mag * 0.5) + i * 137) % (span + 200)
        const x = dir > 0 ? x0 - 100 + travel : x1 + 100 - travel
        const y = y0 + ((i * 97) % Math.max(1, y1 - y0))
        c.moveTo(x, y)
        c.quadraticCurveTo(x - (dir * len) / 2, y - 3, x - dir * len, y)
      }
      c.stroke()
    }
    c.restore()
  }
}

const FLARES = [
  [0.45, 0.5, 0.2],
  [0.8, 0.8, 0.13],
  [1.25, 0.35, 0.16],
  [1.6, 1.2, 0.08],
] as const
