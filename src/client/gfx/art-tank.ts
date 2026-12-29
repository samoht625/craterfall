import { BARREL } from '../../shared/game'
import { Rng } from '../../shared/math'
import { canvas, mix, rgba } from './biome'
import { release } from './cache'

/** Pre-rendered tank parts. Each sprite covers a fixed box in tank units. */

type G = CanvasRenderingContext2D
const TAU = Math.PI * 2

interface Pal {
  base: string
  light: string
  spec: string
  dark: string
  deep: string
  trim: string
}

interface Sprite {
  cv: HTMLCanvasElement
  x: number
  y: number
  w: number
  h: number
}

export function put(c: G, s: Sprite, dx = 0, dy = 0) {
  c.drawImage(s.cv, s.x + dx, s.y + dy, s.w, s.h)
}

/** Draws a sprite shifted along x, hiding whatever falls behind `cut`. */
export function putFrom(c: G, s: Sprite, dx: number, cut: number) {
  const skip = Math.max(0, cut - (s.x + dx))
  const u = (skip / s.w) * s.cv.width
  c.drawImage(s.cv, u, 0, s.cv.width - u, s.cv.height, s.x + dx + skip, s.y, s.w - skip, s.h)
}

function sprite(x: number, y: number, w: number, h: number, k: number, paint: (g: G) => void): Sprite {
  const [cv, g] = canvas(w * k, h * k)
  g.scale(cv.width / w, cv.height / h)
  g.translate(-x, -y)
  g.lineJoin = 'round'
  g.lineCap = 'round'
  paint(g)
  return { cv, x, y, w, h }
}

/** A polygon with rounded corners. */
function shape(pts: number[], r = 0.5): Path2D {
  const p = new Path2D()
  const n = pts.length / 2
  const P = (i: number) => [pts[((i + n) % n) * 2], pts[((i + n) % n) * 2 + 1]]
  const [ax, ay] = P(n - 1)
  const [bx, by] = P(0)
  p.moveTo((ax + bx) / 2, (ay + by) / 2)
  for (let i = 0; i < n; i++) {
    const [x, y] = P(i)
    const [nx, ny] = P(i + 1)
    p.arcTo(x, y, (x + nx) / 2, (y + ny) / 2, r)
  }
  p.closePath()
  return p
}
function rrect(x: number, y: number, w: number, h: number, r: number) {
  const p = new Path2D()
  p.roundRect(x, y, w, h, r)
  return p
}
function circ(x: number, y: number, r: number) {
  const p = new Path2D()
  p.arc(x, y, r, 0, TAU)
  return p
}
function ell(x: number, y: number, rx: number, ry: number) {
  const p = new Path2D()
  p.ellipse(x, y, rx, ry, 0, 0, TAU)
  return p
}
function lin(g: G, x0: number, y0: number, x1: number, y1: number, ...st: (string | number)[]) {
  const gr = g.createLinearGradient(x0, y0, x1, y1)
  for (let i = 0; i < st.length; i += 2) gr.addColorStop(st[i] as number, st[i + 1] as string)
  return gr
}
function rad(g: G, x: number, y: number, r: number, ...st: (string | number)[]) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r)
  for (let i = 0; i < st.length; i += 2) gr.addColorStop(st[i] as number, st[i + 1] as string)
  return gr
}
function fill(g: G, p: Path2D, s: string | CanvasGradient) {
  g.fillStyle = s
  g.fill(p)
}
function stroke(g: G, p: Path2D, s: string | CanvasGradient, w: number) {
  g.strokeStyle = s
  g.lineWidth = w
  g.stroke(p)
}
function seg(g: G, pts: number[], s: string | CanvasGradient, w: number) {
  g.beginPath()
  g.moveTo(pts[0], pts[1])
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1])
  g.strokeStyle = s
  g.lineWidth = w
  g.stroke()
}
function inside(g: G, p: Path2D, fn: () => void) {
  g.save()
  g.clip(p)
  fn()
  g.restore()
}
/** Soft elliptical blot. */
function blot(g: G, x: number, y: number, rx: number, ry: number, col: string, a: number) {
  g.save()
  g.translate(x, y)
  g.scale(1, ry / rx)
  g.fillStyle = rad(g, 0, 0, rx, 0, rgba(col, a), 0.5, rgba(col, a * 0.5), 1, rgba(col, 0))
  g.fillRect(-rx, -rx, rx * 2, rx * 2)
  g.restore()
}

interface Ink {
  p: Pal
  light: string
  shade: string
  /** Screen-left in local coordinates: the side the key light comes from. */
  L: number
  ink: string
  low: string
  k: number
  rng: Rng
}

const STEEL = { ink: '#0e1118', deep: '#1a1e27', dark: '#2c323e', mid: '#4a5262', light: '#7d8799', hi: '#c3cbd8' }

/** Paints a beveled armor plate: form gradient, inner bevel light and shade, rim. */
function plate(g: G, I: Ink, p: Path2D, y0: number, y1: number, x0: number, x1: number, tone = 0, bevel = 0.55) {
  const pal = I.p
  const top = tone > 0 ? mix(pal.light, pal.spec, tone * 0.6) : mix(pal.light, pal.base, 0.25 - tone)
  const mid = tone > 0 ? mix(pal.base, pal.light, tone) : mix(pal.base, pal.dark, -tone)
  const low = tone > 0 ? mix(I.low, pal.base, tone) : mix(I.low, pal.deep, -tone * 0.6)
  fill(g, p, lin(g, 0, y0, 0, y1, 0, top, 0.28, mid, 0.7, mix(mid, low, 0.5), 1, low))
  inside(g, p, () => {
    const xa = I.L < 0 ? x0 : x1
    const xb = I.L < 0 ? x1 : x0
    g.fillStyle = lin(g, xa, 0, xb, 0, 0, rgba(pal.light, 0.25), 0.5, rgba(pal.light, 0), 1, rgba(I.ink, 0.28))
    g.fillRect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2)
    // Bevel: shade on the lower inner edge, light on the upper.
    g.save()
    g.translate(I.L * bevel * 0.35, -bevel * 0.7)
    stroke(g, p, rgba(I.ink, 0.35), bevel * 1.6)
    g.restore()
    g.save()
    g.translate(-I.L * bevel * 0.3, bevel * 0.7)
    stroke(g, p, lin(g, 0, y0, 0, y1, 0, rgba(mix(pal.spec, I.light, 0.5), 0.95), 0.45, rgba(pal.light, 0.35), 0.8, rgba(pal.light, 0)), bevel * 1.5)
    g.restore()
  })
}

function outline(g: G, I: Ink, p: Path2D, w = 0.5) {
  stroke(g, p, I.ink, w)
}

function metal(g: G, I: Ink, p: Path2D, y0: number, y1: number, tone = 0) {
  const a = tone < 0 ? mix(STEEL.light, STEEL.dark, -tone) : mix(STEEL.light, STEEL.hi, tone)
  const b = tone < 0 ? mix(STEEL.mid, STEEL.deep, -tone) : mix(STEEL.mid, STEEL.light, tone)
  fill(g, p, lin(g, 0, y0, 0, y1, 0, mix(a, I.light, 0.12), 0.35, b, 1, mix(STEEL.deep, I.shade, 0.3)))
  stroke(g, p, STEEL.ink, 0.35)
}

/** A horizontal cylinder between x0 and x1. */
function cyl(g: G, x0: number, x1: number, cy: number, r0: number, r1: number, c: [string, string, string, string], r = 0.3) {
  const p = shape([x0, cy - r0, x1, cy - r1, x1, cy + r1, x0, cy + r0], r)
  const R = Math.max(r0, r1)
  fill(g, p, lin(g, 0, cy - R, 0, cy + R, 0, c[1], 0.22, c[0], 0.42, c[1], 0.75, c[2], 0.92, c[3], 1, c[2]))
  return p
}

function rivet(g: G, I: Ink, x: number, y: number, r = 0.32) {
  fill(g, circ(x - I.L * 0.1, y + 0.14, r), rgba(I.ink, 0.55))
  fill(g, circ(x, y, r * 0.85), mix(I.p.base, I.p.light, 0.5))
  fill(g, circ(x + I.L * 0.08, y - 0.1, r * 0.4), rgba(I.p.spec, 0.9))
}

function seam(g: G, I: Ink, pts: number[], w = 0.3) {
  seg(g, pts.map((v, i) => (i % 2 ? v + w * 0.9 : v - I.L * w * 0.6)), rgba(I.p.light, 0.45), w)
  seg(g, pts, rgba(I.ink, 0.6), w)
}

/** Fine paint mottling, scratches and edge chips. */
function weather(g: G, I: Ink, x0: number, y0: number, x1: number, y1: number, n: number) {
  const R = I.rng
  for (let i = 0; i < n * 0.5; i++) {
    const x = R.range(x0, x1)
    const y = R.range(y0, y1)
    const s = R.range(1, 3)
    blot(g, x, y, s * 1.6, s, i % 2 ? I.ink : I.p.light, R.range(0.04, 0.09))
  }
  if (I.k < 3) return
  for (let i = 0; i < n; i++) {
    const x = R.range(x0, x1)
    const y = R.range(y0, y1)
    const l = R.range(0.4, 1.6)
    const a = R.range(-0.5, 0.5)
    seg(g, [x, y, x + Math.cos(a) * l, y + Math.sin(a) * l], i % 3 ? rgba(I.p.spec, 0.22) : rgba(I.ink, 0.25), 0.12)
  }
  for (let i = 0; i < n * 0.6; i++) {
    const x = R.range(x0, x1)
    const y = R.range(y0, y1)
    g.fillStyle = lin(g, 0, y, 0, y + 3, 0, rgba(I.ink, 0.16), 1, rgba(I.ink, 0))
    g.fillRect(x, y, R.range(0.15, 0.4), 3)
  }
}

function chips(g: G, I: Ink, x0: number, y0: number, x1: number, y1: number, n: number) {
  if (I.k < 3) return
  for (let i = 0; i < n; i++) {
    const t = I.rng.next()
    const x = x0 + (x1 - x0) * t
    const y = y0 + (y1 - y0) * t + I.rng.range(0.1, 0.5)
    fill(g, ell(x, y, I.rng.range(0.15, 0.45), I.rng.range(0.08, 0.18)), i % 2 ? 'rgba(40,36,40,0.5)' : 'rgba(220,220,225,0.45)')
  }
}

// ------------------------------------------------------------------ shapes

const HULL_PTS = [-17.2, -7.4, -16.2, -12, 11, -12, 18.2, -9, 16.8, -6.4, -16.4, -6.4]
const DECK_PTS = [-16.2, -12, -14.2, -14, 9.8, -14, 16.4, -11, 18.2, -9, 11, -12]
const TURRET_PTS = [-8.8, -0.6, -10, -3, -8.8, -5.6, -6, -7.4, 2.2, -7.7, 5.8, -5.9, 8.4, -2.8, 8, -0.8, 6.4, 0.2, -7.6, 0.2]
const ROOF_PTS = [-10, -3, -8.8, -5.6, -6, -7.4, 2.2, -7.7, 5.8, -5.9, 8.4, -2.8, 5, -4.3, -7.2, -4.3]

/** How far the turret art sits below the pivot, to seat it in the hull. */
const DROP = 0.5

let hitShapes: { hull: Path2D; turret: Path2D } | null = null
export function flashShapes() {
  if (!hitShapes) {
    const hull = shape(HULL_PTS, 0.6)
    hull.addPath(shape(DECK_PTS, 0.6))
    hull.addPath(shape([-16, -7.8, 16.6, -7.8, 15, -5, -15, -5], 0.4))
    const turret = new Path2D()
    turret.addPath(shape(TURRET_PTS, 0.9), { f: DROP })
    hitShapes = { hull, turret }
  }
  return hitShapes
}

// ------------------------------------------------------------------ track

/** Track loop: sprocket at the rear, idler at the front, flat run on the ground. */
const LOOP: [number, number, number][] = [
  [-14.8, -4.6, 2.8],
  [15, -4.4, 2.7],
  [11.2, -2.1, 3.05],
  [-11.2, -2.1, 3.05],
]
const WHEELS = [-11.2, -6.72, -2.24, 2.24, 6.72, 11.2]
const WY = -2.1
const WR = 2.2
const TRACK_FRAMES = 8
/** Distance the track travels over one full cycle of frames. */
let TRACK_CYCLE = 0

let loopPts: number[] | null = null
let loopLen = 0
let linkN = 0
/** Evenly spaced samples around the belt: x, y. */
function loop() {
  if (loopPts) return loopPts
  // Convex hull of the sampled circles.
  const pts: [number, number][] = []
  for (const [x, y, r] of LOOP) for (let i = 0; i < 48; i++) pts.push([x + Math.cos((i / 48) * TAU) * r, y + Math.sin((i / 48) * TAU) * r])
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (src: [number, number][]) => {
    const h: [number, number][] = []
    for (const p of src) {
      while (h.length >= 2 && cr(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop()
      h.push(p)
    }
    h.pop()
    return h
  }
  const hull = [...half(pts), ...half(pts.slice().reverse())]
  const cum = [0]
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]
    const b = hull[(i + 1) % hull.length]
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]))
  }
  loopLen = cum[hull.length]
  linkN = Math.round(loopLen / 1.9 / 2) * 2
  TRACK_CYCLE = (loopLen / linkN) * 2
  const N = 720
  const out: number[] = []
  let j = 0
  for (let i = 0; i < N; i++) {
    const d = (i / N) * loopLen
    while (cum[j + 1] < d) j++
    const a = hull[j]
    const b = hull[(j + 1) % hull.length]
    const t = (d - cum[j]) / (cum[j + 1] - cum[j] || 1)
    out.push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
  }
  loopPts = out
  return out
}
function loopPath(inset = 0) {
  const P = loop()
  const N = P.length / 2
  const p = new Path2D()
  for (let i = 0; i < N; i += 4) {
    const [x, y, nx, ny] = onLoop(i / N)
    const X = x - nx * inset
    const Y = y - ny * inset
    if (i) p.lineTo(X, Y)
    else p.moveTo(X, Y)
  }
  p.closePath()
  return p
}
function onLoop(t: number) {
  const P = loop()
  const N = P.length / 2
  const f = (((t % 1) + 1) % 1) * N
  const i = Math.floor(f) % N
  const j = (i + 1) % N
  const u = f - Math.floor(f)
  const a = (i + N - 3) % N
  const b = (i + 3) % N
  const dx = P[b * 2] - P[a * 2]
  const dy = P[b * 2 + 1] - P[a * 2 + 1]
  const l = Math.hypot(dx, dy) || 1
  // Clockwise on screen, so the outward normal is (dy, -dx).
  return [P[i * 2] + (P[j * 2] - P[i * 2]) * u, P[i * 2 + 1] + (P[j * 2 + 1] - P[i * 2 + 1]) * u, dy / l, -dx / l]
}

const TB = [-19.5, -10, 39, 12.2]

function trackBase(I: Ink, f: number) {
  return sprite(TB[0], TB[1], TB[2], TB[3], I.k, (g) => {
    g.scale(f, 1)
    const outer = loopPath()
    // Far track.
    g.save()
    g.translate(-0.9, -1.3)
    fill(g, outer, '#0b0d12')
    g.restore()
    fill(g, outer, '#14171e')
    stroke(g, outer, '#0a0c10', 0.5)
    const inner = loopPath(1.05)
    fill(g, inner, lin(g, 0, -8, 0, 0.5, 0, '#0d0f14', 0.5, mix('#262b35', I.shade, 0.3), 1, '#15181f'))
    inside(g, inner, () => {
      // Lower hull behind the wheels and suspension arms.
      g.fillStyle = lin(g, 0, -7.5, 0, -2.5, 0, mix(I.p.deep, '#15181f', 0.4), 1, mix(I.p.dark, '#20242c', 0.55))
      g.fillRect(-16, -8, 32, 5)
      for (const x of WHEELS) {
        seg(g, [x - 1.6, -5.6, x, WY], '#0e1015', 1.3)
        seg(g, [x - 1.6, -5.6, x, WY], STEEL.dark, 0.8)
      }
    })
    // Static wheel bodies.
    for (const x of WHEELS) {
      blot(g, x - I.L * 0.4, WY + 0.5, WR * 1.35, WR * 1.35, '#000000', 0.6)
      fill(g, circ(x, WY, WR), '#101217')
      stroke(g, circ(x, WY, WR - 0.18), lin(g, 0, WY - WR, 0, WY + WR, 0, '#4a505c', 0.5, '#1c1f26', 1, '#2a2622'), 0.3)
      const rim = mix(STEEL.light, I.p.dark, 0.3)
      fill(g, circ(x, WY, 1.68), lin(g, x + I.L, WY - 1.6, x - I.L, WY + 1.6, 0, mix(rim, I.light, 0.5), 0.5, rim, 1, mix(rim, '#0c0e12', 0.65)))
      fill(g, circ(x, WY, 1.3), lin(g, 0, WY - 1.3, 0, WY + 1.3, 0, mix(rim, '#0c0e12', 0.6), 1, mix(rim, STEEL.light, 0.2)))
    }
    for (const [x, y, r] of LOOP.slice(0, 2)) {
      fill(g, circ(x, y, r - 0.95), '#101217')
      fill(g, circ(x, y, r - 1.15), lin(g, 0, y - 1.6, 0, y + 1.6, 0, STEEL.light, 0.5, STEEL.mid, 1, STEEL.deep))
    }
  })
}

function trackFrame(I: Ink, f: number, base: Sprite, n: number) {
  return sprite(TB[0], TB[1], TB[2], TB[3], I.k, (g) => {
    put(g, base)
    g.scale(f, 1)
    const ph = n / TRACK_FRAMES
    // Moving right turns the wheels clockwise on screen; one cycle is about one spoke.
    const spokes = 5
    const spin = (ph * TAU * f) / spokes
    for (let w = 0; w < WHEELS.length; w++) {
      const x = WHEELS[w]
      for (let s = 0; s < spokes; s++) {
        const a = spin + (s / spokes) * TAU + w * 0.7
        const hx = x + Math.cos(a) * 0.95
        const hy = WY + Math.sin(a) * 0.95
        fill(g, circ(hx, hy, 0.3), '#12151b')
      }
      fill(g, circ(x, WY, 0.52), lin(g, 0, WY - 0.5, 0, WY + 0.5, 0, STEEL.hi, 1, STEEL.dark))
    }
    LOOP.slice(0, 2).forEach(([x, y, r], i) => {
      const teeth = 6
      for (let s = 0; s < teeth; s++) {
        const a = (ph * TAU * f) / teeth + (s / teeth) * TAU
        const ca = Math.cos(a)
        const sa = Math.sin(a)
        const R = r - 1.2
        if (i === 0) seg(g, [x + ca * R * 0.8, y + sa * R * 0.8, x + ca * (R + 0.45), y + sa * (R + 0.45)], STEEL.light, 0.5)
        fill(g, circ(x + ca * R * 0.58, y + sa * R * 0.58, 0.3), '#12151b')
      }
      fill(g, circ(x, y, 0.55), lin(g, 0, y - 0.5, 0, y + 0.5, 0, STEEL.hi, 1, STEEL.dark))
    })
    // Links.
    const pitch = loopLen / linkN
    for (let i = 0; i < linkN; i++) {
      const [x, y, nx, ny] = onLoop((i + ph * 2 * f) / linkN)
      const up = -ny
      const side = nx * I.L
      const l = Math.max(0, Math.min(1, 0.42 + up * 0.45 + side * 0.2))
      const dust = Math.max(0, Math.min(1, (y + 3) / 4))
      let c = l < 0.5 ? mix('#23272f', '#59606e', l * 2) : mix('#59606e', '#9aa2b0', (l - 0.5) * 2)
      c = mix(c, '#6e5a48', dust * 0.4 + (i % 2) * 0.08)
      g.save()
      g.translate(x - nx * 0.55, y - ny * 0.55)
      g.rotate(Math.atan2(ny, nx))
      g.fillStyle = c
      g.fillRect(-0.5, -pitch * 0.4, 1.0, pitch * 0.8)
      g.fillStyle = mix(c, '#d8dde6', 0.3)
      g.fillRect(0.22, -pitch * 0.4, 0.28, pitch * 0.8)
      g.fillStyle = 'rgba(8,9,12,0.55)'
      g.fillRect(-0.5, -0.12, 0.6, 0.24)
      g.restore()
    }
    // Occlusion under the hull.
    inside(g, loopPath(-0.3), () => {
      g.fillStyle = lin(g, 0, -7.6, 0, -2.4, 0, 'rgba(6,7,12,0.85)', 0.5, 'rgba(6,7,12,0.6)', 1, 'rgba(6,7,12,0)')
      g.fillRect(-20, -10, 40, 8)
    })
  })
}

// ------------------------------------------------------------------ hull

function hull(I: Ink, f: number) {
  return sprite(-20, -17.5, 40, 13.5, I.k, (g) => {
    g.scale(f, 1)
    const P = I.p
    const body = shape(HULL_PTS, 0.6)
    const deck = shape(DECK_PTS, 0.6)
    const across = (x0: number, x1: number, a: string, b: string, c: string) => lin(g, I.L < 0 ? x0 : x1, 0, I.L < 0 ? x1 : x0, 0, 0, a, 0.45, b, 1, c)
    const mark = (y0: number, y1: number) => lin(g, 0, y0, 0, y1, 0, mix(P.trim, '#ffffff', 0.5), 1, mix(P.trim, P.base, 0.3))

    // Exhaust stack and antenna mount.
    const stack = rrect(-14.3, -16.4, 1.8, 4, 0.3)
    fill(g, stack, across(-14.3, -12.5, STEEL.light, STEEL.mid, STEEL.deep))
    stroke(g, stack, STEEL.ink, 0.35)
    fill(g, ell(-13.4, -16.4, 1, 0.38), '#0a0b0e')
    stroke(g, ell(-13.4, -16.4, 1, 0.38), STEEL.light, 0.2)
    metal(g, I, shape([-12.7, -13, -12.4, -15.4, -11.6, -15.4, -11.3, -13], 0.2), -15.4, -13)

    // Fuel drum on the tail.
    const drum = rrect(-18.8, -12.2, 3, 4.6, 0.8)
    fill(g, drum, across(-18.8, -15.8, '#8a93a2', '#4b5260', '#22262f'))
    for (const y of [-10.9, -9]) seg(g, [-18.7, y, -16, y], 'rgba(10,12,16,0.6)', 0.3)
    stroke(g, drum, STEEL.ink, 0.4)

    stroke(g, deck, I.ink, 1.0)
    stroke(g, body, I.ink, 1.0)

    // Top deck.
    const xa = I.L < 0 ? -16 : 16
    fill(g, deck, lin(g, xa, -14, -xa, -10.5, 0, mix(P.light, P.spec, 0.2), 0.5, mix(P.light, P.base, 0.15), 1, mix(P.light, P.base, 0.7)))
    inside(g, deck, () => {
      fill(g, shape([11, -12, 9.8, -14.2, 19, -11.5, 19, -8.5], 0), I.L > 0 ? rgba(P.spec, 0.25) : rgba(P.dark, 0.4))
      for (let i = 0; i < 5; i++) {
        const x = -15.2 + i * 1.05
        fill(g, shape([x, -12.5, x + 0.9, -13.6, x + 1.45, -13.6, x + 0.55, -12.5], 0), rgba(I.ink, 0.7))
      }
      // Spare track links on the glacis.
      for (let i = 0; i < 3; i++) {
        const x = 11 + i * 1.2
        const y = -13 + i * 0.52
        fill(g, shape([x, y + 0.9, x + 0.5, y - 0.3, x + 1.4, y + 0.1, x + 0.9, y + 1.3], 0.1), i % 2 ? STEEL.mid : STEEL.dark)
      }
      blot(g, 0, -11.8, 13, 2.8, I.ink, 0.8)
      seg(g, [-14.2, -13.8, 9.8, -13.8, 16.4, -10.9], rgba(I.light, 0.8), 0.5)
    })

    // Raised collar the turret sits in, tall enough to meet it on a slope.
    const collar = shape([-8.4, -11.8, -7.6, -14.2, -4.5, -15.6, 4.5, -15.6, 7.6, -14.2, 8.4, -11.8], 1.2)
    stroke(g, collar, I.ink, 0.8)
    plate(g, I, collar, -15.6, -11.5, -8.4, 8.4, -0.25, 0.5)
    fill(g, rrect(-5.5, -15.8, 11, 1.3, 0.6), lin(g, 0, -15.8, 0, -14.5, 0, STEEL.mid, 1, STEEL.ink))

    // Side armor.
    plate(g, I, body, -12, -7.6, -17.2, 18.2, 0, 0.6)
    inside(g, body, () => {
      weather(g, I, -17, -12, 18, -7, 26)
      g.fillStyle = lin(g, 0, -12, 0, -10, 0, rgba(P.spec, 0.22), 1, rgba(P.spec, 0))
      g.fillRect(-18, -12.5, 37, 3)
      fill(g, shape([11, -12.2, 19, -9, 17, -6, 12.8, -6], 0), I.L > 0 ? rgba(P.light, 0.35) : rgba(I.ink, 0.3))
      fill(g, shape([-18, -6, -18, -12.5, -14.2, -12.5, -15.2, -6], 0), I.L < 0 ? rgba(P.light, 0.25) : rgba(I.ink, 0.3))
      blot(g, -0.5, -11.6, 11.5, 2.2, I.ink, 0.6)
      seam(g, I, [-14.2, -12, -15.2, -7])
      seam(g, I, [11, -12, 12.8, -7])
      seam(g, I, [-9.6, -12, -9.6, -7.6])
      seam(g, I, [5.2, -12, 5.2, -7.6])
      g.fillStyle = lin(g, 0, -9.6, 0, -7.8, 0, 'rgba(50,36,28,0)', 1, 'rgba(50,36,28,0.3)')
      g.fillRect(-18, -9.6, 37, 4)
      chips(g, I, -15.5, -11.9, 10.5, -11.9, 16)
    })
    const vent = rrect(-13.8, -10.9, 3.5, 2.2, 0.35)
    fill(g, vent, mix(P.deep, '#101218', 0.5))
    for (let i = 0; i < 3; i++) seg(g, [-13.4, -10.4 + i * 0.6, -10.7, -10.4 + i * 0.6], rgba(P.light, 0.55), 0.25)
    stroke(g, vent, rgba(I.ink, 0.8), 0.25)
    for (const o of [0, 2.2]) {
      const ch = shape([-3.4 + o, -9.7, -2.1 + o, -9.7, -1.2 + o, -9.15, -2.1 + o, -8.6, -3.4 + o, -8.6, -2.5 + o, -9.15], 0.05)
      fill(g, ch, mark(-9.7, -8.6))
    }
    g.beginPath()
    g.moveTo(5.9, -9.6)
    g.quadraticCurveTo(8.6, -8.4, 11.3, -9.8)
    g.strokeStyle = rgba(I.ink, 0.7)
    g.lineWidth = 0.65
    g.stroke()
    g.strokeStyle = '#9a9284'
    g.lineWidth = 0.32
    g.stroke()
    for (const x of [-8.6, -6.6, -4.6, 2.4, 4.4]) rivet(g, I, x, -9.2, 0.28)
    rivet(g, I, 5.9, -9.6)
    rivet(g, I, 11.3, -9.8)
    outline(g, I, body, 0.4)
    seg(g, [-15.9, -11.95, 11, -11.95, 17.8, -9.1], rgba(mix(I.light, P.spec, 0.4), 0.9), 0.38)

    // Skirts.
    const n = 6
    const x0 = -16.2
    const sw = 32.8 / n
    const y0 = -7.9
    const y1 = -5
    for (let i = 0; i < n; i++) {
      const a = x0 + i * sw + 0.14
      const b = a + sw - 0.28
      const pts = i === 0 ? [a - 0.8, y0, b, y0, b, y1, a + 1.8, y1] : i === n - 1 ? [a, y0, b + 1.4, y0, b - 1.4, y1, a, y1] : [a, y0, b, y0, b, y1 - 0.5, b - 0.5, y1, a + 0.5, y1, a, y1 - 0.5]
      const sk = shape(pts, 0.3)
      stroke(g, sk, I.ink, 0.7)
      plate(g, I, sk, y0, y1, a, b, i % 2 ? -0.2 : -0.1, 0.4)
      inside(g, sk, () => {
        if (i > 0 && i < n - 1) {
          g.fillStyle = rgba(P.trim, 0.8)
          g.fillRect(a, -6.85, sw, 0.5)
        }
        g.fillStyle = lin(g, 0, -6.8, 0, y1, 0, 'rgba(90,70,52,0)', 1, 'rgba(90,70,52,0.45)')
        g.fillRect(a - 1, -6.8, sw + 3, 2)
        chips(g, I, a, y1 - 0.7, b, y1 - 0.7, 4)
      })
      rivet(g, I, a + 1.1, -5.8, 0.22)
      rivet(g, I, b - 1.1, -5.8, 0.22)
    }
    const rail = rrect(-17.4, -8.4, 35.8, 1, 0.45)
    stroke(g, rail, I.ink, 0.5)
    fill(g, rail, lin(g, 0, -8.4, 0, -7.4, 0, mix(P.light, P.spec, 0.4), 0.5, P.base, 1, P.dark))

    fill(g, rrect(-17.5, -10.1, 0.9, 1.2, 0.25), '#ff4a3a')
    fill(g, rrect(-17.4, -10, 0.4, 0.5, 0.1), '#ffc0b0')

    // Headlamp in an armored housing.
    const hs = shape([13.6, -9.8, 13.8, -11.7, 16, -11.7, 16.3, -9.4], 0.4)
    metal(g, I, hs, -11.7, -9.4, -0.1)
    fill(g, rrect(15.4, -11.3, 1.1, 1.6, 0.4), lin(g, 0, -11.3, 0, -9.7, 0, '#ffffff', 1, '#ffd27a'))
    seg(g, [14, -11.5, 15.8, -11.5], rgba(I.light, 0.6), 0.2)
  })
}

// ------------------------------------------------------------------ turret

function turret(I: Ink, f: number) {
  return sprite(-14, -11, 28, 15.5, I.k, (g) => {
    g.scale(f, 1)
    g.translate(0, DROP)
    const P = I.p
    const body = shape(TURRET_PTS, 0.9)
    const roof = shape(ROOF_PTS, 0.7)

    // Ring under the turret.
    blot(g, -0.4, 0.6, 11.5, 2, '#05060a', 0.6)
    const neck = rrect(-7.6, -1, 14.2, 1.7, 0.7)
    fill(g, neck, lin(g, 0, 0.3, 0, 0.7, 0, STEEL.ink, 1, STEEL.dark))
    stroke(g, neck, STEEL.ink, 0.35)

    // Bustle rack with a bedroll.
    const roll = rrect(-12.6, -5, 4.2, 2.4, 1.2)
    fill(g, roll, lin(g, 0, -5, 0, -2.6, 0, '#b0a27e', 0.4, '#7c7058', 1, '#3e382e'))
    for (const x of [-11.6, -10.3]) seg(g, [x, -4.9, x, -2.7], '#2e2a24', 0.35)
    stroke(g, roll, '#1a1814', 0.35)
    const rack = rrect(-12.8, -3, 4.4, 2.3, 0.3)
    fill(g, rack, mix(P.deep, '#15171d', 0.5))
    for (let i = 0; i < 4; i++) seg(g, [-12.4 + i * 1.1, -2.9, -12.4 + i * 1.1, -0.8], STEEL.mid, 0.3)
    stroke(g, rack, STEEL.ink, 0.6)
    stroke(g, rack, STEEL.light, 0.25)

    // Commander's cupola.
    const cup = shape([-5.6, -6.6, -5.4, -9.1, -1, -9.1, -0.8, -6.6], 0.5)
    stroke(g, cup, I.ink, 0.8)
    plate(g, I, cup, -9.1, -6.8, -5.6, -0.8, 0)
    fill(g, rrect(-5.1, -8.6, 3.8, 0.7, 0.3), '#141820')
    for (let i = 0; i < 3; i++) fill(g, rrect(-4.85 + i * 1.2, -8.48, 0.85, 0.44, 0.1), i === 2 ? '#8feaff' : '#4a7a98')
    const hatch = shape([-5.8, -8.9, -5.2, -10, -1.2, -10, -0.6, -8.9], 0.4)
    stroke(g, hatch, I.ink, 0.7)
    fill(g, hatch, lin(g, 0, -10, 0, -8.9, 0, mix(P.light, P.spec, 0.5), 1, P.base))
    seg(g, [-3.9, -10.3, -2.5, -10.3], I.ink, 0.35)

    // Gunner's sight.
    const sg = shape([-0.6, -7, -0.5, -9, 1.2, -9, 1.7, -8.5, 1.7, -7], 0.3)
    stroke(g, sg, STEEL.ink, 0.6)
    metal(g, I, sg, -9, -7.2)
    fill(g, rrect(0.9, -8.65, 0.8, 0.8, 0.2), lin(g, 0, -8.65, 0, -7.85, 0, '#d8fbff', 0.5, '#58d0f0', 1, '#1a6a9a'))

    stroke(g, body, I.ink, 1.0)
    plate(g, I, body, -5.4, 0.2, -10, 8.4, 0.05, 0.6)
    inside(g, body, () => {
      weather(g, I, -10, -6, 8.5, 0.2, 20)
      const xa = I.L < 0 ? -9 : 8
      fill(g, roof, lin(g, xa, -7.7, -xa, -4, 0, mix(P.light, P.spec, 0.3), 0.5, mix(P.light, P.base, 0.1), 1, mix(P.light, P.base, 0.65)))
      fill(g, shape([5, -4.3, 9, -3, 9, 1, 5.6, 1], 0), I.L > 0 ? rgba(P.light, 0.4) : rgba(I.ink, 0.35))
      fill(g, shape([2.2, -8.1, 9, -6.5, 9, -2.6, 5, -4.3], 0), I.L > 0 ? rgba(P.spec, 0.3) : rgba(P.dark, 0.4))
      fill(g, shape([-11, -3.6, -7.2, -4.3, -7.6, 1, -11, 1], 0), I.L < 0 ? rgba(P.light, 0.3) : rgba(I.ink, 0.35))
      fill(g, shape([-11, -6.5, -6, -7.9, -7.2, -4.3, -11, -2.8], 0), I.L < 0 ? rgba(P.spec, 0.25) : rgba(P.dark, 0.4))
      fill(g, shape([-11, -0.8, 9, -0.8, 9, 1, -11, 1], 0), rgba(I.ink, 0.4))
      blot(g, I.L * 3 - 1, -6.3, 5.5, 1.1, '#ffffff', 0.3)
      blot(g, -3.2, -6.9, 3.4, 0.7, I.ink, 0.45)
      blot(g, 0.6, -7.2, 1.8, 0.5, I.ink, 0.45)
      fill(g, ell(-0.8, -5.6, 2.5, 0.68), rgba(I.ink, 0.3))
      fill(g, ell(-0.8, -5.75, 2.2, 0.53), mix(P.light, P.spec, 0.25))
      chips(g, I, -7, -4.3, 5, -4.3, 10)
      g.fillStyle = lin(g, 0, -2.6, 0, 0.2, 0, rgba(I.ink, 0), 1, rgba(I.ink, 0.35))
      g.fillRect(-11, -2.6, 21, 4)
    })
    seg(g, [-9.6, -3.1, -7.2, -4.3, 5, -4.3, 8.1, -2.9], rgba(mix(I.light, P.spec, 0.4), 0.85), 0.36)
    seg(g, [-8.5, -5.6, -6, -7.2, 2.2, -7.5, 5.6, -5.8], rgba(I.light, 0.8), 0.35)
    seg(g, [-6, -7.2, -7.2, -4.3], rgba(I.light, 0.35), 0.25)
    seg(g, [2.2, -7.5, 5, -4.3], rgba(I.light, 0.35), 0.25)
    seam(g, I, [5, -4.2, 5.5, 0], 0.22)
    seam(g, I, [-7.2, -4.2, -7.6, 0], 0.22)

    // Appliqué armor with the team mark.
    const ap = shape([-6.4, -3.8, 3.3, -3.8, 4.1, -3, 4.1, -1.1, -6.4, -1.1], 0.35)
    g.save()
    g.translate(-I.L * 0.2, 0.35)
    fill(g, ap, rgba(I.ink, 0.5))
    g.restore()
    plate(g, I, ap, -3.8, -1.1, -6.4, 4.1, 0.1, 0.35)
    stroke(g, ap, rgba(I.ink, 0.75), 0.25)
    for (let i = 0; i < 3; i++) {
      const x = -4.6 + i * 1.65
      fill(g, shape([x + 0.6, -3.25, x + 1.55, -3.25, x + 0.95, -1.65, x, -1.65], 0.05), lin(g, 0, -3.25, 0, -1.65, 0, mix(P.trim, '#ffffff', 0.5), 1, mix(P.trim, P.base, 0.25)))
    }
    fill(g, circ(2, -2.45, 0.95), rgba(I.ink, 0.55))
    fill(g, circ(2, -2.45, 0.74), P.trim)
    fill(g, circ(2, -2.45, 0.36), P.base)
    rivet(g, I, -5.7, -3.1, 0.22)
    rivet(g, I, -5.7, -1.8, 0.22)

    // Mantlet.
    const mt = shape([6.2, -4.2, 8.4, -3.7, 9.5, -2.3, 9.5, -0.2, 8.7, 0.6, 6.4, 0.4], 0.6)
    stroke(g, mt, I.ink, 0.8)
    plate(g, I, mt, -4.4, 1, 5.9, 9.9, -0.12, 0.5)
    seg(g, [7.2, -3.1, 7.3, -0.3], rgba(I.ink, 0.4), 0.25)
    rivet(g, I, 8.3, -2.4, 0.28)
    rivet(g, I, 8.3, -0.8, 0.28)
  })
}

// ------------------------------------------------------------------ barrel

/** Barrel along +x from the pivot; its root runs back far enough that recoil never opens a gap. */
function barrel(I: Ink) {
  const B = BARREL
  return sprite(-2.5, -3, B + 3.7, 6, I.k, (g) => {
    const P = I.p
    const gun: [string, string, string, string] = [mix(STEEL.hi, I.light, 0.3), '#6c7688', '#363d4b', '#1a1e27']
    const dark: [string, string, string, string] = ['#9aa4b6', '#4c5466', '#2a303c', '#14171e']
    const paint: [string, string, string, string] = [mix(P.light, P.spec, 0.5), P.base, P.dark, I.low]
    const paint2: [string, string, string, string] = [P.light, mix(P.base, P.dark, 0.4), mix(P.dark, P.deep, 0.4), I.ink]
    const part = (x0: number, x1: number, r0: number, r1: number, c: [string, string, string, string], r = 0.3) => {
      stroke(g, shape([x0, -r0, x1, -r1, x1, r1, x0, r0], r), '#0e1118', 0.75)
      return cyl(g, x0, x1, 0, r0, r1, c, r)
    }
    part(-2.4, B - 2, 1.45, 1.15, gun)
    // Thermal sleeve.
    const sl = part(-2.4, 11.8, 2.0, 1.8, paint, 0.4)
    inside(g, sl, () => {
      for (const x of [10.4]) {
        g.fillStyle = rgba(I.ink, 0.45)
        g.fillRect(x, -3, 0.3, 6)
        g.fillStyle = rgba(P.spec, 0.35)
        g.fillRect(x + 0.3, -3, 0.2, 6)
      }
      g.fillStyle = lin(g, 8, 0, 11.5, 0, 0, 'rgba(5,6,10,0.6)', 1, 'rgba(5,6,10,0)')
      g.fillRect(-3, -3, 15, 6)
    })
    // Fume extractor.
    const fe = part(12.8, 15.2, 1.8, 1.8, paint2, 0.8)
    inside(g, fe, () => {
      g.fillStyle = rgba(P.trim, 0.85)
      g.fillRect(13.7, -3, 0.6, 6)
      g.fillStyle = lin(g, 0, -2, 0, 2, 0, 'rgba(0,0,0,0)', 1, 'rgba(0,0,0,0.5)')
      g.fillRect(12, -3, 4, 6)
    })
    // Muzzle brake.
    const mb = part(B - 3.6, B + 0.4, 2.0, 2.1, dark, 0.6)
    inside(g, mb, () => {
      for (const x of [B - 2.8, B - 1.4]) {
        fill(g, rrect(x, -1.25, 0.8, 2.5, 0.3), '#0b0d12')
        g.fillStyle = 'rgba(200,210,225,0.4)'
        g.fillRect(x + 0.85, -1.2, 0.18, 2.4)
      }
      g.fillStyle = 'rgba(220,228,240,0.5)'
      g.fillRect(B - 0.1, -3, 0.3, 6)
    })
  })
}

function heat() {
  const B = BARREL
  return sprite(B - 8, -6, 13, 12, 4, (g) => {
    blot(g, B - 1.5, 0, 6, 5, '#ff7a2a', 0.55)
    fill(g, rrect(B - 3.6, -2.05, 4, 4.1, 0.6), lin(g, B - 3.6, 0, B + 0.4, 0, 0, 'rgba(255,110,40,0.55)', 1, 'rgba(255,200,120,0.95)'))
  })
}

// ------------------------------------------------------------------ flag

const FLAG_FRAMES = 16

/** One frame of rippling cloth, hoist at the origin, flying toward +x. */
function flag(I: Ink, n: number, force: number) {
  const len = 7.4 + force * 1.2
  const H = 4.4
  const droop = (1 - force) * 3.4
  const ph = (n / FLAG_FRAMES) * TAU
  const amp = 0.8 + force * 0.5
  const ang = (t: number) => ph - t * 7
  const off = (t: number) => Math.sin(ang(t)) * t * 1.15 * amp + droop * t * (0.7 + 0.3 * t)
  const topY = (t: number) => off(t) + t * 0.7
  const botY = (t: number) => off(t) + H - t * 0.9
  return sprite(-1, -1.8, 10.5, 10.5, Math.min(I.k, 8), (g) => {
    const P = I.p
    const N = 24
    const p = new Path2D()
    for (let i = 0; i <= N; i++) p.lineTo((i / N) * len, topY(i / N))
    p.lineTo(len * 0.76, (topY(0.76) + botY(0.76)) / 2)
    for (let i = N; i >= 0; i--) p.lineTo((i / N) * len, botY(i / N))
    p.closePath()
    stroke(g, p, I.ink, 0.5)
    fill(g, p, P.base)
    inside(g, p, () => {
      const band = (a: number, b: number, c: string) => {
        const q = new Path2D()
        for (let i = 0; i <= N; i++) q.lineTo((i / N) * len, topY(i / N) + (botY(i / N) - topY(i / N)) * a)
        for (let i = N; i >= 0; i--) q.lineTo((i / N) * len, topY(i / N) + (botY(i / N) - topY(i / N)) * b)
        fill(g, q, c)
      }
      band(-0.1, 0.22, rgba(P.light, 0.7))
      band(0.75, 1.1, rgba(P.dark, 0.7))
      band(0.4, 0.62, P.trim)
      const gr = g.createLinearGradient(0, 0, len, 0)
      const gr2 = g.createLinearGradient(0, 0, len, 0)
      for (let i = 0; i <= 16; i++) {
        const t = i / 16
        const v = -Math.cos(ang(t)) * Math.min(1, 0.3 + t * 1.5)
        gr.addColorStop(t, `rgba(255,250,240,${Math.max(0, v) * 0.35})`)
        gr2.addColorStop(t, rgba(I.ink, Math.max(0, -v) * 0.45))
      }
      g.fillStyle = gr
      g.fillRect(-1, -2, 11, 11)
      g.fillStyle = gr2
      g.fillRect(-1, -2, 11, 11)
      g.fillStyle = rgba(I.ink, 0.4)
      g.fillRect(0, -1, 0.6, 7)
    })
    // Finial.
    fill(g, circ(0, -0.2, 0.55), '#c8d0dc')
    stroke(g, circ(0, -0.2, 0.55), '#141820', 0.2)
  })
}

// ------------------------------------------------------------------ shared soft sprites

let shared: { shadow: Sprite; glow: Sprite; beam: Sprite; heat: Sprite } | null = null
export function softSprites() {
  if (shared) return shared
  const shadow = sprite(-26, -5, 52, 12, 3, (g) => {
    blot(g, 0, 1, 25, 5.6, '#05060c', 0.55)
    blot(g, 0, 1, 19, 3, '#05060c', 0.7)
    // Tight occlusion right under the tracks.
    blot(g, 0, 1, 15, 1.8, '#030408', 0.9)
    blot(g, -7, 1, 8, 1.5, '#030408', 0.7)
    blot(g, 7, 1, 8, 1.5, '#030408', 0.7)
  })
  const glow = sprite(-1, -1, 2, 2, 48, (g) => {
    g.fillStyle = rad(g, 0, 0, 1, 0, 'rgba(255,240,200,1)', 0.12, 'rgba(255,228,170,0.7)', 0.35, 'rgba(255,220,160,0.28)', 0.7, 'rgba(255,214,150,0.07)', 1, 'rgba(255,214,150,0)')
    g.fillRect(-1, -1, 2, 2)
  })
  // Beam from the lamp at the origin, 30 units long.
  const beam = sprite(0, -9, 32, 20, 4, (g) => {
    const img = g.createImageData(128, 80)
    for (let y = 0; y < 80; y++)
      for (let x = 0; x < 128; x++) {
        const u = (x + 0.5) / 4
        const v = (y + 0.5) / 4 - 9
        const t = u / 31
        if (t >= 1) continue
        const c = t * 2.5
        const hw = 0.8 + t * 7.5
        const d = Math.abs(v - c) / hw
        if (d >= 1) continue
        const a = (1 - d * d) ** 2 * (1 - t) ** 1.4 * Math.min(1, u / 1.5)
        const o = (y * 128 + x) * 4
        img.data[o] = 255
        img.data[o + 1] = 226
        img.data[o + 2] = 170
        img.data[o + 3] = a * 255
      }
    g.putImageData(img, 0, 0)
  })
  shared = { shadow, glow, beam, heat: heat() }
  return shared
}

// ------------------------------------------------------------------ kits

export class TankKit {
  private I: [Ink, Ink]
  private hulls: (Sprite | undefined)[] = []
  private turrets: (Sprite | undefined)[] = []
  private bases: (Sprite | undefined)[] = []
  private tracks: (Sprite | undefined)[][] = [[], []]
  private gun?: Sprite
  private cloth: (Sprite | undefined)[] = []

  constructor(
    pal: Pal,
    light: string,
    shade: string,
    readonly k: number,
  ) {
    loop()
    const mk = (f: number): Ink => ({
      p: pal,
      light,
      shade,
      L: -f,
      ink: mix(pal.deep, '#0a0a12', 0.45),
      low: mix(pal.dark, shade, 0.35),
      k,
      rng: new Rng(1234),
    })
    this.I = [mk(1), mk(-1)]
  }
  private ink(f: number) {
    const I = this.I[f > 0 ? 0 : 1]
    I.rng = new Rng(1234)
    return I
  }
  hull(f: number) {
    return (this.hulls[f > 0 ? 0 : 1] ??= hull(this.ink(f), f))
  }
  turret(f: number) {
    return (this.turrets[f > 0 ? 0 : 1] ??= turret(this.ink(f), f))
  }
  barrel() {
    return (this.gun ??= barrel(this.ink(1)))
  }
  /** `force` is the wind strength, 0..1; `phase` counts ripple cycles. */
  flag(force: number, phase: number) {
    const lvl = Math.round(force * 3)
    const n = ((Math.floor(phase * FLAG_FRAMES) % FLAG_FRAMES) + FLAG_FRAMES) % FLAG_FRAMES
    return (this.cloth[lvl * FLAG_FRAMES + n] ??= flag(this.ink(1), n, lvl / 3))
  }
  track(f: number, roll: number) {
    const i = f > 0 ? 0 : 1
    const q = Math.floor((roll / TRACK_CYCLE) * TRACK_FRAMES)
    const n = ((q % TRACK_FRAMES) + TRACK_FRAMES) % TRACK_FRAMES
    const base = (this.bases[i] ??= trackBase(this.ink(f), f))
    return (this.tracks[i][n] ??= trackFrame(this.ink(f), f, base, n))
  }
  dispose() {
    for (const s of [...this.hulls, ...this.turrets, ...this.bases, ...this.tracks[0], ...this.tracks[1], ...this.cloth, this.gun]) release(s?.cv)
  }
}

const kits = new Map<string, TankKit>()
const STEPS = [2, 3, 4.5, 6.5, 10, 14]

/** The kit for a palette and scene light, baked near `px` device pixels per tank unit. */
export function tankKit(pal: Pal, light: string, shade: string, px: number): TankKit {
  let k = STEPS[STEPS.length - 1]
  for (const s of STEPS)
    if (s >= px * 0.95) {
      k = s
      break
    }
  const key = `${pal.base}${pal.trim}|${light}|${shade}|${k}`
  let kit = kits.get(key)
  if (kit) {
    kits.delete(key)
    kits.set(key, kit)
    return kit
  }
  kit = new TankKit(pal, light, shade, k)
  kits.set(key, kit)
  if (kits.size > 12) {
    const [old, o] = kits.entries().next().value!
    o.dispose()
    kits.delete(old)
  }
  return kit
}
