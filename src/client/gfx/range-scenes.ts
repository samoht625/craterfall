import { Rng } from '../../shared/math'
import { W } from '../../shared/terrain'
import { canvas, mix, rgba, type Biome, type RGB } from './biome'
import { release } from './cache'
import { across, down, poly, rect, type Ctx, type LandmarkPalette } from './range-landmarks'

const TAU = Math.PI * 2
const hexOf = (c: RGB) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')

/** Soft round puff, squashed vertically. */
function puff(c: Ctx, x: number, y: number, r: number, sy: number, col: string, a: number) {
  c.save()
  c.translate(x, y)
  c.scale(1, sy)
  const g = c.createRadialGradient(0, 0, 0, 0, 0, r)
  g.addColorStop(0, rgba(col, a))
  g.addColorStop(0.55, rgba(col, a * 0.55))
  g.addColorStop(1, rgba(col, 0))
  c.fillStyle = g
  c.fillRect(-r, -r, r * 2, r * 2)
  c.restore()
}

/** A bank of fog drifting along a waterline. */
function fogBank(c: Ctx, b: Biome, x0: number, x1: number, y: number, rise: number, rng: Rng, a: number) {
  const col = mix('#ffffff', b.haze, 0.45)
  const n = Math.ceil((x1 - x0) / 26)
  for (let k = 0; k < n; k++) {
    const t = (k + rng.next()) / n
    const edge = Math.sin(t * Math.PI)
    const r = rng.range(46, 92) * (0.55 + 0.45 * edge)
    puff(c, x0 + (x1 - x0) * t, y - rng.range(0, rise) * edge, r, rng.range(0.3, 0.46), col, a * (0.45 + 0.55 * edge))
  }
}

const TOWER = 106
const DECK = 27
const HALF = 132
const REACH = 262
/** How much larger than its drawing the bridge stands, so it clears tall ground. */
export const BRIDGE_SIZE = 1.35
/** Half the width of the strait the bridge needs. */
export const BRIDGE_STRAIT = 210 * BRIDGE_SIZE

const deckY = (dx: number) => -DECK - 3.2 * (1 - (dx / REACH) ** 2)
const cableY = (dx: number) => {
  const a = Math.abs(dx)
  if (a <= HALF) {
    const t = a / HALF
    return deckY(0) - 3 + (-TOWER + 3 - (deckY(0) - 3)) * t * t
  }
  const t = (a - HALF) / (REACH - HALF)
  return -TOWER + 3 + (deckY(REACH) - 1 - (-TOWER + 3)) * (1 - (1 - t) ** 1.7)
}

/**
 * The x near `pref` where a shape standing on `y` shows the most above the ground.
 * `outline` gives the shape's top and bottom at an offset from its centre, up from `y`, and how much that column matters.
 */
function seat(ground: (x: number) => number, y: number, pref: number, reach: number, outline: (dx: number) => [number, number, number]): number {
  let best = pref
  let bestScore = -Infinity
  for (let x = Math.min(W / 2, reach * 0.55); x <= Math.max(W / 2, W - reach * 0.55); x += 12) {
    let seen = 0
    let all = 0
    for (let dx = -reach; dx <= reach; dx += 10) {
      const [top, bottom, weight] = outline(dx)
      const gx = x + dx
      all += (bottom - top) * weight
      if (gx < 0 || gx >= W) continue
      seen += Math.max(0, Math.min(ground(gx), y + bottom) - (y + top)) * weight
    }
    const score = seen / all - Math.abs(x - pref) * 0.0001
    if (score > bestScore) {
      bestScore = score
      best = x
    }
  }
  return best
}

/** Where the bridge, standing on water at `y`, is hidden least by the ground. */
export function seatBridge(ground: (x: number) => number, y: number, pref: number): number {
  const S = BRIDGE_SIZE
  return seat(ground, y, pref, REACH * S, (dx) => {
    const u = dx / S
    // The towers carry the silhouette; the cables and deck fill it in.
    if (Math.abs(Math.abs(u) - HALF) < 6) return [-TOWER * S, 0, 8]
    return [cableY(u) * S, (deckY(u) + 5) * S, 1]
  })
}

/** Where the downtown skyline, standing on a shore at `y`, is hidden least by the ground. */
export function seatSkyline(ground: (x: number) => number, y: number, pref: number): number {
  return seat(ground, y, pref, 130, (dx) => [-20 - 50 * Math.exp(-((dx / 64) ** 2)), 0, 1])
}

/** A red suspension bridge across a strait, with fog rolling through it. `y` is the waterline. */
export function paintBridge(c: Ctx, b: Biome, pal: LandmarkPalette, x: number, y: number, L: number, px: number, seed: number) {
  const rng = new Rng((seed * 7919 + 4421) | 0)
  const S = BRIDGE_SIZE
  const hw = (REACH + 60) * S
  const up = (TOWER + 24) * S
  const dn = 40 * S
  const k = Math.min(3, 1 / px)
  const [cv, g] = canvas(Math.ceil(hw * 2 * k), Math.ceil((up + dn) * k))
  g.setTransform(k * S, 0, 0, k * S, hw * k, up * k)

  const paint = mix('#c8402c', b.haze, 0.16)
  const lit = mix(paint, b.glow, 0.42)
  const dark = mix(mix(paint, '#4a1c30', 0.5), pal.dark, 0.18)
  const pier = mix(mix('#a89c94', b.haze, 0.35), pal.dark, 0.1)

  // Reflections on the water.
  for (const s of [-1, 1]) rect(g, s * HALF - 9, 0, 18, 30, down(g, 0, 30, rgba(paint, 0.3), rgba(paint, 0)))
  rect(g, -REACH, 1, REACH * 2, 7, down(g, 1, 8, rgba(dark, 0.22), rgba(dark, 0)))

  // Far cable and hangers.
  g.strokeStyle = rgba(dark, 0.55)
  g.lineWidth = 1
  g.beginPath()
  for (let dx = -REACH; dx <= REACH; dx += 6) g.lineTo(dx + 2.5, cableY(dx) - 1.2)
  g.stroke()

  // Deck: a road over a stiffening truss.
  const step = 6
  g.beginPath()
  for (let dx = -REACH; dx <= REACH; dx += step) g.lineTo(dx, deckY(dx))
  for (let dx = REACH; dx >= -REACH; dx -= step) g.lineTo(dx, deckY(dx) + 4.6)
  g.closePath()
  g.fillStyle = dark
  g.fill()
  g.strokeStyle = rgba(lit, 0.5)
  g.lineWidth = 0.5
  g.beginPath()
  for (let dx = -REACH; dx < REACH; dx += 4.6) {
    g.moveTo(dx, deckY(dx) + 4.4)
    g.lineTo(dx + 2.3, deckY(dx + 2.3) + 1.4)
    g.lineTo(dx + 4.6, deckY(dx + 4.6) + 4.4)
  }
  g.stroke()
  g.strokeStyle = lit
  g.lineWidth = 1.3
  g.beginPath()
  for (let dx = -REACH; dx <= REACH; dx += step) g.lineTo(dx, deckY(dx) + 0.4)
  g.stroke()

  // Hangers.
  g.strokeStyle = rgba(paint, 0.8)
  g.lineWidth = 0.42
  g.beginPath()
  for (let dx = -REACH + 8; dx < REACH - 4; dx += 4.4) {
    if (Math.abs(Math.abs(dx) - HALF) < 5) continue
    g.moveTo(dx, cableY(dx))
    g.lineTo(dx, deckY(dx))
  }
  g.stroke()

  // Towers: two stepped legs tied by portal struts.
  for (const s of [-1, 1]) {
    const tx = s * HALF
    rect(g, tx - 12, -6, 24, 9, across(g, tx, 24, L, mix(pier, pal.dark, 0.45), mix(pier, b.glow, 0.3), pier))
    rect(g, tx - 12, -6, 24, 1.2, rgba(b.glow, 0.35))
    const tiers = [0, 0.3, 0.52, 0.72, 0.88, 1]
    for (const leg of [-1, 1]) {
      const lx = tx + leg * 6.4
      for (let q = 0; q < tiers.length - 1; q++) {
        const w = 5.4 - q * 0.62
        const y0 = -4 - (TOWER - 4) * tiers[q]
        const y1 = -4 - (TOWER - 4) * tiers[q + 1]
        rect(g, lx - w / 2, y1, w, y0 - y1, across(g, lx, w, L, dark, lit, paint))
        rect(g, lx - w / 2, y1, w, 0.7, rgba(lit, 0.7))
      }
    }
    for (const q of [0.3, 0.52, 0.72, 0.88]) {
      const sy = -4 - (TOWER - 4) * q
      const h = q > 0.5 ? 5.5 : 4
      rect(g, tx - 6.4, sy - h, 12.8, h, down(g, sy - h, sy, paint, dark))
      rect(g, tx - 6.4, sy - h, 12.8, 0.7, rgba(lit, 0.8))
    }
    rect(g, tx - 8.4, -TOWER - 1.5, 16.8, 2.4, lit)
    // Aircraft beacon.
    puff(g, tx, -TOWER - 3, 5, 1, '#ff6a4a', 0.8)
  }

  // Near cable.
  g.strokeStyle = paint
  g.lineWidth = 1.7
  g.lineJoin = 'round'
  g.beginPath()
  for (let dx = -REACH; dx <= REACH; dx += 5) g.lineTo(dx, cableY(dx))
  g.stroke()
  g.strokeStyle = rgba(lit, 0.8)
  g.lineWidth = 0.6
  g.beginPath()
  for (let dx = -REACH; dx <= REACH; dx += 5) g.lineTo(dx, cableY(dx) - 0.5)
  g.stroke()

  // The ends run into the headlands.
  g.globalCompositeOperation = 'destination-out'
  for (const s of [-1, 1]) {
    const e = g.createLinearGradient(s * (REACH - 46), 0, s * REACH, 0)
    e.addColorStop(0, 'rgba(0,0,0,0)')
    e.addColorStop(1, 'rgba(0,0,0,1)')
    g.fillStyle = e
    g.fillRect(s > 0 ? REACH - 46 : -REACH - 60, -TOWER - 24, 106, TOWER + 64)
  }
  g.globalCompositeOperation = 'source-over'

  // Fog pours in from the ocean side and pools under the deck.
  const side = rng.next() < 0.5 ? -1 : 1
  fogBank(g, b, side > 0 ? -40 : -REACH - 30, side > 0 ? REACH + 30 : 40, -DECK + 8, 34, rng, 0.5)
  fogBank(g, b, -REACH, REACH, -5, 10, rng, 0.34)

  c.drawImage(cv, x - hw, y - up, hw * 2, up + dn)
  release(cv)
}

/** A downtown skyline on the far shore, with a hilltop antenna tower. `y` is the shoreline. */
export function paintSkyline(c: Ctx, b: Biome, pal: LandmarkPalette, x: number, y: number, at: (x: number) => number, L: number, x0: number, x1: number, px: number, seed: number) {
  if (x + 420 < x0 || x - 420 > x1) return
  const rng = new Rng((seed * 104729 + 91) | 0)
  const hw = 230
  const up = 110
  const dn = 16
  const k = Math.min(3, 1 / px)
  const [cv, g] = canvas(Math.ceil(hw * 2 * k), Math.ceil((up + dn) * k))
  g.setTransform(k, 0, 0, k, hw * k, up * k)
  const body = mix(mix(pal.body, '#56608c', 0.5), b.haze, 0.18)
  const lit = mix(body, b.glow, 0.55)
  const dark = mix(body, pal.dark, 0.55)
  const glass = mix(b.sky[2], '#ffffff', 0.3)
  const block = (bx: number, w: number, h: number, tone: number) => {
    const base = mix(body, dark, tone)
    rect(g, bx - w / 2, -h, w, h + 4, across(g, bx, w, L, mix(base, dark, 0.4), mix(base, lit, 0.75), base))
    g.fillStyle = rgba(glass, 0.3)
    for (let wy = -h + 2; wy < -2; wy += 2.6) g.fillRect(bx - w / 2 + 0.8, wy, w - 1.6, 0.8)
    rect(g, L > 0 ? bx + w / 2 - 1.1 : bx - w / 2, -h, 1.1, h, rgba(b.glow, 0.45))
  }
  // Waterfront and rows of lower blocks.
  for (let pass = 0; pass < 2; pass++) {
    for (let bx = -hw + 20; bx < hw - 20; bx += rng.range(7, 13)) {
      const t = 1 - Math.abs(bx) / hw
      const core = Math.exp(-((bx / 64) ** 2))
      const h = (pass ? 6 : 10) + rng.range(2, 12) * t + core * rng.range(10, 30) * (pass ? 0.7 : 1)
      block(bx, rng.range(6, 11), h, pass ? 0.05 : 0.3)
    }
  }
  // Signature towers.
  const pyr = -34 + rng.range(-6, 6)
  poly(g, [pyr - 6.5, 2, pyr, -70, pyr + 6.5, 2], across(g, pyr, 13, L, dark, lit, body))
  poly(g, [pyr - 0.5, -70, pyr, -82, pyr + 0.5, -70], lit)
  for (const s of [-1, 1]) rect(g, pyr + s * 3.4 - 0.9, -42, 1.8, 20, rgba(dark, 0.6))
  const tall = 22 + rng.range(-6, 6)
  g.beginPath()
  g.moveTo(tall - 6, 2)
  g.lineTo(tall - 6, -66)
  g.quadraticCurveTo(tall - 5.5, -80, tall, -82)
  g.quadraticCurveTo(tall + 5.5, -80, tall + 6, -66)
  g.lineTo(tall + 6, 2)
  g.closePath()
  g.fillStyle = across(g, tall, 12, L, dark, lit, body)
  g.fill()
  g.fillStyle = rgba(glass, 0.35)
  for (let wy = -74; wy < -2; wy += 2.6) g.fillRect(tall - 5, wy, 10, 0.8)
  block(58, 11, 52, 0.1)
  block(-64, 10, 44, 0.15)
  block(4, 9, 58, 0.2)
  // Lit windows.
  for (let q = 0; q < 90; q++) {
    const wx = rng.range(-hw + 30, hw - 30)
    const wy = -rng.range(2, 8 + Math.exp(-((wx / 64) ** 2)) * 46)
    rect(g, wx, wy, 0.9, 0.9, rgba(b.glow, rng.range(0.35, 0.8)))
  }
  // Haze over the waterfront, and soft ends.
  g.globalCompositeOperation = 'source-atop'
  rect(g, -hw, -34, hw * 2, 40, down(g, -34, 4, rgba(pal.foot, 0), rgba(pal.foot, 0.7)))
  g.globalCompositeOperation = 'destination-out'
  for (const s of [-1, 1]) {
    const e = g.createLinearGradient(s * (hw - 70), 0, s * hw, 0)
    e.addColorStop(0, 'rgba(0,0,0,0)')
    e.addColorStop(1, 'rgba(0,0,0,1)')
    g.fillStyle = e
    g.fillRect(s > 0 ? hw - 70 : -hw, -up, 70, up + dn)
  }
  c.drawImage(cv, x - hw, y - up, hw * 2, up + dn)
  release(cv)

  // Antenna tower on the nearest summit to one side.
  let tx = x + (rng.next() < 0.5 ? -1 : 1) * rng.range(300, 380)
  for (let d = -80; d <= 80; d += 10) if (at(tx + d) < at(tx)) tx += d
  const ty = at(tx) + 3
  const steel = mix(mix('#c8504a', pal.body, 0.45), b.haze, 0.2)
  c.strokeStyle = steel
  c.lineCap = 'round'
  for (const s of [-1, 0, 1]) {
    c.lineWidth = 1.1
    c.beginPath()
    c.moveTo(tx + s * 7, ty)
    c.quadraticCurveTo(tx + s * 2.6, ty - 26, tx + s * 3.2, ty - 46)
    c.stroke()
  }
  c.lineWidth = 0.7
  for (const h of [12, 24, 34, 40]) {
    const w = 7 - h * 0.1
    c.beginPath()
    c.moveTo(tx - w, ty - h)
    c.lineTo(tx + w, ty - h)
    c.stroke()
  }
  puff(c, tx, ty - 47, 4, 1, '#ff6a4a', 0.7)
}

const GROVE_GAP = [0, 66, 112, 176]
const GROVE_W = [0, 7.5, 13, 23]
const GROVE_H = [0, 236, 340, 470]

/** Towering redwood trunks standing in front of a forested ridge, with light falling between them. */
export function paintGrove(c: Ctx, b: Biome, i: number, pal: LandmarkPalette, at: (x: number) => number, seed: number, L: number, x0: number, x1: number) {
  const gap = GROVE_GAP[i]
  const air = [0, 0.6, 0.38, 0.14][i]
  const bark = mix('#8e4a32', pal.body, air)
  const barkLit = mix(mix(bark, '#d88a5a', 0.45), b.glow, 0.3)
  const barkDark = mix(bark, pal.dark, 0.7)
  const leaf = mix(mix(hexOf(b.woods.color), '#1c4a30', 0.3), pal.body, air)
  const leafLit = mix(mix(leaf, '#86b060', 0.5), b.glow, 0.25)
  const leafDark = mix(leaf, pal.dark, 0.6)

  // Shafts of light slanting through the canopy.
  if (i === 2) {
    for (let n = Math.floor((x0 - 300) / 230); n * 230 < x1 + 300; n++) {
      const rng = new Rng((seed * 31 + n * 7919 + 5) | 0)
      if (rng.next() < 0.35) continue
      const sx = n * 230 + rng.range(0, 160)
      const w = rng.range(26, 60)
      const top = at(sx) - 330
      const bot = at(sx) + 30
      const lean = -L * (bot - top) * 0.34
      const g = c.createLinearGradient(0, top, 0, bot)
      g.addColorStop(0, rgba(b.glow, 0))
      g.addColorStop(0.25, rgba(b.glow, 0.16))
      g.addColorStop(1, rgba(b.glow, 0))
      poly(c, [sx, top, sx + w * 0.5, top, sx + lean + w * 1.5, bot, sx + lean - w * 0.4, bot], g)
    }
  }

  for (let n = Math.floor((x0 - 120) / gap); n * gap < x1 + 120; n++) {
    const rng = new Rng((seed * 131 + n * 104729 + i * 17) | 0)
    if (rng.next() < 0.22) continue
    const x = n * gap + rng.range(-0.36, 0.36) * gap
    const w = GROVE_W[i] * rng.range(0.7, 1.35)
    const h = GROVE_H[i] * rng.range(0.8, 1.15)
    const y0 = at(x) + [0, 9, 15, 26][i] * rng.range(0.7, 1.2)
    const lean = rng.range(-0.012, 0.012)
    const cx = (t: number) => x + lean * h * t
    const half = (t: number) => (w / 2) * (1 - 0.56 * t) + (w / 2) * 0.7 * Math.max(0, 1 - t / 0.07) ** 2
    const crown = rng.range(0.4, 0.5) + (i === 3 ? 0.1 : 0)

    // Short drooping boughs in tiers: lit along the top, dark underneath.
    const boughs = Math.round((h * (1 - crown)) / (3.4 + i * 1.5))
    const bough = (t: number, s: number, front: boolean) => {
      const by = y0 - h * t
      const len = (Math.pow(1 - t, 0.7) * h * 0.085 + w * 0.95) * rng.range(0.7, 1.2)
      const bx = cx(t) + (front ? -s * half(t) * 0.3 : 0)
      const droop = len * rng.range(0.4, 0.7)
      const thick = len * rng.range(0.34, 0.46)
      c.beginPath()
      c.moveTo(bx, by - thick * 0.35)
      c.quadraticCurveTo(bx + s * len * 0.55, by - thick * 0.55, bx + s * len, by + droop)
      for (let k = 2; k >= 0; k--) {
        const u = k / 3
        const ex = bx + s * len * u
        const ey = by + droop * u * u + thick * (0.45 + 0.55 * (1 - u))
        c.quadraticCurveTo(ex + s * len * 0.24, ey + thick * 0.55, ex, ey)
      }
      c.closePath()
      const sunny = s === L
      const top = front ? mix(leaf, leafLit, sunny ? 0.75 : 0.3) : mix(leafDark, leaf, sunny ? 0.7 : 0.35)
      const g = c.createLinearGradient(0, by - thick * 0.5, 0, by + droop + thick * 0.4)
      g.addColorStop(0, top)
      g.addColorStop(0.45, front ? mix(leafDark, leaf, sunny ? 0.8 : 0.5) : leafDark)
      g.addColorStop(1, mix(leafDark, pal.dark, 0.35))
      c.fillStyle = g
      c.fill()
      if (front && sunny) {
        c.strokeStyle = rgba(leafLit, 0.55)
        c.lineWidth = Math.max(0.5, len * 0.05)
        c.beginPath()
        c.moveTo(bx + s * len * 0.15, by - thick * 0.38)
        c.quadraticCurveTo(bx + s * len * 0.55, by - thick * 0.55, bx + s * len * 0.96, by + droop * 0.9)
        c.stroke()
      }
    }
    for (let q = 0; q < boughs; q++) bough(crown + (1 - crown) * (q / boughs), q % 2 ? 1 : -1, false)

    // Trunk.
    c.beginPath()
    const N = 14
    for (let q = 0; q <= N; q++) {
      const t = q / N
      c.lineTo(cx(t) - half(t), y0 - h * t)
    }
    for (let q = N; q >= 0; q--) {
      const t = q / N
      c.lineTo(cx(t) + half(t), y0 - h * t)
    }
    c.closePath()
    c.fillStyle = across(c, x, w * 1.1, L, barkDark, barkLit, bark)
    c.fill()
    // Deep furrows in the bark.
    c.lineWidth = Math.max(0.5, w * 0.05)
    const furrows = Math.max(2, Math.round(w / 2.4))
    for (let f = 0; f < furrows; f++) {
      const u = (f + rng.range(0.2, 0.8)) / furrows - 0.5
      c.strokeStyle = rgba(u * L > 0.1 ? barkLit : barkDark, u * L > 0.1 ? 0.35 : 0.5)
      c.beginPath()
      let t = rng.range(0, 0.1)
      c.moveTo(cx(t) + u * 2 * half(t) * 0.9, y0 - h * t)
      while (t < 0.98) {
        t += rng.range(0.04, 0.12)
        c.lineTo(cx(t) + (u + rng.range(-0.03, 0.03)) * 2 * half(t) * 0.9, y0 - h * Math.min(1, t))
      }
      c.stroke()
    }
    // Air between the viewer and the high trunk.
    c.fillStyle = down(c, y0 - h, y0 - h * 0.35, rgba(pal.body, 0.4 + air * 0.3), rgba(pal.body, 0))
    c.beginPath()
    for (let q = 5; q <= N; q++) c.lineTo(cx(q / N) - half(q / N), y0 - (h * q) / N)
    for (let q = N; q >= 5; q--) c.lineTo(cx(q / N) + half(q / N), y0 - (h * q) / N)
    c.closePath()
    c.fill()

    // Boughs in front, thinning toward the tip.
    for (let q = 0; q < boughs; q++) {
      const t = crown + 0.015 + (1 - crown - 0.015) * (q / boughs)
      bough(t, q % 2 ? -1 : 1, true)
      if (q % 3 === 1) bough(t + 0.008, q % 2 ? 1 : -1, true)
    }
    poly(c, [cx(1) - w * 0.45, y0 - h + w, cx(1), y0 - h - w * 1.6, cx(1) + w * 0.45, y0 - h + w], mix(leaf, leafLit, 0.3))

    // Ferns and brush at the foot.
    const fr = w * 1.5 + 5
    for (let q = 0; q < 7; q++) {
      const fx = x + rng.range(-1, 1) * fr
      const fy = y0 + rng.range(-1, 3)
      const r = rng.range(0.35, 0.6) * fr
      c.fillStyle = q % 3 ? mix(leafDark, leaf, 0.6) : mix(leaf, leafLit, 0.5)
      c.beginPath()
      c.ellipse(fx, fy, r, r * 0.55, 0, Math.PI, TAU)
      c.fill()
    }
  }
}
