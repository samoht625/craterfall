import { canvas, hex, mix, rgba, type Biome, type RGB } from './biome'
import { clamp01, look, noiseTiles, seeded, smooth } from './fx-noise'
import { FIRE_RAMP, colorize, fireball, flameField, mushroomField, puffField, ramp, type Field, type RGB3 } from './fx-volume'

type Img = HTMLCanvasElement
type Ctx = CanvasRenderingContext2D
const TAU = Math.PI * 2

/** Bounded cache; evicted sprites are simply dropped for the collector. */
class Cache<T> {
  private m = new Map<string, T>()
  constructor(private max: number) {}
  get(key: string, make: () => T): T {
    let v = this.m.get(key)
    if (v === undefined) {
      if (this.m.size >= this.max) this.m.delete(this.m.keys().next().value!)
      v = make()
      this.m.set(key, v)
    }
    return v
  }
}

function once<T>(make: () => T): () => T {
  let v: T | undefined
  return () => (v ??= make())
}

const mixc = (a: RGB3, b: RGB3, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const css = (c: RGB3, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`
const WHITE: RGB3 = [255, 255, 255]

/** Lifts dark or washed colors so energy effects stay vivid. */
function vivid(color: string, rich = false): RGB {
  const [r, g, b] = hex(color)
  const hi = Math.max(r, g, b, 1)
  const lo = Math.min(r, g, b)
  const k = hi < 200 ? 200 / hi : 1
  // With `rich`, pastel colors gain saturation so overlapping bursts keep their hue.
  const chroma = (hi - lo) / hi
  const boost = rich && chroma > 0.1 && chroma < 0.5 ? Math.min(2.2, 0.5 / chroma) : 1
  const f = (v: number) => Math.max(0, Math.min(255, (hi - (hi - v) * boost) * k))
  return [f(r), f(g), f(b)]
}

function pixels(w: number, h: number, fn: (u: number, v: number, o: Float32Array) => void): Img {
  const [img, c] = canvas(w, h)
  const im = c.createImageData(w, h)
  const d = im.data
  const o = new Float32Array(4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      o[0] = o[1] = o[2] = 255
      o[3] = 0
      fn(((x + 0.5) / w) * 2 - 1, ((y + 0.5) / h) * 2 - 1, o)
      const i = (y * w + x) * 4
      d[i] = o[0]
      d[i + 1] = o[1]
      d[i + 2] = o[2]
      d[i + 3] = o[3] * 255
    }
  c.putImageData(im, 0, 0)
  return img
}

function paint(w: number, h: number, fn: (c: Ctx) => void): Img {
  const [img, c] = canvas(w, h)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  fn(c)
  return img
}

function fromField(f: Field, dark: RGB3, light: RGB3, table: Uint8ClampedArray | null, alpha = 1, emit = 1): Img {
  const [img, c] = canvas(f.n, f.n)
  const im = c.createImageData(f.n, f.n)
  colorize(f, im.data, dark, light, table, alpha, emit)
  c.putImageData(im, 0, 0)
  return img
}

/** Recolors a white master sprite. */
function tint(src: Img, color: string | RGB3, white = 0): Img {
  const col = typeof color === 'string' ? hex(color) : color
  return paint(src.width, src.height, (c) => {
    c.drawImage(src, 0, 0)
    c.globalCompositeOperation = 'source-in'
    c.fillStyle = css(mixc(col, WHITE, white))
    c.fillRect(0, 0, src.width, src.height)
  })
}

function radial(c: Ctx, x: number, y: number, r: number, stops: [number, string][]) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  for (const [o, s] of stops) g.addColorStop(o, s)
  c.fillStyle = g
  c.fillRect(x - r, y - r, r * 2, r * 2)
}

// ---------- light ----------

const glows = new Cache<Img>(160)
/** The familiar hot-centered glow used across the scene. */
export const glowSprite = (color: string) =>
  glows.get(color, () =>
    paint(64, 64, (c) =>
      radial(c, 32, 32, 32, [
        [0, 'rgba(255,255,255,0.95)'],
        [0.12, rgba(color, 0.85)],
        [0.45, rgba(color, 0.3)],
        [1, rgba(color, 0)],
      ]),
    ),
  )

const halos = new Cache<Img>(96)
/** Colored light with a smooth falloff and no white core. */
export const haloSprite = (color: string) =>
  halos.get(color, () =>
    paint(64, 64, (c) => {
      const stops: [number, string][] = []
      for (let i = 0; i <= 8; i++) {
        const t = i / 8
        stops.push([t, rgba(color, Math.round((1 - t) ** 2.2 * (1 - t * t) * 1000) / 1000)])
      }
      radial(c, 32, 32, 32, stops)
    }),
  )

const stars = new Cache<Img>(64)
/** Four-point glint. */
export const starSprite = (color: string) =>
  stars.get(color, () =>
    paint(48, 48, (c) => {
      radial(c, 24, 24, 14, [
        [0, 'rgba(255,255,255,1)'],
        [0.3, rgba(color, 0.6)],
        [1, rgba(color, 0)],
      ])
      c.translate(24, 24)
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2)
        const g = c.createLinearGradient(0, 0, 23, 0)
        g.addColorStop(0, 'rgba(255,255,255,1)')
        g.addColorStop(0.4, rgba(color, 0.8))
        g.addColorStop(1, rgba(color, 0))
        c.fillStyle = g
        c.beginPath()
        c.moveTo(0, -2.6)
        c.quadraticCurveTo(6, -0.8, 23, 0)
        c.quadraticCurveTo(6, 0.8, 0, 2.6)
        c.fill()
      }
    }),
  )

const flares = new Cache<Img>(48)
/** Burst of tapered light rays around a hot center. */
export const flareSprite = (color: string) =>
  flares.get(color, () =>
    paint(128, 128, (c) => {
      const rnd = seeded(77)
      c.translate(64, 64)
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU + rnd() * 0.4
        const L = i % 2 ? 30 + rnd() * 16 : 46 + rnd() * 17
        const w = 2.5 + rnd() * 3.5
        c.save()
        c.rotate(a)
        const g = c.createLinearGradient(0, 0, L, 0)
        g.addColorStop(0, 'rgba(255,255,255,0.95)')
        g.addColorStop(0.35, rgba(color, 0.7))
        g.addColorStop(1, rgba(color, 0))
        c.fillStyle = g
        c.beginPath()
        c.moveTo(0, -w)
        c.lineTo(L, 0)
        c.lineTo(0, w)
        c.fill()
        c.restore()
      }
      radial(c, 0, 0, 34, [
        [0, 'rgba(255,255,255,1)'],
        [0.25, rgba(mix(color, '#ffffff', 0.5), 0.8)],
        [0.6, rgba(color, 0.25)],
        [1, rgba(color, 0)],
      ])
    }),
  )

// ---------- shockwaves ----------

/** White masters the GPU tints itself. */
export const haloMaster = () => haloSprite('#ffffff')

export const shockMaster = once(() => {
  const T = noiseTiles()
  return pixels(160, 160, (u, v, o) => {
    const d = Math.sqrt(u * u + v * v)
    if (d < 0.45 || d > 1) return
    const a = Math.atan2(v, u) / TAU + 0.5
    const n1 = look(T.soft, a * 128, 20)
    const n2 = look(T.turb, a * 256, d * 30)
    const front = 0.91 + (n1 - 0.5) * 0.05
    const x = front - d
    // A tight leading edge trailing off inward.
    const prof = x < 0 ? Math.exp(-((x / 0.028) ** 2)) : Math.exp(-x / 0.16) * 0.65 + Math.exp(-x / 0.04) * 0.5
    const arcs = smooth(0.25, 0.65, n1) * 0.7 + 0.3
    o[3] = clamp01(prof * arcs * (0.8 + n2 * 0.7)) * smooth(0.45, 0.65, d) * smooth(1, 0.97, d)
  })
})
const shocks = new Cache<Img>(48)
export const shockSprite = (color: string) => shocks.get(color, () => tint(shockMaster(), color, 0.35))

/** Soft smoke ring seen edge-on. */
export const vaporRing = once(() => {
  const T = noiseTiles()
  return pixels(96, 96, (u, v, o) => {
    const d = Math.sqrt(u * u + v * v)
    const n = look(T.curl, u * 50 + 60, v * 50 + 60)
    const prof = Math.exp(-(((d - 0.68 + (n - 0.5) * 0.12) / 0.13) ** 2))
    const l = 200 + 55 * clamp01(0.5 - v * 0.6)
    o[0] = l
    o[1] = l * 0.98
    o[2] = l * 0.96
    o[3] = clamp01(prof * (0.4 + n)) * smooth(1, 0.9, d)
  })
})

// ---------- fire and smoke ----------

const FIRE_FRAMES = 16
const FIRE_N = 112
const SOOT_DARK: RGB3 = [30, 26, 30]
const SOOT_LIGHT: RGB3 = [128, 116, 112]

/** A flipbook whose frames can be prepared a few at a time. */
class Book {
  private frames: (Img | undefined)[]
  private next = 0
  constructor(
    readonly length: number,
    private make: (i: number) => Img,
  ) {
    this.frames = new Array(length)
  }
  get(i: number) {
    return (this.frames[i] ??= this.make(i))
  }
  /** Prepares one more frame. Returns false once complete. */
  step() {
    while (this.next < this.length && this.frames[this.next]) this.next++
    if (this.next >= this.length) return false
    made(this.get(this.next++))
    return true
  }
}

function fireBook(seed: number) {
  let gen: ((t: number) => Field) | null = null
  return new Book(FIRE_FRAMES, (i) => {
    gen ??= fireball(seed, FIRE_N)
    return fromField(gen(i / (FIRE_FRAMES - 1)), SOOT_DARK, SOOT_LIGHT, FIRE_RAMP, 0.92)
  })
}
export const fireBooks = [fireBook(3), fireBook(21)]

const MUSH_FRAMES = 14
export const mushBook = new Book(MUSH_FRAMES, (i) => fromField(mushroomField(168, i / (MUSH_FRAMES - 1)), [44, 36, 38], [176, 158, 148], FIRE_RAMP, 0.96))

/** Glowing billows for secondary fire. */
export const flamePuffs = once(() => [0.8, 0.68, 0.56, 0.44, 0.32].map((temp, i) => fromField(puffField(9, 64, i * 0.18, temp), SOOT_DARK, SOOT_LIGHT, FIRE_RAMP, 0.85)))

export const flames = once(() => Array.from({ length: 8 }, (_, i) => fromField(flameField(48, i / 8), SOOT_DARK, SOOT_LIGHT, FIRE_RAMP, 0.95)))

const PUFFS = 3
export const PUFF_STAGES = 3
const puffFields = once(() => {
  const out: Field[] = []
  for (let p = 0; p < PUFFS; p++) for (let s = 0; s < PUFF_STAGES; s++) out.push(puffField(5 + p * 13, 72, s / (PUFF_STAGES - 1)))
  return out
})

/** Smoke and dust puffs lit to suit a biome. Index = variant * PUFF_STAGES + stage. */
export interface Atmosphere {
  smoke: Img[]
  soot: Img[]
  dust: Img[]
  steam: Img[]
  clods: string[]
  rocks: Img[]
  /** Strength of cast light: stronger at night. */
  night: number
}
const atmospheres = new Cache<Atmosphere>(4)
export function atmosphere(b: Biome): Atmosphere {
  return atmospheres.get(`${b.id}:${b.dirt}:${b.sun}:${b.haze}`, () => {
    const night = b.moon || b.stars
    const sun = hex(b.sun)
    const haze = hex(b.haze)
    const shade = hex(b.ridges[3])
    const F = puffFields()
    const set = (dark: RGB3, light: RGB3, a: number) => F.map((f) => fromField(f, dark, light, null, a))
    const dark = mixc(mixc([38, 35, 40], shade, 0.3), [0, 0, 0], 0.1)
    const light = night ? mixc(mixc([150, 146, 150], haze, 0.35), sun, 0.1) : mixc(mixc([196, 188, 182], sun, 0.3), haze, 0.15)
    const d = mixc(b.dirt, [150, 105, 65], night ? 0.3 : 0.1)
    const dustLight = mixc(mixc(d, [255, 240, 220], night ? 0.3 : 0.42), haze, 0.12)
    const dustDark = mixc(mixc(d, [20, 14, 12], 0.5), shade, 0.2)
    const rock = b.rock
    return {
      smoke: set(dark, light, 0.95),
      soot: set(mixc(dark, [0, 0, 0], 0.4), mixc(light, [70, 60, 58], 0.55), 0.95),
      dust: set(dustDark, dustLight, 0.9),
      steam: set(mixc(dark, light, 0.55), mixc(light, WHITE, night ? 0.3 : 0.6), 0.85),
      clods: [css(mixc(b.soil[0], [0, 0, 0], 0.25)), css(d), css(mixc(d, [255, 235, 210], 0.25))],
      rocks: [0, 1, 2, 3].map((i) => rockSprite(i < 2 ? mixc(rock, d, 0.3) : mixc(d, rock, 0.25), i)),
      night: night ? 1.35 : 0.85,
    }
  })
}

const vapors = new Cache<Img[]>(40)
/** Colored vapor: mist, fumes, frost. */
export const vapor = (color: string) =>
  vapors.get(color, () => {
    const c = hex(color)
    const dark = mixc(c, [20, 24, 40], 0.45)
    const light = mixc(c, WHITE, 0.55)
    const F = puffFields()
    return [F[0], F[1], F[3], F[4]].map((f) => fromField(f, dark, light, null, 0.9))
  })

// ---------- debris ----------

function rockSprite(col: RGB3, seed: number): Img {
  const rnd = seeded(seed * 31 + 5)
  return paint(24, 24, (c) => {
    c.translate(12, 12)
    const pts: [number, number][] = []
    const n = 6 + (seed % 2)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd() * 0.5
      const r = 6.5 + rnd() * 4.5
      pts.push([Math.cos(a) * r, Math.sin(a) * r * 0.85])
    }
    const path = (list: [number, number][]) => {
      c.beginPath()
      list.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
      c.closePath()
    }
    path(pts)
    c.fillStyle = css(mixc(col, [10, 8, 10], 0.45))
    c.fill()
    path(pts.map(([x, y]) => [x * 0.82 - 0.8, y * 0.8 - 1]))
    c.fillStyle = css(col)
    c.fill()
    const top = pts.filter(([, y]) => y < 2)
    path([...top, [1, 1]])
    c.fillStyle = css(mixc(col, [255, 245, 230], 0.35))
    c.fill()
  })
}

/** Faceted crystal pointing along +x from the origin. */
function crystal(c: Ctx, L: number, w: number, alpha = 1) {
  const sh = L * 0.68
  c.globalAlpha = alpha
  const g1 = c.createLinearGradient(0, 0, L, 0)
  g1.addColorStop(0, 'rgba(120,200,255,0.75)')
  g1.addColorStop(0.6, 'rgba(200,240,255,0.95)')
  g1.addColorStop(1, '#ffffff')
  c.fillStyle = g1
  c.beginPath()
  c.moveTo(0, -w * 0.5)
  c.lineTo(sh, -w)
  c.lineTo(L, 0)
  c.lineTo(sh, w * 0.1)
  c.lineTo(0, w * 0.1)
  c.fill()
  const g2 = c.createLinearGradient(0, 0, L, 0)
  g2.addColorStop(0, 'rgba(40,110,210,0.7)')
  g2.addColorStop(0.7, 'rgba(70,160,235,0.9)')
  g2.addColorStop(1, 'rgba(170,225,255,0.95)')
  c.fillStyle = g2
  c.beginPath()
  c.moveTo(0, w * 0.1)
  c.lineTo(sh, w * 0.1)
  c.lineTo(L, 0)
  c.lineTo(sh * 0.95, w)
  c.lineTo(0, w * 0.5)
  c.fill()
  c.strokeStyle = 'rgba(255,255,255,0.9)'
  c.lineWidth = Math.max(0.8, w * 0.16)
  c.beginPath()
  c.moveTo(L * 0.15, w * 0.1)
  c.lineTo(sh, w * 0.1)
  c.lineTo(L, 0)
  c.stroke()
  c.strokeStyle = 'rgba(30,90,180,0.45)'
  c.lineWidth = Math.max(0.6, w * 0.12)
  c.beginPath()
  c.moveTo(L * 0.2, w * 0.65)
  c.lineTo(sh * 0.95, w)
  c.lineTo(L, 0)
  c.stroke()
  c.globalAlpha = 1
}

/** Burst of ice crystals. */
export const iceBursts = once(() =>
  [1, 2].map((seed) =>
    paint(160, 160, (c) => {
      const rnd = seeded(seed * 101)
      c.translate(80, 80)
      radial(c, 0, 0, 60, [
        [0, 'rgba(230,248,255,0.8)'],
        [0.5, 'rgba(140,210,255,0.35)'],
        [1, 'rgba(120,200,255,0)'],
      ])
      // Frost ferns between the crystals.
      c.strokeStyle = 'rgba(220,245,255,0.7)'
      c.lineWidth = 1.3
      for (let i = 0; i < 6; i++) {
        c.save()
        c.rotate((i / 6) * TAU + seed)
        c.beginPath()
        c.moveTo(10, 0)
        c.lineTo(70, 0)
        for (let k = 24; k < 66; k += 10) {
          const l = 14 - k * 0.12
          c.moveTo(k, 0)
          c.lineTo(k + l, -l)
          c.moveTo(k, 0)
          c.lineTo(k + l, l)
        }
        c.stroke()
        c.restore()
      }
      for (let layer = 0; layer < 2; layer++) {
        const n = layer ? 8 : 9
        for (let i = 0; i < n; i++) {
          c.save()
          c.rotate((i / n) * TAU + rnd() * 0.5 + layer * 0.35)
          const L = layer ? 24 + rnd() * 22 : i % 2 ? 40 + rnd() * 18 : 62 + rnd() * 16
          c.translate(layer ? 2 : 4, 0)
          crystal(c, L * 0.95, L * (0.1 + rnd() * 0.06), layer ? 1 : 0.92)
          c.restore()
        }
      }
      radial(c, 0, 0, 18, [
        [0, 'rgba(255,255,255,1)'],
        [1, 'rgba(200,240,255,0)'],
      ])
    }),
  ),
)

/** Tumbling ice shards at several fixed angles. */
export const shards = once(() =>
  Array.from({ length: 8 }, (_, i) =>
    paint(32, 32, (c) => {
      c.translate(16, 16)
      c.rotate((i / 8) * Math.PI + 0.2)
      const w = 4 + (i % 3)
      c.fillStyle = '#eaf8ff'
      c.beginPath()
      c.moveTo(14, 0)
      c.lineTo(-2, -w)
      c.lineTo(-13, 0)
      c.fill()
      c.fillStyle = '#5aaee8'
      c.beginPath()
      c.moveTo(14, 0)
      c.lineTo(-2, w)
      c.lineTo(-13, 0)
      c.fill()
    }),
  ),
)

// ---------- lightning ----------

/** Midpoint-displaced bolt as a flat [x, y, ...] list. */
export function boltPath(x0: number, y0: number, x1: number, y1: number, amp: number, depth: number, rnd: () => number = Math.random): number[] {
  let pts = [x0, y0, x1, y1]
  for (let d = 0; d < depth; d++) {
    const out = [pts[0], pts[1]]
    for (let i = 2; i < pts.length; i += 2) {
      const ax = pts[i - 2]
      const ay = pts[i - 1]
      const dx = pts[i] - ax
      const dy = pts[i + 1] - ay
      const l = Math.hypot(dx, dy) || 1
      const o = (rnd() * 2 - 1) * amp
      out.push(ax + dx / 2 - (dy / l) * o, ay + dy / 2 + (dx / l) * o, pts[i], pts[i + 1])
    }
    pts = out
    amp *= 0.55
  }
  return pts
}

function trace(c: Ctx, p: number[]) {
  c.moveTo(p[0], p[1])
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1])
}

const boltGeo = once(() =>
  [0, 1, 2, 3].map((seed) => {
    const rnd = seeded(seed * 977 + 3)
    const main: number[][] = []
    const sub: number[][] = []
    const n = 7
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd() * 0.7
      const L = 52 + rnd() * 24
      const p = boltPath(0, 0, Math.cos(a) * L, Math.sin(a) * L, 13, 4, rnd)
      main.push(p)
      for (let k = 0; k < 3; k++) {
        const j = (4 + Math.floor(rnd() * 9)) * 2
        const b = a + (rnd() < 0.5 ? -1 : 1) * (0.4 + rnd() * 0.6)
        const l = Math.min(14 + rnd() * 18, 78 - Math.hypot(p[j], p[j + 1]))
        if (l > 4) sub.push(boltPath(p[j], p[j + 1], p[j] + Math.cos(b) * l, p[j + 1] + Math.sin(b) * l, 5, 3, rnd))
      }
    }
    // Arcs crawling around the shell.
    for (let i = 0; i < 3; i++) {
      const a = rnd() * TAU
      const r = 30 + rnd() * 22
      sub.push(boltPath(Math.cos(a) * r, Math.sin(a) * r, Math.cos(a + 1.1) * r, Math.sin(a + 1.1) * r, 8, 3, rnd))
    }
    return { main, sub }
  }),
)

const bolts = new Cache<Img[]>(24)
/** Branching lightning bursts in one color. */
export const boltSprites = (color: string) =>
  bolts.get(color, () =>
    boltGeo().map(({ main, sub }) =>
      paint(160, 160, (c) => {
        c.translate(80, 80)
        const col = vivid(color)
        const pass = (list: number[][], w: number, s: string) => {
          c.strokeStyle = s
          c.lineWidth = w
          c.beginPath()
          for (const p of list) trace(c, p)
          c.stroke()
        }
        pass(main, 11, css(col, 0.12))
        pass(sub, 6, css(col, 0.14))
        pass(main, 6, css(col, 0.35))
        pass(sub, 3, css(col, 0.5))
        pass(main, 3.2, css(mixc(col, WHITE, 0.35), 0.95))
        pass(sub, 1.4, css(mixc(col, WHITE, 0.7), 0.95))
        pass(main, 1.6, '#ffffff')
        radial(c, 0, 0, 26, [
          [0, 'rgba(255,255,255,1)'],
          [0.3, css(mixc(col, WHITE, 0.5), 0.8)],
          [1, css(col, 0)],
        ])
      }),
    ),
  )

// ---------- plasma ----------

interface Energy {
  n: number
  /** Intensity 0..1 and coverage. */
  e: Float32Array
  a: Float32Array
}

function energy(n: number, fn: (u: number, v: number, o: Float32Array) => void): Energy {
  const e = new Float32Array(n * n)
  const a = new Float32Array(n * n)
  const o = new Float32Array(2)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      o[0] = o[1] = 0
      fn(((x + 0.5) / n) * 2 - 1, ((y + 0.5) / n) * 2 - 1, o)
      e[y * n + x] = clamp01(o[0])
      a[y * n + x] = clamp01(o[1])
    }
  return { n, e, a }
}

function energyRamp(color: string, rich = false) {
  const c = vivid(color, rich)
  const deep = mixc(c, [30, 10, 60], 0.55)
  const mid = mixc(c, deep, 0.25)
  const pale = mixc(c, WHITE, 0.55)
  return ramp([
    [0, ...deep],
    [0.3, ...mid],
    [0.55, ...c],
    [rich ? 0.85 : 0.8, ...pale],
    [1, 255, 255, 255],
  ])
}

function fromEnergy(f: Energy, table: Uint8ClampedArray): Img {
  const [img, c] = canvas(f.n, f.n)
  const im = c.createImageData(f.n, f.n)
  const d = im.data
  for (let i = 0; i < f.e.length; i++) {
    const k = ((f.e[i] * 255) | 0) * 3
    d[i * 4] = table[k]
    d[i * 4 + 1] = table[k + 1]
    d[i * 4 + 2] = table[k + 2]
    d[i * 4 + 3] = f.a[i] * 255
  }
  c.putImageData(im, 0, 0)
  return img
}

const swirlField = once(() => {
  const T = noiseTiles()
  return energy(112, (u, v, o) => {
    const d = Math.sqrt(u * u + v * v)
    if (d > 1) return
    const a = Math.atan2(v, u)
    const tw = a + d * 4.2
    const arm = 0.5 + 0.5 * Math.sin(tw * 4)
    const arm2 = 0.5 + 0.5 * Math.sin(tw * 7 + 1.3 - d * 3)
    const cu = Math.cos(tw) * d
    const cv = Math.sin(tw) * d
    const fil = look(T.ridge, cu * 60 + 64, cv * 60 + 64)
    const nz = look(T.turb, cu * 50 + 20, cv * 50 + 90)
    const body = arm ** 2.2 * 0.8 + arm2 ** 4 * 0.35 + smooth(0.6, 0.95, fil) * 0.6
    const env = smooth(1, 0.55, d + (nz - 0.5) * 0.3)
    const core = Math.exp(-(d * d) / 0.05)
    o[0] = 0.25 + body * 0.5 + core * 0.65 + (1 - d) * 0.15
    o[1] = (body * (0.6 + nz * 0.8) * 1.3 + 0.12) * env + core
  })
})

const shellField = once(() => {
  const T = noiseTiles()
  return energy(112, (u, v, o) => {
    const d = Math.sqrt(u * u + v * v)
    if (d > 1) return
    const nz = look(T.turb, u * 55 + 64, v * 55 + 64)
    const fil = look(T.ridge, u * 70 + nz * 20, v * 70 + 30)
    const r = 0.76 + (nz - 0.5) * 0.2
    // The shell breaks into separate arcs.
    const arc = smooth(0.35, 0.7, 0.5 + 0.5 * Math.sin(Math.atan2(v, u) * 3 + nz * 4))
    const rim = Math.exp(-(((d - r) / 0.07) ** 2)) * (0.15 + arc * 0.85)
    const inner = d < r ? (d / r) ** 3 * 0.45 * (0.4 + arc * 0.6) : Math.exp(-(d - r) / 0.06) * 0.5 * arc
    const veins = smooth(0.68, 0.95, fil) * smooth(r + 0.05, r - 0.2, d)
    o[0] = 0.3 + rim * 0.55 + veins * 0.6
    o[1] = (rim * (0.5 + nz) + inner + veins * 0.8) * smooth(1, 0.9, d)
  })
})

const plasmas = new Cache<{ swirl: Img; shell: Img }>(32)
export const plasmaSprites = (color: string) =>
  plasmas.get(color, () => {
    const t = energyRamp(color, true)
    return { swirl: fromEnergy(swirlField(), t), shell: fromEnergy(shellField(), t) }
  })

// ---------- liquids ----------

/** Glossy acid splash with flung tendrils. */
function splat(seed: number, fan: boolean): Img {
  const T = noiseTiles()
  const rnd = seeded(seed + 50)
  const count = fan ? 6 : 8
  const oy = fan ? 0.55 : 0
  const arms = Array.from({ length: count }, (_, i) => {
    const a = fan ? -Math.PI / 2 + ((i + 0.5) / count - 0.5) * 2.9 + (rnd() - 0.5) * 0.3 : (i / count) * TAU + rnd() * 0.6
    const l = fan ? (0.8 + rnd() * 0.55) * (1 - Math.abs(Math.cos(a)) * 0.35) : 0.55 + rnd() * 0.33
    return { ca: Math.cos(a), sa: Math.sin(a), l, w: (fan ? 0.15 : 0.11) + rnd() * 0.08, bend: (rnd() - 0.5) * 0.6, drop: 0.025 + rnd() * 0.035 }
  })
  const n = 112
  const h = new Float32Array(n * n)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = ((x + 0.5) / n) * 2 - 1
      const v = ((y + 0.5) / n) * 2 - 1 - oy
      const nz = look(T.turb, u * 45 + seed * 60, v * 45)
      let f = fan ? 0.36 + (nz - 0.5) * 0.3 - Math.sqrt(u * u * 0.35 + v * v * (v > 0 ? 3 : 0.6)) : 0.42 + (nz - 0.5) * 0.45 - Math.sqrt(u * u + v * v)
      for (const A of arms) {
        const along = u * A.ca + v * A.sa
        if (along < 0) continue
        const q = along / A.l
        const side = -u * A.sa + v * A.ca - A.bend * q * q * 0.4
        const across = Math.abs(side)
        if (across > 0.5) continue
        if (q < 1) f = Math.max(f, A.w * 1.6 * (1 - q) ** 1.2 + 0.015 - across + (nz - 0.5) * 0.1)
        const tip = Math.hypot((along - A.l * 0.9) * 0.8, across)
        f = Math.max(f, A.w * (fan ? 0.55 : 0.4) - tip)
        f = Math.max(f, A.drop - Math.hypot((along - A.l * 1.05) * 0.8, across))
      }
      h[y * n + x] = f
    }
  const [img, c] = canvas(n, n)
  const im = c.createImageData(n, n)
  const D = im.data
  for (let y = 1; y < n - 1; y++)
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x
      const f = h[i]
      if (f < -0.03) continue
      const gx = Math.min(h[i + 1], 0.15) - Math.min(h[i - 1], 0.15)
      const gy = Math.min(h[i + n], 0.15) - Math.min(h[i - n], 0.15)
      const l = clamp01(0.5 + (gx * 0.6 + gy) * 14)
      const nz = look(T.curl, x * 1.6 + seed * 40, y * 1.6)
      const depth = clamp01(f * 5)
      const spec = smooth(0.82, 0.98, l)
      D[i * 4] = 60 + depth * 100 + l * 60 + (nz - 0.5) * 90 + spec * 160
      D[i * 4 + 1] = 140 + depth * 90 + l * 40 + (nz - 0.5) * 50 + spec * 80
      D[i * 4 + 2] = 20 + depth * 30 + (nz - 0.5) * 30 + spec * 170
      D[i * 4 + 3] = smooth(-0.02, 0.015, f) * 240
    }
  c.putImageData(im, 0, 0)
  return img
}
export const acidSplats = once(() => [splat(0, false), splat(1, false)])
/** Acid thrown upward from the ground, which sits at 78% of the height. */
export const acidFans = once(() => [splat(2, true), splat(3, true)])

const drops = new Cache<Img>(16)
export const dropSprite = (color: string) =>
  drops.get(color, () =>
    paint(16, 16, (c) => {
      radial(c, 8, 8, 7.5, [
        [0, rgba(mix(color, '#ffffff', 0.5), 1)],
        [0.7, rgba(color, 0.95)],
        [0.85, rgba(mix(color, '#102040', 0.35), 0.9)],
        [1, rgba(color, 0)],
      ])
      c.fillStyle = '#ffffff'
      c.beginPath()
      c.arc(6, 5.8, 1.8, 0, TAU)
      c.fill()
    }),
  )

const bubbles = new Cache<Img>(24)
export const bubbleSprite = (color: string) =>
  bubbles.get(color, () =>
    paint(32, 32, (c) => {
      radial(c, 16, 16, 15, [
        [0, rgba(color, 0.08)],
        [0.65, rgba(color, 0.22)],
        [0.88, rgba(mix(color, '#ffffff', 0.4), 0.85)],
        [1, rgba(color, 0)],
      ])
      c.fillStyle = 'rgba(255,255,255,0.95)'
      c.beginPath()
      c.ellipse(11, 10.5, 3.4, 2.2, -0.7, 0, TAU)
      c.fill()
    }),
  )

/** Tapered curved jet from (x, y). */
function jet(c: Ctx, x: number, y: number, cx: number, cy: number, ex: number, ey: number, w: number, fill: string | CanvasGradient) {
  const L: number[] = []
  const R: number[] = []
  const N = 10
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const m = 1 - t
    const px = m * m * x + 2 * m * t * cx + t * t * ex
    const py = m * m * y + 2 * m * t * cy + t * t * ey
    const dx = m * (cx - x) + t * (ex - cx)
    const dy = m * (cy - y) + t * (ey - cy)
    const l = Math.hypot(dx, dy) || 1
    const ww = w * (1 - t * 0.85)
    L.push(px - (dy / l) * ww, py + (dx / l) * ww)
    R.push(px + (dy / l) * ww, py - (dx / l) * ww)
  }
  c.fillStyle = fill
  c.beginPath()
  c.moveTo(L[0], L[1])
  for (let i = 2; i < L.length; i += 2) c.lineTo(L[i], L[i + 1])
  for (let i = R.length - 2; i >= 0; i -= 2) c.lineTo(R[i], R[i + 1])
  c.fill()
}

const SPLASH_FRAMES = 8
/** Crown splash rising and collapsing. The waterline sits at 80% of the height. */
export const splashFrames = once(() =>
  Array.from({ length: SPLASH_FRAMES }, (_, f) =>
    paint(128, 128, (c) => {
      const t = (f + 0.6) / SPLASH_FRAMES
      const rnd = seeded(808)
      const base = 102
      const rise = Math.sin(Math.min(1, t * 1.05) * Math.PI) ** 0.8
      const spread = 0.55 + t * 0.6
      const fade = 1 - smooth(0.6, 1.05, t) * 0.7
      const grad = (top: number, a: number) => {
        const g = c.createLinearGradient(0, base + 6, 0, top)
        g.addColorStop(0, `rgba(40,130,220,${0.6 * a * fade})`)
        g.addColorStop(0.55, `rgba(110,195,255,${0.85 * a * fade})`)
        g.addColorStop(1, `rgba(240,250,255,${a * fade})`)
        return g
      }
      // Sheet of the crown.
      const wallH = 46 * rise + 5
      const wallW = 26 * spread + 8
      const sheet = (k: number, a: number, off: number) => {
        c.fillStyle = grad(base - wallH * k, a)
        c.beginPath()
        c.moveTo(64 - wallW * 0.55, base + 4)
        c.quadraticCurveTo(64 - wallW * 0.7, base - wallH * 0.4 * k, 64 - wallW * 1.35, base - wallH * k)
        const M = 10
        for (let i = 0; i < M; i++) {
          const q0 = i / M
          const q1 = (i + 1) / M
          const X = (q: number) => 64 - wallW * 1.35 + q * wallW * 2.7
          const Y = (q: number) => base - wallH * k * (0.75 + 0.35 * Math.sin(q * 17 + off) * 0.5 + 0.25 * Math.abs(q - 0.5))
          c.quadraticCurveTo(X((q0 + q1) / 2), Y(q0) + wallH * 0.35, X(q1), Y(q1))
        }
        c.quadraticCurveTo(64 + wallW * 0.7, base - wallH * 0.4 * k, 64 + wallW * 0.55, base + 4)
        c.fill()
      }
      sheet(1, 0.6, 0)
      // Jets.
      for (let i = 0; i < 11; i++) {
        const q = (i / 10) * 2 - 1 + (rnd() - 0.5) * 0.2
        const hgt = (50 + rnd() * 40) * (1 - Math.abs(q) * 0.5) * rise + 6
        const x0 = 64 + q * 12
        const ex = Math.max(6, Math.min(122, 64 + q * (36 + rnd() * 20) * spread))
        const ey = base - hgt
        const w = 6 + rnd() * 5
        const cx = 64 + q * 14 * spread
        jet(c, x0, base + 4, cx, base - hgt * 0.85, ex, ey, w * (1 - t * 0.45), grad(ey, 0.8))
        jet(c, x0 - 1.5, base, cx - 1.5, base - hgt * 0.85, ex, ey, w * 0.28, `rgba(255,255,255,${0.55 * fade})`)
        // Droplets flung past the tips.
        for (let k = 0; k < 3; k++) {
          const fly = 3 + t * (8 + rnd() * 18)
          const dx = ex + q * fly * 0.7 + (rnd() - 0.5) * 10
          const dy = Math.max(4, ey - fly * (1 - t * 1.4) + k * 4)
          c.fillStyle = `rgba(225,245,255,${0.95 * fade})`
          c.beginPath()
          c.ellipse(Math.max(3, Math.min(125, dx)), dy, 1.3 + rnd() * 1.3, 2 + rnd() * 1.5, q * 0.6, 0, TAU)
          c.fill()
        }
      }
      sheet(0.6, 0.75, 2)
      // Foam at the waterline.
      for (let i = 0; i < 12; i++) {
        const q = (rnd() - 0.5) * 2
        const r = 5 + rnd() * 7
        radial(c, 64 + q * 44 * spread * 0.9, base + 2 + rnd() * 4, r, [
          [0, `rgba(255,255,255,${0.9 * fade})`],
          [0.6, `rgba(200,235,255,${0.6 * fade})`],
          [1, 'rgba(160,220,255,0)'],
        ])
      }
    }),
  ),
)

/** Radial burst of water for mid-air splashes. */
export const waterBurst = once(() =>
  paint(128, 128, (c) => {
    const rnd = seeded(99)
    c.translate(64, 64)
    radial(c, 0, 0, 34, [
      [0, 'rgba(220,245,255,0.85)'],
      [0.6, 'rgba(70,165,250,0.7)'],
      [1, 'rgba(50,140,250,0)'],
    ])
    for (let i = 0; i < 18; i++) {
      c.save()
      c.rotate((i / 18) * TAU + rnd() * 0.3)
      const L = 34 + rnd() * 24
      const g = c.createLinearGradient(0, 0, L, 0)
      g.addColorStop(0, 'rgba(50,140,235,0.95)')
      g.addColorStop(1, 'rgba(190,230,255,1)')
      jet(c, 8, 0, L * 0.6, (rnd() - 0.5) * 8, L, 0, 5.5 + rnd() * 3.5, g)
      c.fillStyle = '#cdeeff'
      c.beginPath()
      c.arc(L + 2, 0, 2.8, 0, TAU)
      c.fill()
      c.restore()
    }
  }),
)

// ---------- fireworks ----------

const FW_FRAMES = 8
const fwMaster = once(() =>
  Array.from({ length: FW_FRAMES }, (_, f) => {
    const t = 0.08 + (f / (FW_FRAMES - 1)) * 0.92
    const rnd = seeded(2024)
    const rays = Array.from({ length: 34 }, (_, i) => {
      // Points on a sphere, projected.
      const z = 1 - (2 * (i + 0.5)) / 34
      const a = i * 2.39996
      const s = Math.sqrt(1 - z * z) * (0.9 + rnd() * 0.15)
      return { x: Math.cos(a) * s, y: Math.sin(a) * s, k: rnd() }
    })
    const at = (r: { x: number; y: number }, q: number, scale: number) => {
      const e = (1 - Math.exp(-q * 3.2)) / (1 - Math.exp(-3.2))
      return [64 + r.x * 54 * e * scale, 60 + r.y * 54 * e * scale + q * q * 14]
    }
    const draw = (core: boolean) =>
      paint(128, 128, (c) => {
        const tail = 0.3 + 0.45 * (1 - t * 0.6)
        const fade = 1 - smooth(0.55, 1.1, t) * 0.75
        const list = core ? rays.filter((_, i) => i % 3 === 0) : rays
        const scale = core ? 0.55 : 1
        for (const r of list) {
          const N = 6
          for (let k = 0; k < N; k++) {
            const q0 = Math.max(0, t - tail * (1 - k / N))
            const q1 = Math.max(0, t - tail * (1 - (k + 1) / N))
            const [x0, y0] = at(r, q0, scale)
            const [x1, y1] = at(r, q1, scale)
            const w = (k + 1) / N
            c.strokeStyle = `rgba(255,255,255,${w ** 1.5 * fade})`
            c.lineWidth = 0.7 + w * 2
            c.beginPath()
            c.moveTo(x0, y0)
            c.lineTo(x1, y1)
            c.stroke()
          }
          const [hx, hy] = at(r, t, scale)
          if (t > 0.6 && r.k < (t - 0.6) * 1.5) continue
          radial(c, hx, hy, 4, [
            [0, `rgba(255,255,255,${fade})`],
            [0.4, `rgba(255,255,255,${0.7 * fade})`],
            [1, 'rgba(255,255,255,0)'],
          ])
        }
      })
    return { outer: draw(false), inner: draw(true) }
  }),
)
const fwInner = once(() => fwMaster().map((m) => tint(m.inner, '#ffe9b0')))
const fireworks = new Cache<Img[]>(16)
/** Chrysanthemum burst: colored outer shell around a warm inner one. */
export const fireworkFrames = (color: string) =>
  fireworks.get(color, () =>
    fwMaster().map((m, i) =>
      paint(128, 128, (c) => {
        const col = vivid(color)
        c.drawImage(tint(m.outer, col, 0.1), 0, 0)
        c.globalCompositeOperation = 'lighter'
        c.globalAlpha = 0.35
        c.drawImage(m.outer, 0, 0)
        c.globalAlpha = 1
        c.globalCompositeOperation = 'source-over'
        c.drawImage(fwInner()[i], 0, 0)
      }),
    ),
  )

// ---------- dirt ----------

const ejectaMaster = once(() => {
  const T = noiseTiles()
  const rnd = seeded(313)
  const spikes = Array.from({ length: 12 }, (_, i) => {
    const a = -Math.PI / 2 + ((i / 11) * 2 - 1) * 1.15 + (rnd() - 0.5) * 0.2
    const l = Math.min(0.9 + rnd() * 0.8, 0.92 / Math.max(0.5, Math.abs(Math.cos(a))))
    return { ca: Math.cos(a), sa: Math.sin(a), l, w: 0.07 + rnd() * 0.08 }
  })
  return [0.4, 0.72, 1].map((t) =>
    energy(112, (u, v, o) => {
      const x = u
      const y = v - 0.7
      const d = Math.sqrt(x * x + y * y)
      const nz = look(T.turb, u * 60 + 64, v * 60 + 64 + t * 20)
      const b = look(T.curl, u * 70, v * 70 + t * 10)
      let f = 0.34 * (0.6 + t * 0.7) - Math.sqrt(x * x * 0.6 + y * y)
      let lit = 0
      for (const s of spikes) {
        const along = x * s.ca + y * s.sa
        if (along <= 0) continue
        const q = along / (s.l * (0.45 + t * 0.55))
        if (q > 1.1) continue
        const side = -x * s.sa + y * s.ca
        const w = s.w * (1.3 - q * 1.05) * (0.8 + t * 0.5)
        const g = Math.min(w - Math.abs(side), (1 - q) * 0.4)
        if (g > f) {
          f = g
          lit = -side / (w + 0.02)
        }
      }
      f += (nz - 0.5) * 0.14 + (b - 0.5) * 0.1 - smooth(0.6, 1, t) * (0.6 - nz) * 0.16 * smooth(0.2, 1, d)
      const edge = smooth(1, 0.85, Math.max(Math.abs(u), Math.abs(v)))
      o[0] = 0.5 + (b - 0.5) * 1.1 + lit * 0.18 - u * 0.15 - v * 0.25
      o[1] = smooth(-0.01, 0.05 + t * 0.08, f) * edge * smooth(0.95, 0.75, v)
    }),
  )
})
const ejectas = new Cache<Img[]>(8)
/** Fan of thrown earth. The origin sits at 85% of the height. */
export const ejectaFrames = (dirt: RGB3) =>
  ejectas.get(dirt.join(), () => {
    // Keep thrown earth earthy even where the ground is grey or blue.
    const earth = mixc(dirt, [150, 100, 60], 0.4)
    const t = ramp([
      [0, ...mixc(earth, [25, 14, 8], 0.65)],
      [0.5, ...earth],
      [1, ...mixc(earth, [255, 235, 205], 0.55)],
    ])
    return ejectaMaster().map((f, k) => {
      const img = fromEnergy(f, t)
      const c = img.getContext('2d')!
      const rnd = seeded(77)
      const reach = 0.45 + k * 0.27
      for (let i = 0; i < 16; i++) {
        const a = -Math.PI / 2 + (rnd() - 0.5) * 2.3
        const d = Math.min(1.1 + rnd() * 0.6, 0.95 / Math.max(0.5, Math.abs(Math.cos(a)))) * reach * 56
        const x = 56 + Math.cos(a) * d
        const y = 95 + Math.sin(a) * d
        const r = 1 + rnd() * 1.6
        c.fillStyle = css(mixc(earth, [25, 14, 8], 0.5))
        c.fillRect(x - r, y - r, r * 2, r * 1.7)
        c.fillStyle = css(mixc(earth, [255, 235, 205], 0.35))
        c.fillRect(x - r, y - r, r * 1.4, r * 0.9)
      }
      return img
    })
  })

// ---------- muzzle and exhaust ----------

const muzzleField = once(() => {
  const T = noiseTiles()
  // Origin at u = -0.8, pointing toward +u. Each prong: angle, length, width.
  const prongs = [
    [0, 1.72, 0.42],
    [0.3, 1.15, 0.24],
    [-0.34, 1.25, 0.24],
    [0.95, 0.85, 0.2],
    [-1, 0.8, 0.2],
    [1.75, 0.5, 0.13],
    [-1.8, 0.45, 0.13],
  ].map(([a, l, w]) => ({ ca: Math.cos(a), sa: Math.sin(a), l, w }))
  return energy(96, (u, v, o) => {
    const px = u + 0.8
    const nz = look(T.turb, u * 30 + 40, v * 50 + 64)
    const st = look(T.ridge, u * 16, v * 70 + 20)
    let body = -1
    for (const P of prongs) {
      const along = (px * P.ca + v * P.sa) / P.l
      if (along < -0.1 || along > 1) continue
      const q = clamp01(along)
      const across = Math.abs(-px * P.sa + v * P.ca)
      const w = P.w * Math.sin(Math.min(1, q * 2.2 + 0.25) * Math.PI * 0.5) * (1 - q) ** 0.9 + 0.01
      body = Math.max(body, 1 - across / w - q * 0.35)
    }
    const core = Math.exp(-((px - 0.22) ** 2 * 10 + v * v * 22))
    const gate = smooth(-0.6, 0, body)
    body += ((nz - 0.5) * 0.9 + (st - 0.6) * 0.5) * gate
    const edge = smooth(1, 0.88, Math.max(Math.abs(u), Math.abs(v)))
    const far = clamp01(Math.hypot(px, v) / 1.7)
    o[0] = 0.3 + clamp01(body) * 0.42 + core * 0.45 - far * 0.2
    o[1] = (smooth(0, 0.3, body) + core) * edge * smooth(-0.18, 0, px)
  })
})
const muzzles = new Cache<Img>(24)
/** Muzzle flash pointing right; the barrel tip sits at 10% of the width. */
export const muzzleSprite = (color: string | null) => muzzles.get(color ?? '', () => fromEnergy(muzzleField(), color ? energyRamp(color) : FIRE_RAMP))

const jetField = once(() => {
  const T = noiseTiles()
  return energy(64, (u, v, o) => {
    // Nozzle at u = 0.9, exhaust toward -u.
    const x = (0.9 - u) / 1.85
    if (x < 0) return
    const nz = look(T.turb, u * 25, v * 40 + 30)
    const w = 0.6 * Math.sin(Math.min(1, x * 2.5 + 0.3) * Math.PI * 0.5) * (1 - x) ** 0.9
    const body = 1 - Math.abs(v) / Math.max(0.02, w) + (nz - 0.5) * 0.6 * x
    o[0] = 0.35 + body * 0.6 - x * 0.5
    o[1] = smooth(0, 0.4, body) * smooth(1, 0.6, x)
  })
})
const jets = new Cache<Img>(24)
/** Exhaust plume trailing toward -x from the right edge. */
export const jetSprite = (color: string | null) => jets.get(color ?? '', () => fromEnergy(jetField(), color ? energyRamp(color) : FIRE_RAMP))

// ---------- beams and streaks ----------

const beams = new Cache<Img>(48)
/** Cross-section of an energy beam, to be stretched along x. */
export const beamSprite = (color: string) =>
  beams.get(color, () => {
    const col = vivid(color)
    return pixels(4, 64, (_u, v, o) => {
      const d = Math.abs(v)
      const halo = Math.exp(-(d * d) / 0.16) * 0.55
      const body = Math.exp(-(d * d) / 0.03)
      const core = Math.exp(-(d * d) / 0.006)
      const c = mixc(col, WHITE, clamp01(core * 1.2 + body * 0.15))
      o[0] = c[0]
      o[1] = c[1]
      o[2] = c[2]
      o[3] = clamp01(halo + body * 0.8 + core) * smooth(1, 0.8, d)
    })
  })

const streaks = new Cache<Img>(48)
/** Comet streak with its head at the right. */
export const streakSprite = (color: string) =>
  streaks.get(color, () => {
    const col = vivid(color)
    return pixels(64, 16, (u, v, o) => {
      const x = (u + 1) / 2
      const head = x > 0.85 ? Math.sqrt(Math.max(0, 1 - ((x - 0.85) / 0.15) ** 2)) : (x / 0.85) ** 1.2
      const d = Math.abs(v) / Math.max(0.05, head)
      const a = clamp01(1 - d) * (0.25 + x * 0.75)
      const c = mixc(col, WHITE, clamp01((1 - d) * x * 1.1))
      o[0] = c[0]
      o[1] = c[1]
      o[2] = c[2]
      o[3] = clamp01(a * 1.5)
    })
  })

const pulses = new Cache<Img>(24)
/** Soft swell of energy that travels along a beam. */
export const pulseSprite = (color: string) =>
  pulses.get(color, () => {
    const col = vivid(color)
    return pixels(64, 32, (u, v, o) => {
      const e = Math.exp(-(u * u * 3.5 + v * v * 5))
      const c = mixc(col, WHITE, e * 0.6)
      o[0] = c[0]
      o[1] = c[1]
      o[2] = c[2]
      o[3] = e * smooth(1, 0.7, Math.max(Math.abs(u), Math.abs(v)))
    })
  })

const sprays = new Cache<Img>(8)
/** Widening cone of thrown earth, starting at the left edge. */
export const spraySprite = (color: string) =>
  sprays.get(color, () => {
    const T = noiseTiles()
    const col = hex(color)
    const dark = mixc(col, [20, 12, 8], 0.45)
    const light = mixc(col, [255, 240, 220], 0.4)
    return pixels(128, 48, (u, v, o) => {
      const x = (u + 1) / 2
      const w = 0.2 + x * 0.75
      const streak = look(T.turb, x * 40, (v / w) * 50 + 64)
      const b = look(T.curl, x * 90, v * 30 + 40)
      const body = 1 - Math.abs(v) / w + (streak - 0.5) * 0.8
      const c = mixc(dark, light, clamp01(b * 0.8 + streak * 0.5 - 0.15 - v * 0.2))
      o[0] = c[0]
      o[1] = c[1]
      o[2] = c[2]
      o[3] = smooth(0, 0.5, body) * (1 - x * 0.6) * smooth(1, 0.75, x) * smooth(0, 0.06, x) * (0.6 + streak * 0.8) * smooth(1, 0.8, Math.abs(v))
    })
  })

/** Told of each sprite prepared ahead of time, so it can reach the GPU early. */
let listener: ((img: Img) => void) | null = null
const warmed: Img[] = []
function made(img: Img) {
  if (warmed.length < 400) warmed.push(img)
  listener?.(img)
}
export function onWarmed(fn: ((img: Img) => void) | null) {
  listener = fn
  return warmed
}

export function announce(v: unknown) {
  if (typeof HTMLCanvasElement !== 'undefined' && v instanceof HTMLCanvasElement) made(v)
  else if (Array.isArray(v)) for (const q of v) announce(q)
}

const soon: (() => boolean)[] = []
/** Queues work ahead of the general warmup, such as the sprites of the weapon in hand. */
export function warmSoon(job: () => unknown) {
  if (soon.length < 200) soon.push(() => (announce(job()), false))
}

let mushQueued = false
export function warmMushroom() {
  if (mushQueued) return
  mushQueued = true
  soon.unshift(() => mushBook.step())
}

/** Prepares deferred sprites a slice at a time. Returns false when all are ready. */
const warmups: (() => boolean)[] = [
  () => (announce(vaporRing()), announce(haloMaster()), false),
  () => fireBooks[0].step(),
  () => (announce(flareSprite('#ffb050')), announce(glowSprite('#ff8a2a')), announce(glowSprite('#ff4a1a')), false),
  () => (announce(flamePuffs()), false),
  () => (flames(), false),
  () => fireBooks[1].step(),
  () => (swirlField(), false),
  () => (shellField(), false),
  () => (announce(boltSprites('#8fd0ff')), false),
  () => (fwInner(), false),
  () => (announce(iceBursts()), false),
  () => (announce(shards()), false),
  () => (announce(vapor('#cdeeff')), false),
  () => (boltGeo(), false),
  () => (announce(acidSplats()), false),
  () => (announce(acidFans()), false),
  () => (announce(vapor('#7fd63a')), false),
  () => (announce(splashFrames()), false),
  () => (announce(waterBurst()), announce(vapor('#cfeaff')), false),
  () => (ejectaMaster(), false),
  () => mushBook.step(),
]
export function warmUp() {
  const list = soon.length ? soon : warmups
  if (!list.length) return false
  if (!list[0]()) list.shift()
  return true
}

/** Whether sprites for a weapon in hand are still waiting. */
export const warmingSoon = () => soon.length > 0
