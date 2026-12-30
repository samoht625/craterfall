import { Rng, clamp } from '../../shared/math'
import { W } from '../../shared/terrain'
import { col3, tryBake, type Baker, type Uniforms } from './baker'
import { hex, type Biome, type RGB, type Sea } from './biome'
import { release } from './cache'
import { LAGOON } from './landmarks'
import { paintBuilt } from './range-landmarks'
import { BRIDGE_STRAIT, paintBridge, paintGrove, paintSkyline, seatBridge, seatSkyline } from './range-scenes'
import { CREST_FRAG, HEIGHT_FRAG, MESH_FRAG, MESH_VERT, SHADE_FRAG, TREE_FRAG, TREE_VERT } from './range-shader'
import type { Ridge } from './ridges'

const SPAN = 3200
const H = 460
const CHUNK = 600
const CREST_STEP = 8

const lerp3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const scale3 = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k]
const css = (c: RGB) => '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')

type Mark = [number, number, number, number]

interface Chunk {
  cv: HTMLCanvasElement
  top: number
  k: number
  used: number
}

const RISE: Partial<Record<Biome['landmark'], number[]>> = {
  volcano: [140],
  pagoda: [0, 160, 200],
  ruins: [0, 110, 140, 170],
  windmill: [0, 0, 110],
  bridge: [110, 200],
  grove: [0, 260, 370, 500],
}

/** Water colors from the shallows out to the deep, the far horizon, and the tint below the layer. */
const WATER: Record<Sea | 'lagoon', { shallow: string; mid: string; deep: string; far: string; foot: string }> = {
  lagoon: { shallow: '#73f2e0', mid: '#1fb8cc', deep: '#1480bd', far: '#80d9f2', foot: '#6ae8e0' },
  polar: { shallow: '#86e2ea', mid: '#2a7fae', deep: '#143f7a', far: '#a4c8e2', foot: '#2f6796' },
  pacific: { shallow: '#58d2cc', mid: '#1c86c2', deep: '#10509a', far: '#f2c49c', foot: '#2474b4' },
  bay: { shallow: '#9ccac4', mid: '#4c8ea6', deep: '#2f688e', far: '#f4d8c4', foot: '#5c90a6' },
}
/** Height of the ranges that stand in each sea, far to near. */
const SEA_AMP: Record<Sea, number[]> = { polar: [0, 96, 82, 66], pacific: [0, 168, 110, 70], bay: [0, 62, 38, 28] }
/** Far edge of the water in each range. The far water sits high, so the sea and what stands in it clear tall ground. */
const SHORE: Record<Sea, number[]> = { polar: [0, 190, 245, 290], pacific: [0, 232, 275, 322], bay: [0, 194, 290, 322] }
/** How far down the view each range hangs, far to near. */
const DROP = [20, 40, 60, 80]

/**
 * A parallax range sculpted as a lit 3D height field and baked into images on demand.
 * `ground` is the battlefield's surface, so a landmark can stand where the ground hides it least.
 */
export function buildRange(b: Biome, i: number, seed: number, L: number, skyline: number, ground?: (x: number) => number): Ridge | null {
  const style = b.ridgeStyle
  const lagoon = b.landmark === 'lagoon'
  const islands = lagoon && i > 0
  const sea = b.sea && i > 0 ? b.sea : null
  const grove = b.landmark === 'grove'
  const kind = islands ? 6 : style === 'mesa' ? (b.sea && i === 0 ? 0 : 2) : style === 'terraces' ? (i === 0 ? 0 : 3) : style === 'spires' ? 4 : style === 'hills' ? (lagoon ? 0 : 1) : b.id === 'volcanic' ? 5 : 0
  const TILT = sea ? 0.3 : kind === 2 ? 0.16 : kind === 4 ? 0.22 : islands ? 0.32 : 0.28
  const shape = b.sea && i === 0 ? (b.sea === 'bay' ? 0.32 : 0.8) : kind === 1 ? (i >= 2 ? 1.15 : 0.7) : style === 'terraces' ? (i === 0 ? 1.0 : 0.85) : kind === 4 ? 0.95 : kind === 2 ? 0.95 : lagoon ? 0.6 : b.landmark === 'volcano' && i === 0 ? 0.7 : 1.1
  let amp = Math.min(270, [215, 155, 104, 66][i] * shape * skyline)
  if (islands) amp = [0, 60, 52, 48][i] * skyline
  if (sea) amp = SEA_AMP[sea][i] * Math.min(1.15, skyline)
  const spacing = [300, 250, 210, 180][i] * (sea === 'polar' ? (i === 1 ? 1.5 : 1.9) : kind === 2 ? 1.2 : kind === 1 ? 1.15 : islands ? 1.6 : kind === 4 ? 0.75 : 1)
  const sc = [1.25, 1.1, 0.95, 0.85][i]
  const water = sea === 'polar' ? amp * 0.28 : sea ? 6 : 0
  const z0 = islands ? -60 : -spacing * 0.55
  const base = islands ? LAGOON[i] - z0 * TILT : sea ? SHORE[sea][i] - z0 * TILT + water : b.sea === 'bay' ? 213 : [300, 330, 360, 395][i] - 10
  const z1 = sea ? (H - base) / TILT + 40 : Math.min(spacing * (kind === 2 ? 1.0 : 1.5), (H - base) / TILT + 40)
  const depth = z1 - z0

  // Palette: the same atmospheric ramp the flat ranges use, with a little more reach.
  const raw = lagoon && i === 0 ? lerp3(hex(b.ridges[i]), hex(b.ridges[1]), 0.6) : hex(b.ridges[i])
  const glow = hex(b.glow)
  const haze = hex(b.haze)
  const atmos = Math.min(0.6, [0.22, 0.13, 0.05, 0][i] * b.hazeAmt) * (kind === 4 ? 0.5 : 1)
  const air = (c: RGB) => lerp3(c, haze, atmos)
  const shadeC = lerp3(scale3(lerp3(raw, hex(b.sky[0]), 0.4), 0.6), [10, 14, 30], 0.1)
  const litC = lerp3(raw, glow, kind === 4 ? 0.2 : b.id === 'autumn' ? 0.32 : lagoon && i === 0 ? 0.25 : b.sea === 'pacific' ? 0.24 : b.moon ? 0.32 : kind === 5 ? 0.36 : 0.42)
  const body = air(raw)
  const dark = air(lerp3(raw, shadeC, [0.85, 1, 1, 1][i]))
  const lit = air(litC)
  const wet = islands ? WATER.lagoon : sea ? WATER[sea] : null
  const foot = wet ? hex(wet.foot) : lerp3(raw, haze, Math.min(1, (atmos + 0.62 - i * 0.1) * (kind === 4 ? 0.4 : kind === 1 ? 0.85 : lagoon ? 0.6 : 1)))

  const snowy = !!b.snow && (i < 2 || b.id === 'arctic' || b.id === 'antarctica')
  const snow = hex(b.snow ?? '#ffffff')
  const snowLine = !snowy ? 9 : b.id === 'antarctica' ? (i === 0 ? 0 : -1) : b.id === 'arctic' ? (i < 2 ? 0.12 : 0.0) : i === 0 ? 0.52 : 0.6
  const snowDark = air(lerp3(snow, lerp3(shadeC, hex(b.sky[1]), 0.4), 0.62))
  const snowLit = lerp3(lerp3(snow, haze, atmos * 0.4), glow, 0.08)

  const wk = b.woods.kind
  const wooded = (wk === 'pine' || wk === 'round' || wk === 'palm') && (i >= 2 || ((islands || sea) && i >= 1) || grove)
  const leaf = air(b.woods.color)
  const leaf2 = air(b.woods.accent ?? (b.id === 'highland' ? [84, 130, 60] : b.id === 'tropical' ? [70, 150, 70] : lerp3(b.woods.color, raw, 0.25)))
  const alt: RGB =
    b.id === 'highland' ? (i >= 2 ? [120, 170, 90] : [150, 140, 150])
    : b.id === 'autumn' ? [200, 150, 60]
    : b.id === 'sakura' ? [130, 170, 120]
    : b.id === 'tropical' ? (i === 0 ? [80, 170, 130] : [90, 170, 90])
    : b.id === 'ruins' ? [60, 90, 100]
    : b.id === 'hawaii' ? [96, 170, 70]
    : b.id === 'redwoods' ? [70, 120, 70]
    : b.id === 'sanfrancisco' ? (i <= 1 ? [196, 172, 96] : [150, 160, 80])
    : scale3(lerp3(raw, [128, 128, 128], 0.3), 1)

  const glowKind = b.geology === 'basalt' && b.emit > 0.5 ? 1 : b.geology === 'alien' ? 2 : b.geology === 'slate' && i > 0 ? 3 : 0

  // Landmarks that belong in the terrain itself.
  const rng = new Rng(seed * 31 + i * 977 + 11)
  const marks: Mark[] = []
  let markKind = 0
  const along = (gap: number, fn: (x: number) => void) => {
    for (let x = SPAN / 2 + rng.range(-0.3, 0.3) * gap - gap * 4; x < SPAN + 1600; x += gap * rng.range(0.8, 1.2)) fn(x)
  }
  if (b.landmark === 'volcano' && i === 0) {
    markKind = 1
    along(950, (x) => marks.push([x, 0, 300, 190 * Math.min(1.05, skyline)]))
  } else if (b.landmark === 'butte' && (i === 1 || i === 2)) {
    markKind = 2
    along(600, (x) => {
      for (let k = 0; k < 3; k++) marks.push([x + k * 34, 60 + rng.range(-20, 20), rng.range(30, 42), amp * rng.range(0.75, 1.15) - k * 15])
    })
  } else if (b.landmark === 'glacier' && i === 2) {
    markKind = 3
    along(750, (x) => marks.push([x, 110, 210, 70]))
  } else if (b.landmark === 'bridge' && i === 1) {
    // A strait for the bridge to cross, where the battlefield leaves it in view.
    markKind = 5
    const pref = W / 2 + (seed % 2 ? 1 : -1) * rng.range(70, 210)
    const x = SPAN / 2 - W / 2 + (ground ? seatBridge(ground, base - water + DROP[i], pref) : pref)
    for (const o of [-2600, 0, 2600]) marks.push([x + o, 0, BRIDGE_STRAIT, 0])
  } else if (b.landmark === 'spires') {
    markKind = 4
    along(170 + i * 40, (x) => marks.push([x, rng.range(-20, 120), rng.range(24, 40), rng.range(80, 170) * (1.3 - i * 0.18)]))
  }
  const marksNear = (x0: number, x1: number) => {
    const out = new Float32Array(32)
    const mid = (x0 + x1) / 2
    marks
      .filter((m) => m[0] + m[2] * 1.3 > x0 && m[0] - m[2] * 1.3 < x1)
      .sort((p, q) => Math.abs(p[0] - mid) - Math.abs(q[0] - mid))
      .slice(0, 8)
      .forEach((m, k) => out.set(m, k * 4))
    return out
  }

  const low = b.sunY > 0.4 ? 0.5 : 0.68
  const lv = [L * 0.9, low, 0.25]
  const ln = Math.hypot(...lv)
  const uL = lv.map((v) => v / ln)
  const hazeTop = Math.max(base - amp + 20, base - 110)

  const common: Uniforms = {
    uSeed: (seed % 211) + i * 17,
    iKind: kind,
    iLayer: i,
    iMark: markKind,
    uShape: [amp, spacing, sc, TILT],
    uBaseY: base,
    uWater: islands ? 0 : sea ? water : -5000,
    iSea: sea === 'polar' ? 1 : sea === 'pacific' ? 2 : sea === 'bay' ? 3 : 0,
    uSeaA: col3(wet?.shallow ?? '#000000'),
    uSeaB: col3(wet?.mid ?? '#000000'),
    uSeaC: col3(wet?.deep ?? '#000000'),
    uSeaFar: col3(wet?.far ?? '#000000'),
    uMist: col3(sea ? lerp3(raw, haze, 0.6) : foot),
    uL,
    uForest: wooded ? (grove ? 0.78 : islands ? 0.5 : i === 3 ? 0.54 : 0.5) : 0,
    uDark: col3(dark),
    uBody: col3(body),
    uLit: col3(lit),
    uFoot: col3(foot),
    uGlow: col3(glow),
    uSnowLit: col3(snowLit),
    uSnowDark: col3(snowDark),
    uLeaf: col3(leaf),
    uLeaf2: col3(leaf2),
    uAlt: col3(air(alt)),
    uLook: [snowLine, glowKind, wooded ? 1 : 0, [0.5, 0.4, 0.3, 0.15][i]],
    uHaze: [hazeTop, H],
  }

  // A coarse skyline, sampled on demand for culling and for seating landmarks.
  const CN = 100
  const crests = new Map<number, Float32Array>()
  const crestAt = (n: number) => {
    const seg = Math.floor(n / CN)
    let out = crests.get(seg)
    if (!out) {
      out =
        tryBake((bk) => {
          if (!bk.floats) return null
          const x0 = seg * CN * CREST_STEP
          const w = CN * CREST_STEP
          const uni = { ...common, uField: [x0, z0, w, depth], uMarks: marksNear(x0, x0 + w), uH: 3 }
          bk.fill(bk.target(3, CN, 48, true), HEIGHT_FRAG, uni)
          const t = bk.target(5, CN, 1, false)
          bk.fill(t, CREST_FRAG, uni)
          const d = bk.read(t)
          return Float32Array.from({ length: CN }, (_, k) => ((d[k * 4] + d[k * 4 + 1] / 255) / 255) * 1200 - 400)
        }) ?? new Float32Array(CN).fill(base)
      crests.set(seg, out)
    }
    return out[n - seg * CN]
  }
  if (!tryBake((bk) => bk.floats)) return null
  const at = (x: number) => {
    const f = x / CREST_STEP - 0.5
    const k = Math.floor(f)
    const a = crestAt(k)
    return a + (crestAt(k + 1) - a) * (f - k)
  }
  const span = (x0: number, x1: number): [number, number] => {
    let hi = H
    let lo = -Infinity
    for (let x = x0; x <= x1 + CREST_STEP; x += CREST_STEP) {
      const y = at(x)
      if (y < hi) hi = y
      if (y > lo) lo = y
    }
    return [hi, lo]
  }

  const treeSize = islands ? [0, 7, 9, 12][i] : grove ? [8, 11, 15, 20][i] : i === 3 ? 13 : 9
  const chunks = new Map<number, Chunk>()
  let failed = false
  let clock = 0

  const bake = (bk: Baker, c: number, k: number): Chunk => {
    const pad = 4
    const x0 = c * CHUNK - pad
    const w = CHUNK + pad * 2
    const top = Math.floor(span(x0 - 16, x0 + w + 16)[0] - 24 - (wooded ? treeSize * 1.4 : 0))
    const hgt = H - top
    const margin = 120
    const fx0 = x0 - margin
    const fw = w + margin * 2
    const texel = bk.software ? 3 : 1.6
    const tw = Math.min(1024, Math.round(fw / texel))
    const th = Math.min(512, Math.round(depth / (texel * 1.5)))
    const uni: Uniforms = { ...common, uField: [fx0, z0, fw, depth], uMarks: marksNear(fx0, fx0 + fw), uH: 3, uS: 4, uView: [x0, top, w, hgt], uTexel: fw / tw }
    bk.fill(bk.target(3, tw, th, true), HEIGHT_FRAG, uni)
    const sd = bk.software ? 3 : 2
    bk.fill(bk.target(4, Math.ceil(tw / sd), Math.ceil(th / sd), false), SHADE_FRAG, uni)
    const step = bk.software ? 5 : 2
    const cols = Math.ceil(w / step)
    const rows = Math.min(bk.software ? 90 : 180, Math.ceil(depth / (step * 2)))
    const parts = [{ vert: MESH_VERT, frag: MESH_FRAG, count: cols * rows * 6, uni: { ...uni, iCols: cols, iRows: rows, uGrid: [x0 - step, z0, (w + step * 2) / cols, depth / (rows - 1)] } as Uniforms }]
    if (wooded) {
      const gap = treeSize * 0.75
      const tc = Math.ceil((w + 30) / gap)
      const tr = Math.ceil(depth / gap)
      parts.push({
        vert: TREE_VERT,
        frag: TREE_FRAG,
        count: tc * tr * 6,
        uni: { ...uni, uTrees: [x0 - 15, z0, gap, treeSize], iTreeCols: tc, iTreeKind: wk === 'pine' ? (b.id === 'highland' ? 2 : 0) : 1, uSnowy: b.id === 'arctic' ? 0.8 : 0 },
      })
    }
    const cv = bk.mesh(Math.round(w * k), Math.round(hgt * k), parts)
    return { cv, top, k, used: 0 }
  }

  const pal = { dark: css(dark), body: css(body), lit: css(lit), foot: css(foot) }
  const lmSeed = seed + i * 131
  let city: number | null = null
  if (b.landmark === 'bridge' && i === 0) {
    const pref = W / 2 + (seed % 2 ? -1 : 1) * 230
    city = SPAN / 2 - W / 2 + (ground ? seatSkyline(ground, base - 6 + DROP[i], pref) : pref)
  }
  const built = b.landmark === 'pagoda' || b.landmark === 'ruins' || b.landmark === 'windmill'

  let warmed = false
  let keepMin = 6
  const chunk = (n: number, want: number) => {
    let ch = chunks.get(n)
    if (!failed && (!ch || ch.k < want * 0.8)) {
      const next = tryBake((bk) => bake(bk, n, bk.software ? 1 : want))
      if (next) {
        if (ch) release(ch.cv)
        next.k = Math.max(next.k, want * 0.8)
        chunks.set(n, (ch = next))
      } else failed = true
    }
    return ch
  }
  const density = (px: number) => clamp(Math.ceil((1 / px) * 2) / 2, 1, 2.5)
  const warm = (x0: number, x1: number, px: number) => {
    if (warmed) return
    warmed = true
    const a = Math.floor(x0 / CHUNK)
    const z = Math.floor(x1 / CHUNK)
    keepMin = Math.max(keepMin, z - a + 3)
    for (let n = a; n <= z; n++) chunk(n, density(px))
  }

  const draw = (c: CanvasRenderingContext2D, x0: number, x1: number, px: number) => {
    const want = density(px)
    if (markKind === 1 && b.emit > 0.5) {
      for (const m of marks) if (m[0] > x0 - 300 && m[0] < x1 + 300) plume(c, m[0], at(m[0]), L, m[0] | 0)
    }
    c.save()
    c.imageSmoothingEnabled = true
    c.imageSmoothingQuality = 'medium'
    for (let n = Math.floor(x0 / CHUNK); n * CHUNK < x1; n++) {
      const ch = chunk(n, want)
      if (!ch) continue
      ch.used = ++clock
      const s = ch.cv.width / (CHUNK + 8)
      // Overlap neighbours by a hair so no seam opens between chunks.
      c.drawImage(ch.cv, 3 * s, 0, (CHUNK + 2) * s, ch.cv.height, n * CHUNK - 1, ch.top, CHUNK + 2, H - ch.top)
    }
    if (built) paintBuilt(c, b, i, pal, SPAN / 2, at, lmSeed, L, x0, x1, px)
    if (grove && i > 0) paintGrove(c, b, i, pal, at, lmSeed, L, x0, x1)
    if (markKind === 5) for (const m of marks) if (m[0] > x0 - 560 && m[0] < x1 + 560) paintBridge(c, b, pal, m[0], base - water, L, px, lmSeed)
    if (city !== null) paintSkyline(c, b, pal, city, base - 6, at, L, x0, x1, px, lmSeed)
    c.restore()
    const keep = Math.max(keepMin, Math.ceil((x1 - x0) / CHUNK) + 4)
    if (chunks.size > keep) {
      for (const [n, ch] of [...chunks].sort((p, q) => p[1].used - q[1].used).slice(0, chunks.size - keep)) {
        release(ch.cv)
        chunks.delete(n)
      }
    }
  }

  const rise = RISE[b.landmark]?.[i] ?? 0
  return {
    x: W / 2 - SPAN / 2,
    y: DROP[i],
    w: SPAN,
    h: H,
    depth: [0.08, 0.24, 0.46, 0.74][i],
    color: css(foot),
    endless: true,
    bounds: (x0, x1) => {
      const [hi, lo] = span(x0, x1)
      return [hi - Math.max(40, rise), lo + 20]
    },
    draw,
    warm,
    dispose: () => {
      for (const ch of chunks.values()) release(ch.cv)
      chunks.clear()
    },
  }
}

/** Glow and drifting ash above a volcano. */
function plume(c: CanvasRenderingContext2D, x: number, y: number, L: number, seed: number) {
  const rng = new Rng(seed)
  const puff = (px: number, py: number, r: number, col: string, a: number) => {
    const g = c.createRadialGradient(px, py, 0, px, py, r)
    g.addColorStop(0, `rgba(${col},${a})`)
    g.addColorStop(0.5, `rgba(${col},${a * 0.6})`)
    g.addColorStop(1, `rgba(${col},0)`)
    c.fillStyle = g
    c.fillRect(px - r, py - r, r * 2, r * 2)
  }
  puff(x, y, 120, '255,110,40', 0.45)
  for (let k = 0; k < 46; k++) {
    const t = k / 45
    const px = x - L * t * t * 150 + rng.range(-1, 1) * (8 + t * 30)
    const py = y - 4 - t * 95 + rng.range(-6, 6)
    const r = 14 + t * 34 + rng.range(0, 10)
    const a = 0.5 * (1 - t * 0.75)
    puff(px, py, r, '48,24,28', a)
    puff(px + L * r * 0.25, py + r * 0.3, r * 0.7, '255,120,50', a * 0.5 * (1 - t))
  }
  puff(x, y + 2, 40, '255,170,80', 0.6)
}
