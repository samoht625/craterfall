import { Rng, clamp } from '../../shared/math'
import { H, W } from '../../shared/terrain'
import { canvas, fbm, fbmTile, hash, hex, mix, noise, rgb, rgba, sample, type Biome, type RGB } from './biome'
import { LAGOON, paintLandmarks } from './landmarks'

interface Ridge {
  img: HTMLCanvasElement
  x: number
  y: number
  w: number
  h: number
  depth: number
  color: string
}

interface Cloud {
  x: number
  y: number
  s: number
  v: number
  img: HTMLCanvasElement
  a: number
  i: number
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

const SPAN = 3200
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
  private fog: HTMLCanvasElement | null = null
  private disc: HTMLCanvasElement | null = null
  private flare: HTMLCanvasElement | null = null
  private twin: HTMLCanvasElement | null = null
  private halo: HTMLCanvasElement | null = null
  private corona: HTMLCanvasElement | null = null
  private starfield: HTMLCanvasElement | null = null
  /** Horizontal direction toward the light: -1 left, 1 right. */
  get lightDir() {
    return this.sunX < 0.5 ? -1 : 1
  }

  setup(biome: Biome, seed: number) {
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
    const sprites = [0, 1, 2].map((k) => this.cloudSprite(seed + k * 97))
    this.upper = this.upperSky(seed)
    this.fog = this.fogSprite(seed)
    this.disc = this.discSprite()
    this.flare = this.flareSprite()
    this.twin = biome.focal === 'twinmoons' ? this.twinSprite() : null
    this.halo = this.haloSprite(biome.glow)
    this.corona = this.coronaSprite(seed)
    this.starfield = biome.stars ? this.starSprite(seed) : null
    this.ridges = biome.ridges.map((color, i) => this.ridge(color, i, rng, seed))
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
    const imgs = [this.fly, this.rays, this.upper, this.fog, this.disc, this.flare, this.twin, this.halo, this.corona, this.starfield, ...this.ridges.map((r) => r.img), ...this.clouds.map((c) => c.img)]
    for (const img of new Set(imgs)) if (img) img.width = img.height = 0
    this.fly = this.rays = this.upper = this.fog = this.disc = this.flare = this.twin = this.halo = this.corona = this.starfield = null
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

  private fogSprite(seed: number) {
    const w = 512
    const h = 96
    const [img, c] = canvas(w, h)
    const im = c.createImageData(w, h)
    const t = fbmTile(23, 4, 4)
    const col = hex(this.biome.haze)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const n = sample(t, (x >> 1) + seed, (y >> 0) + seed)
        const v = Math.sin((y / h) * Math.PI) * clamp((n - 0.3) * 2, 0, 1)
        const k = (y * w + x) * 4
        im.data[k] = col[0]
        im.data[k + 1] = col[1]
        im.data[k + 2] = col[2]
        im.data[k + 3] = v * 200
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

  private ridge(color: string, i: number, rng: Rng, seed: number): Ridge {
    const b = this.biome
    const h = 460
    const res = matchMedia('(pointer: coarse)').matches ? 0.6 : 0.75
    const iw = Math.round(SPAN * res)
    const ih = Math.round(h * res)
    const [img, c] = canvas(iw, ih)
    const base = [300, 330, 360, 395][i]
    const hills = b.ridgeStyle === 'hills'
    const style = b.ridgeStyle
    const shape = style === 'hills' ? 0.62 : style === 'terraces' ? 0.75 : style === 'spires' ? 1.1 : 1.05
    let amp = Math.min(270, [215, 155, 104, 66][i] * shape * this.skyline)
    if (b.landmark === 'lagoon') amp *= i === 0 ? 1.1 : 0.8
    const off = rng.range(0, 100)
    const mesa = b.ridgeStyle === 'mesa'
    const far = i < 2
    const peaks: { x: number; h: number; w: number; flat: number }[] = []
    for (let x = -200; x < SPAN + 200; x += rng.range(150, 300) * (1 - i * 0.12)) {
      peaks.push({ x, h: rng.range(0.45, 1) * amp, w: rng.range(220, 380) * (1 - i * 0.12), flat: rng.range(0.35, 0.6) })
    }
    const islands = b.landmark === 'lagoon' && i > 0
    const height = (x: number) => {
      let m = 0
      for (const p of peaks) {
        const d = Math.abs(x - p.x) / p.w
        if (d >= 1) continue
        let v: number
        if (mesa) {
          // Stepped buttes: a cliff band above a talus skirt.
          const e = (d - p.flat) / (1 - p.flat)
          v = e <= 0 ? 1 : e < 0.08 ? 1 - e * 5 : Math.max(0, 0.6 * (1 - (e - 0.08) / 0.92) ** 1.6)
        } else if (style === 'spires') {
          const q = 1 - d
          v = Math.pow(q, 2.6) + 0.25 * q
        } else if (!far || hills || style === 'terraces') v = Math.cos(d * Math.PI) * 0.5 + 0.5
        else v = Math.pow(1 - d, 1.5)
        m = Math.max(m, v * p.h)
      }
      const rolling = mesa || islands ? 0 : (fbm(x * 0.004 + off, i * 1.7, seed & 255, 3) - 0.3) * amp * 0.7
      const rough = (fbm(x * 0.03 + off, i * 3.1, seed & 255, 3) - 0.5) * (mesa ? 5 : far ? 26 : 12)
      let up = Math.max(m, rolling) + rough + 20
      if (islands) up = Math.max(0, (noise(x * 0.004 + off, i * 7, seed & 255) - 0.52) * 5 * amp) + rough * 0.3 + 10
      if (style === 'terraces' && i > 0) {
        const st = 9 + i * 3
        const q = up / st
        const fl = q - Math.floor(q)
        up = (Math.floor(q) + fl ** 4) * st
      }
      return base - up
    }
    const top = new Float32Array(iw)
    for (let x = 0; x < iw; x += 2) top[x] = height(x / res) * res
    top[iw - 1] = height((iw - 1) / res) * res
    for (let x = 1; x < iw - 1; x += 2) top[x] = (top[x - 1] + top[x + 1]) / 2
    const at = (x: number) => top[clamp((x * res) | 0, 0, iw - 1)] / res

    // Heightfield relief for shading.
    const t1 = fbmTile(41, 4, 5)
    const t2 = fbmTile(77, 8, 4)
    const im = c.createImageData(iw, ih)
    const d = im.data
    const body = hex(color)
    const glow = hex(b.glow)
    const haze = hex(b.haze)
    const dark = lerp3(body, hex(b.sky[0]), 0.35).map((v) => v * 0.72) as RGB
    const lit = lerp3(body, glow, b.moon ? 0.22 : 0.38)
    const snow = b.snow ? hex(b.snow) : null
    const snowDark = snow ? lerp3(snow, dark, 0.45) : null
    const L = this.lightDir
    const baseR = base * res
    const topR = (base - amp - 20) * res
    const so = (seed + i * 61) & 255
    const smooth = new Float32Array(iw)
    for (let x = 0; x < iw; x++) {
      let acc = 0
      for (let k = -8; k <= 8; k += 4) acc += top[clamp(x + k, 0, iw - 1)]
      smooth[x] = acc / 5
    }
    const contrast = [0.7, 0.95, 0.9, 0.8][i]
    const leaf = b.woods.color
    const leafy = b.woods.kind === 'pine' || b.woods.kind === 'round' || b.woods.kind === 'palm'
    // Each farther range dissolves further into the haze.
    const atmos = [0.32, 0.2, 0.09, 0][i] * b.hazeAmt
    const vein = b.geology === 'basalt' ? [255, 120, 40] as RGB : b.geology === 'alien' ? [70, 255, 220] as RGB : null
    for (let x = 0; x < iw; x++) {
      const yt = top[x]
      const xl = clamp(x - 10, 0, iw - 1)
      const xr = clamp(x + 10, 0, iw - 1)
      const slope = (smooth[xr] - smooth[xl]) / 20
      // slope > 0 means the surface descends to the right.
      for (let y = Math.max(0, Math.floor(yt)); y < ih; y++) {
        const depth = y - yt
        // Warp the relief downward along the slope to suggest gullies.
        const gx = mesa ? (x * 1.5) | 0 : (x + depth * 0.25 * L) | 0
        const gy = mesa ? (y * 3) | 0 : (y * 0.55) | 0
        const n1 = sample(t1, gx + so, gy + so)
        const n1r = sample(t1, gx + so + L * 2, gy + so - 1)
        const n2 = sample(t2, x * 2 + so, y + so)
        let facet = (n1 - n1r) * 9 + (slope * L) * 1.6 * Math.exp(-depth / 90)
        if (mesa) facet = (n1 - n1r) * 5 + slope * L * 2.2
        const f = clamp(0.5 + facet * contrast, 0, 1)
        let r: number
        let g: number
        let bl: number
        if (f < 0.5) {
          const k = f * 2
          r = dark[0] + (body[0] - dark[0]) * k
          g = dark[1] + (body[1] - dark[1]) * k
          bl = dark[2] + (body[2] - dark[2]) * k
        } else {
          const k = (f - 0.5) * 2
          r = body[0] + (lit[0] - body[0]) * k
          g = body[1] + (lit[1] - body[1]) * k
          bl = body[2] + (lit[2] - body[2]) * k
        }
        if (mesa) {
          const band = Math.sin(y * 0.35 + n1 * 4) > 0.7 ? 0.9 : Math.sin(y * 0.9) > 0.85 ? 1.05 : 1
          r *= band
          g *= band
          bl *= band
        }
        if (snow && snowDark && (far || b.id === 'arctic')) {
          const line = (y - topR) / (baseR - topR)
          const cover = clamp((0.62 - line + (n1 - 0.5) * 0.8 + (n2 - 0.5) * 0.3) * 4, 0, 1) * (Math.abs(slope) > 1.6 ? 0.5 : 1) * (i === 0 ? 1 : 0.8)
          if (cover > 0) {
            const sr = snowDark[0] + (snow[0] - snowDark[0]) * f
            const sg = snowDark[1] + (snow[1] - snowDark[1]) * f
            const sb = snowDark[2] + (snow[2] - snowDark[2]) * f
            r += (sr - r) * cover
            g += (sg - g) * cover
            bl += (sb - bl) * cover
          }
        }
        if (style === 'terraces' && i > 0) {
          const tk = ((y / res + n1 * 3) % (9 + i * 3)) < 1.6 ? 1.12 : 1
          r *= tk
          g *= tk
          bl *= tk
        }
        if (vein && i > 0) {
          const vk = clamp(1 - Math.abs(n1 - 0.5) * 90, 0, 1) * 0.3 * (depth > 4 ? 1 : 0)
          r += (vein[0] - r) * vk
          g += (vein[1] - g) * vk
          bl += (vein[2] - bl) * vk
        }
        if (leafy && !far && b.dressing !== 'snow') {
          // Patchy woodland on the mid hills.
          const wood = clamp((sample(t1, x + 100 + so, (y * 1.4) | 0) - 0.5) * 6, 0, 1)
          const k = wood * (0.25 + i * 0.08)
          r += (leaf[0] - r) * k
          g += (leaf[1] - g) * k
          bl += (leaf[2] - bl) * k
        }
        // Atmospheric fade toward the foot of the range.
        const hz = Math.min(1, atmos + clamp((y - (baseR - 110 * res)) / (ih - baseR + 110 * res), 0, 1) * (0.68 - i * 0.1))
        const rim = depth < 2 ? (2 - depth) * 0.12 : 0
        r += (glow[0] - r) * rim
        g += (glow[1] - g) * rim
        bl += (glow[2] - bl) * rim
        const o = (y * iw + x) * 4
        d[o] = r + (haze[0] - r) * hz
        d[o + 1] = g + (haze[1] - g) * hz
        d[o + 2] = bl + (haze[2] - bl) * hz
        d[o + 3] = depth < 1 ? 120 : 255
      }
    }
    c.putImageData(im, 0, 0)
    c.scale(res, res)
    paintLandmarks(c, b, i, color, SPAN, at, new Rng(seed + i * 131), L)
    if (i >= 2 && leafy) {
      const tr = new Rng(seed + i)
      const count = i === 3 ? 1400 : 700
      for (let k = 0; k < count; k++) {
        const x = tr.range(0, SPAN)
        if (!islands && noise(x * 0.012, i * 5) < 0.47) continue
        const y = at(x) + tr.range(2, i === 3 ? 40 : 22)
        if (islands && (y > LAGOON[i] - 2 || tr.next() < 0.3)) continue
        const th = tr.range(6, 13) * (i === 3 ? 1.15 : 0.75)
        const tc = b.woods.accent && tr.next() < 0.45 ? b.woods.accent : leaf
        const tint = islands || b.woods.kind === 'round' ? tc : dark
        const sh = rgb(lerp3(lerp3(tint, dark, 0.35), body, tr.range(0, 0.4)))
        const li = rgb(lerp3(lerp3(tint, body, 0.3), lit, 0.55))
        if (b.woods.kind === 'palm') {
          c.strokeStyle = sh
          c.lineWidth = th * 0.1
          const hgt = th * 1.5
          c.beginPath()
          c.moveTo(x, y)
          c.quadraticCurveTo(x + 1, y - hgt * 0.6, x + hgt * 0.15, y - hgt)
          for (let f = 0; f < 5; f++) {
            const a = Math.PI + 0.3 + f * 0.63
            c.moveTo(x + hgt * 0.15, y - hgt)
            c.quadraticCurveTo(x + hgt * 0.15 + Math.cos(a) * hgt * 0.3, y - hgt - hgt * 0.2, x + hgt * 0.15 + Math.cos(a) * hgt * 0.5, y - hgt + hgt * 0.1)
          }
          c.stroke()
        } else if (b.woods.kind === 'round' || (b.id === 'highland' && tr.next() < 0.35)) {
          c.fillStyle = sh
          c.beginPath()
          c.arc(x, y - th * 0.45, th * 0.38, 0, Math.PI * 2)
          c.arc(x + th * 0.25, y - th * 0.3, th * 0.28, 0, Math.PI * 2)
          c.arc(x - th * 0.22, y - th * 0.28, th * 0.28, 0, Math.PI * 2)
          c.fill()
          c.fillStyle = li
          c.beginPath()
          c.arc(x + L * th * 0.12, y - th * 0.58, th * 0.2, 0, Math.PI * 2)
          c.fill()
        } else {
          c.fillStyle = sh
          c.beginPath()
          for (let tier = 0; tier < 3; tier++) {
            const ty = y - th + tier * th * 0.25
            const tw = th * (0.18 + tier * 0.08)
            c.moveTo(x, ty)
            c.lineTo(x + tw, ty + th * 0.45)
            c.lineTo(x - tw, ty + th * 0.45)
          }
          c.fill()
          c.fillStyle = b.id === 'arctic' ? rgba('#f0f6fa', 0.5) : li
          c.beginPath()
          c.moveTo(x, y - th)
          c.lineTo(x + L * th * 0.22, y - th * 0.4)
          c.lineTo(x, y - th * 0.4)
          c.fill()
        }
      }
    }
    if (i === 3 && mesa) {
      c.fillStyle = rgb(lerp3(dark, body, 0.2))
      for (let x = 0; x < SPAN; x += rng.range(30, 120)) {
        const y = at(x) + 3
        const hh = rng.range(6, 12)
        c.fillRect(x, y - hh, 2, hh)
        c.fillRect(x - 2.5, y - hh * 0.6, 7, 1.6)
      }
    }
    // Blend the bottom edge into a flat foot color.
    const foot = islands ? hex('#6ae8e0') : lerp3(body, haze, Math.min(1, atmos + 0.68 - i * 0.1))
    const fg = c.createLinearGradient(0, h - 60, 0, h)
    fg.addColorStop(0, rgb(foot, 0))
    fg.addColorStop(1, rgb(foot, 1))
    c.fillStyle = fg
    c.fillRect(0, h - 60, SPAN, 60)
    return { img, x: W / 2 - SPAN / 2, y: [20, 40, 60, 80][i], w: SPAN, h, depth: [0.08, 0.24, 0.46, 0.74][i], color: rgb(foot) }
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

  /** Draws in CSS pixel space. */
  draw(c: CanvasRenderingContext2D, cam: Cam, time: number, wind: number, anchor: Cam) {
    const b = this.biome
    const { cw, ch } = cam
    const horizon = Math.max(ch * 0.45, Math.min(ch, anchor.oy + 420 * anchor.scale))
    const g = c.createLinearGradient(0, 0, 0, horizon)
    g.addColorStop(0, b.sky[0])
    g.addColorStop(0.38, b.sky[1])
    g.addColorStop(0.72, b.sky[2])
    g.addColorStop(1, b.sky[3])
    c.fillStyle = g
    c.fillRect(0, 0, cw, ch)

    if (this.starfield) c.drawImage(this.starfield, 0, 0, cw, horizon)
    for (const s of this.stars) {
      const tw = 0.45 + 0.55 * Math.sin(time * 0.03 + s.p)
      c.fillStyle = `rgba(255,255,255,${tw * (1 - s.y / 0.8)})`
      c.fillRect(s.x * cw, s.y * horizon, s.r, s.r)
    }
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

    const unit = Math.min(cw, ch)
    const sx = this.sunX * cw + (cam.ox - anchor.ox) * 0.05
    const sy = Math.max(cw < ch ? 150 : 100, this.sunY * horizon)
    const R = Math.max(16, Math.min(44, unit * 0.048)) * this.sunSize
    // Broad atmospheric scattering across the whole sky.
    const wide = c.createRadialGradient(sx, sy, 0, sx, sy, Math.max(cw, ch) * 0.9)
    wide.addColorStop(0, rgba(b.glow, b.moon ? 0.2 : 0.34))
    wide.addColorStop(0.3, rgba(b.glow, 0.1))
    wide.addColorStop(1, rgba(b.glow, 0))
    c.fillStyle = wide
    c.fillRect(0, 0, cw, ch)

    if (this.upper) {
      const uw = Math.max(cw, 600) * 1.2
      const drift = (time * 0.05) % uw
      const glowy = b.focal === 'aurora' || b.focal === 'twinmoons'
      c.globalAlpha = glowy ? 0.85 + Math.sin(time * 0.012) * 0.15 : 0.8
      if (b.stars) c.globalCompositeOperation = 'screen'
      const uh = Math.max(160, horizon * (glowy ? 0.68 : 0.5))
      for (let k = -1; k < 2; k++) c.drawImage(this.upper, k * uw + drift, horizon * 0.02, uw, uh)
      if (b.focal === 'aurora') {
        c.globalAlpha = 0.45
        for (let k = -1; k < 3; k++) c.drawImage(this.upper, k * uw - drift + uw * 0.37, horizon * 0.1, uw, uh * 0.8)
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
      c.drawImage(this.twin, tx - tr, ty - tr, tr * 2, tr * 2)
    }
    // Halo and bloom are pre-rendered sprites rather than per-frame gradients.
    c.globalCompositeOperation = 'lighter'
    if (this.halo) c.drawImage(this.halo, sx - R * 10, sy - R * 10, R * 20, R * 20)
    const CR = R * 3.2
    if (this.corona && b.focal === 'twinmoons') c.drawImage(this.corona, sx - CR, sy - CR, CR * 2, CR * 2)
    c.globalCompositeOperation = 'source-over'
    if (this.disc) c.drawImage(this.disc, sx - R, sy - R, R * 2, R * 2)
    c.globalCompositeOperation = 'lighter'
    if (this.corona && b.focal === 'twinmoons') {
      // The near half of the ring passes in front of the planet.
      c.save()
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
      c.drawImage(this.corona, sx - CR, sy - CR, CR * 2, CR * 2)
      c.globalAlpha = 1
    }
    if (!b.moon && this.halo) {
      c.globalAlpha = 0.7
      c.drawImage(this.halo, sx - R * 4, sy - R * 4, R * 8, R * 8)
      c.globalAlpha = 1
    }
    c.globalCompositeOperation = 'source-over'

    const cs = Math.max(anchor.scale, 0.55)
    const cox = anchor.ox + (cam.ox - anchor.ox) * 0.2
    const coy = anchor.oy + (cam.oy - anchor.oy) * 0.2
    const skyLift = Math.max(0, anchor.oy) / cs
    for (const cl of this.clouds) {
      cl.x += wind === 0 ? cl.v : wind * 0.06 * (cl.s + 0.3)
      const left = W / 2 - SPAN / 2
      if (cl.x > left + SPAN) cl.x -= SPAN
      if (cl.x < left) cl.x += SPAN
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
      c.globalAlpha = cl.a * b.cloudAlpha
      c.drawImage(cl.img, px, py, w, h)
    }
    c.globalAlpha = 1

    for (let i = 0; i < this.ridges.length; i++) {
      const r = this.ridges[i]
      const s = anchor.scale + (cam.scale - anchor.scale) * r.depth
      const rs = Math.max(s, 0.6)
      const cx = cw / 2 + (cam.ox + (W / 2) * cam.scale - cw / 2) * r.depth
      const baseY = anchor.oy + r.y * anchor.scale + (cam.oy - anchor.oy) * r.depth * 0.5
      const x = cx + (r.x - W / 2) * rs
      const y = baseY - (rs - anchor.scale) * 300
      const w = r.w * rs
      const h = r.h * rs
      c.drawImage(r.img, x, y, w, h)
      if (x > 0) c.drawImage(r.img, x - w, y, w, h)
      if (x + w < cw) c.drawImage(r.img, x + w, y, w, h)
      c.fillStyle = r.color
      c.fillRect(0, y + h - 1, cw, ch)
      if (this.fog && i < 3) {
        const fw = Math.max(cw, 700)
        const fh = 90 * rs
        const off = (((time * (0.12 + i * 0.06) + wind * 0.1 * time * 0.1 + i * 200) % fw) + fw) % fw
        c.globalAlpha = Math.min(1, (0.5 - i * 0.08) * b.hazeAmt)
        const fy = y + (250 + i * 34) * rs
        c.drawImage(this.fog, off - fw, fy, fw, fh)
        c.drawImage(this.fog, off, fy, fw, fh)
        c.globalAlpha = 1
      }
    }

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

    // Light shafts spill over the ranges.
    if (this.rays && b.focal !== 'twinmoons') {
      c.save()
      c.globalAlpha = (b.moon ? 0.14 : 0.24) + Math.sin(time * 0.01) * 0.05
      c.globalCompositeOperation = 'screen'
      c.translate(sx, sy)
      c.rotate(Math.sin(time * 0.002) * 0.05)
      const rr = R * 18
      c.drawImage(this.rays, -rr, -rr, rr * 2, rr * 2)
      c.restore()
    }

    const hz = c.createLinearGradient(0, horizon - 160 * anchor.scale, 0, horizon + 40)
    hz.addColorStop(0, rgba(b.haze, 0))
    hz.addColorStop(0.7, rgba(b.haze, Math.min(0.45, 0.22 * b.hazeAmt)))
    hz.addColorStop(1, rgba(b.haze, 0))
    c.fillStyle = hz
    c.fillRect(0, horizon - 160 * anchor.scale, cw, 160 * anchor.scale + 40)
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
    c.save()
    c.globalCompositeOperation = 'lighter'
    for (const [k, s, a] of [[0.45, 0.5, 0.2], [0.8, 0.8, 0.13], [1.25, 0.35, 0.16], [1.6, 1.2, 0.08]]) {
      const r = R * s
      c.globalAlpha = a
      c.drawImage(this.flare, sx + dx * k - r, sy + dy * k - r, r * 2, r * 2)
    }
    c.restore()
  }

  /** Ambient particles in world space. */
  drawMotes(c: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number, time: number, wind: number) {
    const b = this.biome
    const span = x1 - x0
    const speed = wind * 0.32
    c.save()
    for (const m of this.motes) {
      m.x += speed * m.s + (wind === 0 ? Math.sin(time * 0.01 + m.p) * 0.15 + 0.05 : 0)
      const fall = MOTION[b.moteKind]
      m.y += fall * m.s + Math.sin(time * 0.03 + m.p) * 0.2
      if (m.x > x1 + 20) m.x -= span + 40
      if (m.x < x0 - 20) m.x += span + 40
      if (m.y > y1) m.y = y0
      if (m.y < y0 - 20) m.y = y1
      const glowing = b.moteKind === 'firefly' || b.moteKind === 'ember'
      const a = glowing ? 0.3 + 0.6 * Math.abs(Math.sin(time * 0.04 + m.p)) : 0.55 * m.s
      c.fillStyle = rgba(b.mote, Math.min(1, a))
      if (b.moteKind === 'leaf') {
        c.beginPath()
        c.ellipse(m.x, m.y, 2.2 * m.s, 1 * m.s * Math.abs(Math.sin(time * 0.05 + m.p)) + 0.2, time * 0.03 + m.p, 0, Math.PI * 2)
        c.fill()
      } else {
        c.beginPath()
        c.arc(m.x, m.y, (b.moteKind === 'snow' ? 1.3 : 1) * m.s, 0, Math.PI * 2)
        c.fill()
        if (glowing) {
          c.globalCompositeOperation = 'lighter'
          const r = 4.5 * m.s
          c.globalAlpha = a * 0.5
          if (this.fly) c.drawImage(this.fly, m.x - r, m.y - r, r * 2, r * 2)
          c.globalAlpha = 1
          c.globalCompositeOperation = 'source-over'
        }
      }
    }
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
