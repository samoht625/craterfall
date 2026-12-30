import { Rng, clamp } from '../../shared/math'
import { W } from '../../shared/terrain'
import { fbm, hex, noise, rgb, type Biome, type RGB } from './biome'
import { LAGOON, paintLandmarks } from './landmarks'

/** A fill or stroke that belongs to one range, culled by its horizontal extent. */
interface Mark {
  x0: number
  x1: number
  path: Path2D
  style: string
  width: number
}

/** One parallax range of the skyline, kept as vector shapes so it stays crisp at any scale. */
export interface Ridge {
  x: number
  y: number
  w: number
  h: number
  depth: number
  color: string
  /** Highest and lowest points of the range profile between two x positions. */
  bounds: (x0: number, x1: number) => [number, number]
  draw: (c: CanvasRenderingContext2D, x0: number, x1: number, px: number) => void
  /** Whether the range continues past its span instead of repeating. */
  endless?: boolean
  dispose?: () => void
  /** Bakes ahead of time the stretch a travelling camera can reach. */
  warm?: (x0: number, x1: number, px: number) => void
}

export const SPAN = 3200
const H = 460
const STEP = 2
const N = SPAN / STEP + 1

const LANDMARK_RISE: Record<Biome['landmark'], number[]> = {
  none: [],
  volcano: [320],
  lagoon: [],
  pagoda: [0, 170, 170],
  ruins: [0, 110, 140, 170],
  spires: [220, 200, 180, 160],
  glacier: [0, 0, 100],
  butte: [0, 130, 130],
  windmill: [0, 0, 90],
  bridge: [110, 200],
  grove: [0, 260, 370, 500],
}

type Pt = [number, number]
const lerp3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const css = (c: RGB) => '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')

function poly(pts: Pt[], into = new Path2D()) {
  pts.forEach(([x, y], k) => (k ? into.lineTo(x, y) : into.moveTo(x, y)))
  into.closePath()
  return into
}

function line(pts: Pt[], into = new Path2D()) {
  pts.forEach(([x, y], k) => (k ? into.lineTo(x, y) : into.moveTo(x, y)))
  return into
}

export function buildRidge(b: Biome, i: number, rng: Rng, seed: number, L: number, skyline: number): Ridge {
  const color = b.ridges[i]
  const base = [300, 330, 360, 395][i]
  const style = b.ridgeStyle
  const hills = style === 'hills'
  const mesa = style === 'mesa'
  const far = i < 2
  const shape = hills ? 0.62 : style === 'terraces' ? 0.75 : style === 'spires' ? 1.1 : 1.05
  let amp = Math.min(270, [215, 155, 104, 66][i] * shape * skyline)
  if (b.landmark === 'lagoon') amp *= i === 0 ? 1.1 : 0.8
  const off = rng.range(0, 100)
  const peaks: { x: number; h: number; w: number; flat: number }[] = []
  for (let x = -200; x < SPAN + 200; x += rng.range(150, 300) * (1 - i * 0.12)) {
    peaks.push({ x, h: rng.range(0.45, 1) * amp, w: rng.range(220, 380) * (1 - i * 0.12), flat: rng.range(0.35, 0.6) })
  }
  const islands = b.landmark === 'lagoon' && i > 0
  const angular = !mesa && !hills && style !== 'terraces' && (far || style === 'spires')
  const height = (x: number) => {
    let m = 0
    for (const p of peaks) {
      const d = Math.abs(x - p.x) / p.w
      if (d >= 1) continue
      let v: number
      if (mesa) {
        // Stepped buttes: a cliff band above a talus skirt.
        const e = (d - p.flat) / (1 - p.flat)
        v = e <= 0 ? 1 : e < 0.06 ? 1 - (e / 0.06) * 0.42 : Math.max(0, 0.58 * (1 - (e - 0.06) / 0.94) ** 1.6)
      } else if (style === 'spires') {
        const q = 1 - d
        v = Math.pow(q, 2.6) + 0.25 * q
      } else if (angular) v = Math.pow(1 - d, 1.5)
      else v = Math.cos(d * Math.PI) * 0.5 + 0.5
      m = Math.max(m, v * p.h)
    }
    const rolling = mesa || islands ? 0 : (fbm(x * 0.004 + off, i * 1.7, seed & 255, 3) - 0.3) * amp * 0.7
    // Angular crags on peaks, gentle undulation on hills.
    const crag = angular ? (fbm(x * 0.02 + off, i * 3.1, seed & 255, 3) - 0.5) * (far ? 30 : 14) : (fbm(x * 0.012 + off, i * 3.1, seed & 255, 2) - 0.5) * (mesa ? 3 : 12)
    let up = Math.max(m, rolling) + crag * (angular ? Math.min(1, 0.3 + m / (amp * 0.4)) : 1) + 20
    if (islands) up = Math.max(0, (noise(x * 0.004 + off, i * 7, seed & 255) - 0.52) * 5 * amp) + crag * 0.3 + 10
    if (style === 'terraces' && i > 0) {
      const st = 9 + i * 3
      const q = up / st
      const fl = q - Math.floor(q)
      up = (Math.floor(q) + fl ** 4) * st
    }
    return base - up
  }

  const prof = new Float32Array(N)
  let minY = H
  for (let k = 0; k < N; k++) {
    // Soften the cut at tile seams so repeating tiles meet.
    const x = k * STEP
    prof[k] = height(x)
    minY = Math.min(minY, prof[k])
  }
  const seam = 120
  const avg = (prof[0] + prof[N - 1]) / 2
  for (let k = 0; k * STEP < seam; k++) {
    const t = 1 - (k * STEP) / seam
    const a = prof[k]
    const z = prof[N - 1 - k]
    prof[k] = a + (avg - a) * t * t
    prof[N - 1 - k] = z + (avg - z) * t * t
  }
  const at = (x: number) => {
    const f = clamp(x / STEP, 0, N - 1.001)
    const k = f | 0
    return prof[k] + (prof[k + 1] - prof[k]) * (f - k)
  }
  const edge = (x0: number, x1: number): Pt[] => {
    const pts: Pt[] = [[x0, at(x0)]]
    const dir = x1 >= x0 ? 1 : -1
    const a = dir > 0 ? Math.floor(x0 / STEP) + 1 : Math.ceil(x0 / STEP) - 1
    for (let k = clamp(a, 0, N - 1); dir > 0 ? k * STEP < x1 : k * STEP > x1; k += dir) {
      if (k < 0 || k >= N) break
      pts.push([k * STEP, prof[k]])
    }
    pts.push([x1, at(x1)])
    return pts
  }

  // Atmospheric depth comes from mixing each range's palette toward the haze.
  const raw = hex(color)
  const glow = hex(b.glow)
  const haze = hex(b.haze)
  const atmos = Math.min(0.6, [0.3, 0.18, 0.07, 0][i] * b.hazeAmt)
  const contrast = [0.78, 0.95, 1, 0.95][i]
  const air = (c: RGB) => lerp3(c, haze, atmos)
  const shadeC = lerp3(lerp3(raw, hex(b.sky[0]), 0.35).map((v) => v * 0.7) as RGB, [10, 14, 30], 0.08)
  const litC = lerp3(raw, glow, b.moon ? 0.28 : 0.42)
  const body = air(raw)
  const dark = air(lerp3(raw, shadeC, contrast))
  const lit = air(lerp3(raw, litC, contrast))
  const deep = air(lerp3(raw, shadeC.map((v) => v * 0.85) as RGB, contrast))
  const mid = lerp3(body, dark, 0.55)
  const soft = lerp3(body, lit, 0.5)
  const foot = islands ? hex('#6ae8e0') : lerp3(raw, haze, Math.min(1, atmos + 0.68 - i * 0.1))

  const inner: Mark[] = []
  const outer: Mark[] = []
  const mark = (list: Mark[], pts: Pt[], col: RGB | string, a = 1, width = 0) => {
    let x0 = Infinity
    let x1 = -Infinity
    for (const [x] of pts) {
      if (x < x0) x0 = x
      if (x > x1) x1 = x
    }
    const st = typeof col === 'string' ? rgb(hex(col), a) : rgb(col, a)
    list.push({ x0: x0 - width, x1: x1 + width, path: width ? line(pts) : poly(pts), style: st, width })
  }
  const r = new Rng(seed * 7 + i * 977 + 3)
  const floorY = H + 10

  // Crests are the local summits that actually show along the profile.
  const crests: { x: number; l: number; rr: number }[] = []
  for (const p of peaks) {
    if (p.x < -40 || p.x > SPAN + 40) continue
    let cx = clamp(p.x, 0, SPAN)
    for (let x = clamp(p.x - 40, 0, SPAN); x <= clamp(p.x + 40, 0, SPAN); x += STEP) if (at(x) < at(cx)) cx = x
    if (crests.some((q) => Math.abs(q.x - cx) < 60)) continue
    crests.push({ x: cx, l: 0, rr: 0 })
  }
  crests.sort((p, q) => p.x - q.x)
  crests.forEach((cr, k) => {
    const prev = crests[k - 1]
    const next = crests[k + 1]
    cr.l = prev ? prev.rr : -20
    let vx = SPAN + 20
    if (next) {
      vx = cr.x
      for (let x = cr.x; x <= next.x; x += STEP) if (at(x) > at(vx)) vx = x
    }
    cr.rr = vx
  })

  const snow = b.snow && (far || b.id === 'arctic') ? hex(b.snow) : null
  const vein = b.geology === 'basalt' ? '#ff7a2a' : b.geology === 'alien' ? '#46ffdc' : b.geology === 'slate' ? '#9ab8ff' : null
  const leaf = air(b.woods.color)
  const kind = b.woods.kind
  const leafy = kind === 'pine' || kind === 'round' || kind === 'palm'

  if (!angular && !mesa) {
    // A shaded band under each rolling crest gives the hills volume.
    for (let x0 = 0; x0 < SPAN; x0 += 200) {
      const lower: Pt[] = []
      for (let x = x0 + 208; x >= x0; x -= 8) lower.push([x, at(x) + 26 + noise(x * 0.01, i, seed & 255) * 30])
      mark(inner, [...edge(x0, x0 + 208), ...lower], lerp3(body, soft, 0.45))
    }
  }
  // Lower crests sit behind taller ones.
  const order = crests.slice().sort((p, q) => at(q.x) - at(p.x))
  for (const cr of order) {
    const cx = cr.x
    const cy = at(cx)
    const rise = clamp(base - cy, 30, 400)
    const down = Math.min(floorY, cy + rise * 1.6 + 60)
    const litSide = L > 0 ? cr.rr : cr.l
    const darkSide = L > 0 ? cr.l : cr.rr
    if (mesa) {
      // Vertical cliff pillars with hard-edged strata laid over them later.
      const w0 = cr.l
      const w1 = cr.rr
      mark(inner, [...edge(w0, w1), [w1, floorY], [w0, floorY]], r.next() < 0.5 ? lerp3(body, soft, 0.3) : body)
      for (let x = w0; x < w1; x += r.range(14, 34)) {
        const pw = r.range(6, 16)
        const y = at(x)
        const sl = at(x + 6) - at(x - 6)
        const facing = clamp(sl * L * 0.15, -1, 1)
        const cliff = Math.abs(facing) > 0.25
        if (!cliff && r.next() < 0.55) continue
        const col = cliff ? (facing > 0 ? lit : deep) : r.next() < 0.5 ? mid : soft
        const len = (cliff ? r.range(60, 130) : r.range(20, 70)) * (1 - i * 0.12)
        mark(inner, [...edge(x, x + pw), [x + pw, y + len * 0.7], [x + pw * 0.6, y + len], [x + pw * 0.2, y + len * 0.85], [x, y + len * 0.6]], col, cliff ? 0.8 : 0.3)
      }
      continue
    }
    if (angular) {
      // A ridgeline falls from the summit, splitting lit and shadowed faces.
      const lean = -L * r.range(0.15, 0.35)
      const spine: Pt[] = [[cx, cy]]
      const steps = 9
      let wob = 0
      for (let k = 1; k <= steps; k++) {
        const dy = (down - cy) * (k / steps)
        wob = wob * 0.6 + r.range(-1, 1) * rise * 0.04
        spine.push([cx + lean * dy + wob, cy + dy])
      }
      const tailX = spine[steps][0] + lean * (floorY - down)
      const back = [[tailX, floorY] as Pt, ...spine.slice().reverse()]
      // Each face keeps falling outward past the valley at the mountain's own pitch.
      const face = (side: number, dir: number): Pt[] => {
        const vy = at(side)
        const pitch = clamp(Math.abs(side - cx) / Math.max(20, vy - cy), 0.6, 1.6)
        return [...edge(cx, side), [side + dir * (floorY - vy) * pitch, floorY], ...back]
      }
      mark(inner, face(darkSide, -L), lerp3(dark, body, 0.15))
      mark(inner, face(litSide, L), lerp3(body, lit, 0.6))
      // Spurs branch off the spine toward both valleys.
      for (let k = 1; k < 5; k++) {
        for (const s of [-1, 1]) {
          const [sx, sy] = spine[k]
          const toSun = s === L
          const reach = rise * r.range(0.18, 0.42)
          const ex = sx + s * reach
          const ey = Math.max(sy + reach * r.range(0.6, 1.1), at(ex) + 10)
          const mx = (sx + ex) / 2 + s * r.range(-4, 4)
          const wid = reach * r.range(0.1, 0.22)
          mark(inner, [[sx, sy], [mx, (sy + ey) / 2], [ex, ey], [mx - s * wid * 0.6, (sy + ey) / 2 + wid], [sx + s * wid * 0.2, sy + wid * 2]], toSun ? mid : deep, toSun ? 0.35 : 0.45)
          mark(inner, [[sx, sy], [mx + s * wid * 0.5, (sy + ey) / 2 - wid * 0.3], [ex, ey], [mx, (sy + ey) / 2]], toSun ? lit : body, toSun ? 0.7 : 0.4)
        }
      }
      // Secondary buttresses hanging from the outer slopes.
      for (const s of [-1, 1]) {
        const limit = Math.abs((s === L ? litSide : darkSide) - cx)
        for (let d = r.range(30, 60); d < limit - 20; d += r.range(34, 70)) {
          const bx = cx + s * d
          const by = at(bx)
          const len = rise * r.range(0.25, 0.6)
          const tip: Pt = [bx - L * len * 0.15 + s * len * 0.3, by + len]
          const w = len * r.range(0.1, 0.2)
          mark(inner, [...edge(bx, bx - L * w), tip], s === L ? lerp3(body, dark, 0.5) : deep, 0.4)
          mark(inner, [[bx, by], [bx + L * w * 0.6, at(bx + L * w * 0.6) + 2], tip], s === L ? lit : lerp3(body, dark, 0.3), 0.5)
        }
      }
      if (snow) {
        const sn = air(snow)
        const sd = air(lerp3(snow, lerp3(shadeC, hex(b.sky[1]), 0.4), 0.5))
        const sc = i < 2 || b.id !== 'arctic' ? 1 : 0.7
        const depthS = rise * (b.id === 'arctic' ? 0.7 : 0.36) * sc * (i === 0 || b.id === 'arctic' ? 1 : 0.8)
        const cap = (side: number, col: RGB, shade: RGB) => {
          const s = Math.sign(side - cx) || 1
          const span = Math.min(Math.abs(side - cx), depthS * 1.8 + 20)
          const rim: Pt[] = []
          const lower: Pt[] = []
          let d = 0
          let jag = 0
          while (d < span) {
            const x = cx + s * d
            const y = at(x)
            const t = d / span
            const len = depthS * (1 - t) ** 0.8 * (0.45 + noise(x * 0.04, i + 9, seed & 255) * 1.1) * (jag++ % 2 ? r.range(0.55, 0.85) : r.range(0.9, 1.2))
            lower.push([x + s * len * 0.12, y + Math.max(3, len)])
            d += r.range(5, 16)
          }
          const x2 = cx + s * span
          rim.push(...edge(cx, x2))
          mark(inner, [...rim, ...lower.reverse()], col)
          // Couloirs cutting through the snow.
          for (let n = 0; n < 3; n++) {
            const x = cx + s * r.range(14, span * 0.6)
            const y = at(x) + r.range(depthS * 0.1, depthS * 0.3)
            const len = depthS * r.range(0.25, 0.5)
            const w = r.range(2, 5)
            mark(inner, [[x, y], [x + s * len * 0.2, y + len * 0.5], [x + s * len * 0.3, y + len], [x + s * len * 0.2 - s * w, y + len * 0.55]], shade, 0.6)
          }
        }
        cap(litSide, sn, lerp3(sn, sd, 0.55))
        cap(darkSide, sd, lerp3(sd, dark, 0.45))
      }
    } else {
      // Rolling hills: light along each crest and a gentle shadowed flank away from the sun.
      const flank = (side: number, depthC: number): Pt[] => {
        const pts: Pt[] = [[cx, cy]]
        for (let k = 1; k <= 12; k++) pts.push([cx + (side - cx) * (k / 12), at(cx + (side - cx) * (k / 12))])
        for (let k = 12; k >= 1; k--) {
          const t = k / 12
          const x = cx + (side - cx) * t
          pts.push([x, at(x) + depthC * Math.sin(Math.PI * t) ** 0.8])
        }
        return pts
      }
      mark(inner, flank(darkSide, rise * 0.7 + 24), mid, 0.35)
      mark(inner, flank(litSide, rise * 0.5 + 14), lit, 0.35)
      if (snow) {
        const sn = air(snow)
        const sd = air(lerp3(snow, shadeC, 0.4))
        const band = (from: number, to: number, col: RGB) => {
          const lower: Pt[] = []
          for (let x = from; x <= to; x += 10) lower.push([x, at(x) + 10 + noise(x * 0.05, i, seed & 255) * rise * 0.5])
          mark(inner, [...edge(from, to), [to, at(to) + 12], ...lower.reverse()], col, 0.95)
        }
        band(Math.min(cx, litSide), Math.max(cx, litSide), sn)
        band(Math.min(cx, darkSide), Math.max(cx, darkSide), sd)
      }
      if (style === 'terraces' && i > 0) {
        // Field terraces follow the contour of the hillside.
        const st = 9 + i * 3
        for (let y = Math.ceil(cy / st) * st; y < down; y += st) {
          let x0 = cx
          let x1 = cx
          while (x0 > cr.l && at(x0) < y) x0 -= 4
          while (x1 < cr.rr && at(x1) < y) x1 += 4
          if (x1 - x0 < 10) continue
          const row: Pt[] = []
          for (let x = x0; x < x1; x += 16) row.push([x, y + Math.sin(x * 0.01 + i) * 1.2])
          row.push([x1, y])
          mark(inner, row, lit, 0.45, 1)
          mark(inner, row.map(([x, yy]) => [x, yy + 1.4] as Pt), deep, 0.25, 1.2)
        }
      }
      // Hill creases.
      for (let n = 0; n < 3; n++) {
        const x = r.range(cr.l + 20, cr.rr - 20)
        const y = at(x) + r.range(8, 30)
        const w = r.range(20, 50)
        mark(inner, [[x - w, y + 8], [x, y], [x + w, y + 6], [x, y + 3]], L > 0 === x > cx ? lit : deep, 0.15)
      }
    }
    if (vein && i > 0 && r.next() < 0.8) {
      const vx = cx + r.range(-30, 30)
      let x = vx
      let y = at(vx) + 4
      const pts: Pt[] = [[x, y]]
      for (let k = 0; k < 8; k++) {
        x += r.range(-8, 8)
        y += r.range(6, 14)
        pts.push([x, y])
      }
      mark(inner, pts, vein, 0.12, 2.4)
      mark(inner, pts, vein, 0.35 + i * 0.08, 0.8)
      if (b.geology === 'alien') mark(inner, edge(cr.l, cr.rr), r.next() < 0.5 ? '#46ffdc' : '#b070ff', 0.25 + i * 0.08, 1.1)
    }
  }

  if (mesa) {
    // Crisp sandstone strata across the whole range.
    for (let y = minY; y < H; y += r.range(7, 16)) {
      const th = r.range(1.5, 5)
      const tone = r.next()
      mark(inner, [[0, y], [SPAN, y], [SPAN, y + th], [0, y + th]], tone < 0.5 ? deep : lit, tone < 0.5 ? 0.22 : 0.18)
      mark(inner, [[0, y], [SPAN, y]], lit, 0.25, 0.6)
    }
  }
  // A hairline of light along each crest keeps the silhouette readable.
  const rimStyle = rgb(lerp3(lit, glow, 0.4), far ? 0.55 : 0.45)
  const rimCol = b.snow && far ? rgb(air(hex(b.snow)), 0.8) : rimStyle

  // Trees along the nearer ranges.
  if (i >= 2 && leafy) {
    const tr = new Rng(seed + i)
    const count = i === 3 ? 1400 : 700
    const trees: { x: number; y: number }[] = []
    for (let k = 0; k < count; k++) {
      const x = tr.range(0, SPAN)
      if (!islands && noise(x * 0.012, i * 5) < 0.47) continue
      const y = at(x) + tr.range(2, i === 3 ? 40 : 22)
      if (islands && (y > LAGOON[i] - 2 || tr.next() < 0.3)) continue
      trees.push({ x, y })
    }
    trees.sort((p, q) => p.y - q.y)
    // Trees are grouped in horizontal strips so depth order holds and strips can be culled.
    type Group = Map<string, Path2D>
    const groups = new Map<number, Group>()
    const g = (x: number, y: number, col: string) => {
      const key = Math.floor(x / 200) * 1000 + Math.floor(y / 10)
      let gr = groups.get(key)
      if (!gr) groups.set(key, (gr = new Map()))
      let pth = gr.get(col)
      if (!pth) gr.set(col, (pth = new Path2D()))
      return pth
    }
    const pal = (c: RGB) => {
      const sh = lerp3(lerp3(c, dark, 0.4), body, 0.15)
      const li = lerp3(lerp3(c, body, 0.25), lit, 0.5)
      return [css(sh), css(lerp3(sh, body, 0.3)), css(li)]
    }
    const main = pal(kind === 'round' || islands ? leaf : lerp3(leaf, dark, 0.6))
    const acc = b.woods.accent ? pal(air(b.woods.accent)) : main
    const round = pal(leaf)
    for (const { x, y } of trees) {
      const th = tr.range(6, 13) * (i === 3 ? 1.15 : 0.75)
      const pc = tr.next() < 0.45 ? acc : main
      const sh = tr.next() < 0.5 ? pc[0] : pc[1]
      if (kind === 'palm') {
        const hg = th * 1.5
        const tx = x + hg * 0.15
        const ty = y - hg
        const st = g(x, y, `s${sh}`)
        st.moveTo(x, y)
        st.quadraticCurveTo(x + 1, y - hg * 0.6, tx, ty)
        const fr = g(x, y, main[2])
        for (let f = 0; f < 5; f++) {
          const a = Math.PI + 0.2 + f * 0.68
          const ex = tx + Math.cos(a) * hg * 0.5
          const ey = ty + Math.sin(a) * hg * 0.2 + hg * 0.25
          fr.moveTo(tx, ty)
          fr.quadraticCurveTo((tx + ex) / 2, ty - hg * 0.25, ex, ey)
          fr.quadraticCurveTo((tx + ex) / 2, ty - hg * 0.05, tx, ty + 0.6)
          fr.closePath()
        }
      } else if (kind === 'round' || (b.id === 'highland' && tr.next() < 0.35)) {
        const cc = kind === 'round' ? pc : round
        const s2 = g(x, y, cc[tr.next() < 0.5 ? 0 : 1])
        for (const [ox, oy, rr] of [[0, -0.45, 0.38], [0.25, -0.3, 0.28], [-0.22, -0.28, 0.28]]) {
          s2.moveTo(x + ox * th + rr * th, y + oy * th)
          s2.arc(x + ox * th, y + oy * th, rr * th, 0, Math.PI * 2)
        }
        const l2 = g(x, y, cc[2])
        l2.moveTo(x + L * th * 0.12 + th * 0.2, y - th * 0.58)
        l2.arc(x + L * th * 0.12, y - th * 0.58, th * 0.2, 0, Math.PI * 2)
      } else {
        const s2 = g(x, y, sh)
        for (let tier = 0; tier < 3; tier++) {
          const ty = y - th + tier * th * 0.25
          const tw = th * (0.18 + tier * 0.08)
          s2.moveTo(x, ty)
          s2.lineTo(x + tw, ty + th * 0.45)
          s2.lineTo(x - tw, ty + th * 0.45)
          s2.closePath()
        }
        poly([[x, y - th], [x + L * th * 0.22, y - th * 0.4], [x, y - th * 0.4]], g(x, y, b.id === 'arctic' ? css(air(hex('#f0f6fa'))) : pc[2]))
      }
    }
    const keys = [...groups.keys()].sort((p, q) => (p % 1000) - (q % 1000))
    for (const key of keys) {
      const gx = Math.floor(key / 1000) * 200
      for (const [col, pth] of groups.get(key)!) {
        if (col[0] === 's') outer.push({ x0: gx - 20, x1: gx + 220, path: pth, style: col.slice(1), width: 1 })
        else outer.push({ x0: gx - 20, x1: gx + 220, path: pth, style: col, width: 0 })
      }
    }
  }
  if (i === 3 && mesa) {
    const cactus = new Path2D()
    for (let x = 0; x < SPAN; x += rng.range(30, 120)) {
      const y = at(x) + 3
      const hh = rng.range(6, 12)
      cactus.rect(x, y - hh, 2, hh)
      cactus.rect(x - 2.5, y - hh * 0.6, 7, 1.6)
    }
    outer.push({ x0: 0, x1: SPAN, path: cactus, style: css(lerp3(dark, body, 0.2)), width: 0 })
  }

  const lmColor = css(body)
  const paint = (c: CanvasRenderingContext2D, list: Mark[], x0: number, x1: number) => {
    for (const m of list) {
      if (m.x1 < x0 || m.x0 > x1) continue
      if (m.width) {
        c.strokeStyle = m.style
        c.lineWidth = m.width
        c.stroke(m.path)
      } else {
        c.fillStyle = m.style
        c.fill(m.path)
      }
    }
  }
  const lmSeed = seed + i * 131
  const footStr = css(foot)

  const draw = (c: CanvasRenderingContext2D, vx0: number, vx1: number, px: number) => {
    const x0 = clamp(Math.floor(vx0 / STEP) * STEP - STEP, 0, SPAN)
    const x1 = clamp(Math.ceil(vx1 / STEP) * STEP + STEP, 0, SPAN)
    if (x1 <= x0) return
    const crest = new Path2D()
    for (let k = x0 / STEP; k <= x1 / STEP; k++) {
      if (k === x0 / STEP) crest.moveTo(k * STEP, prof[k])
      else crest.lineTo(k * STEP, prof[k])
    }
    const shapePath = new Path2D(crest)
    shapePath.lineTo(x1, floorY)
    shapePath.lineTo(x0, floorY)
    shapePath.closePath()
    c.save()
    c.lineJoin = 'round'
    c.fillStyle = css(body)
    c.fill(shapePath)
    c.clip(shapePath)
    paint(c, inner, x0, x1)
    // Haze pools at the foot of each range; the outline itself stays hard.
    const hz0 = Math.max(minY + 20, base - 130)
    const gr = c.createLinearGradient(0, hz0, 0, H)
    gr.addColorStop(0, rgb(foot, 0))
    gr.addColorStop(0.45, rgb(foot, 0.45))
    gr.addColorStop(0.85, rgb(foot, 0.92))
    gr.addColorStop(1, rgb(foot, 1))
    c.fillStyle = gr
    c.fillRect(x0, hz0, x1 - x0, floorY - hz0)
    c.strokeStyle = rimCol
    c.lineWidth = Math.max(1.8, px * 2.5)
    c.stroke(crest)
    c.restore()
    c.save()
    paintLandmarks(c, b, i, lmColor, SPAN, at, lmSeed, L, x0, x1)
    paint(c, outer, x0, x1)
    const fg = c.createLinearGradient(0, H - 60, 0, H)
    fg.addColorStop(0, rgb(foot, 0))
    fg.addColorStop(1, rgb(foot, 1))
    c.fillStyle = fg
    // Only cover ground that the range itself occupies.
    let low = minY
    for (let k = x0 / STEP; k <= x1 / STEP; k++) low = Math.max(low, prof[k])
    if (low < H - 60) c.fillRect(x0, H - 60, x1 - x0, 61)
    else {
      c.clip(shapePath)
      c.fillRect(x0, H - 60, x1 - x0, 61)
    }
    c.restore()
  }

  const reachUp = LANDMARK_RISE[b.landmark][i] ?? 0
  const bounds = (vx0: number, vx1: number): [number, number] => {
    let hi = H
    let lo = -Infinity
    for (let x = vx0; x <= vx1 + 16; x += 16) {
      const y = at(((x % SPAN) + SPAN) % SPAN)
      if (y < hi) hi = y
      if (y > lo) lo = y
    }
    return [hi - Math.max(30, reachUp), lo + 20]
  }
  return { x: W / 2 - SPAN / 2, y: [20, 40, 60, 80][i], w: SPAN, h: H, depth: [0.08, 0.24, 0.46, 0.74][i], color: footStr, bounds, draw }
}
