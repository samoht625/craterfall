import { Rng } from '../../shared/math'
import { canvas, mix, rgba, type Biome } from './biome'
import { release } from './cache'

export interface LandmarkPalette {
  dark: string
  body: string
  lit: string
  foot: string
}

export type Ctx = CanvasRenderingContext2D

/** Shaded buildings that stand behind the crest of a sculpted range. */
export function paintBuilt(c: Ctx, b: Biome, i: number, pal: LandmarkPalette, mid: number, at: (x: number) => number, seed: number, L: number, x0: number, x1: number, px: number) {
  const gap = b.landmark === 'pagoda' ? (i === 1 ? 700 : i === 2 ? 1100 : 0) : b.landmark === 'ruins' ? (i === 0 ? 0 : 720) : b.landmark === 'windmill' && i === 2 ? 900 : 0
  if (!gap) return
  const off = b.landmark === 'ruins' ? new Rng(seed - i * 131).range(0, gap) + i * 240 : new Rng(seed).range(-0.3, 0.3) * gap + (i === 2 && b.landmark === 'pagoda' ? 260 : 0)
  const s = b.landmark === 'pagoda' ? (i === 1 ? 0.8 : 1) : b.landmark === 'ruins' ? 0.6 + i * 0.2 : 1.25
  for (let n = Math.floor((x0 - 200 - mid - off) / gap); mid + off + n * gap < x1 + 200; n++) {
    const rng = new Rng((seed * 7919 + n * 104729 + 17) | 0)
    let x = mid + off + n * gap + rng.range(-0.08, 0.08) * gap
    if (x < x0 - 200 || x > x1 + 200) continue
    // Settle on the nearest summit.
    let best = x
    for (let d = -60; d <= 60; d += 10) if (at(x + d) < at(best)) best = x + d
    x = best
    const reach = (b.landmark === 'ruins' ? 50 : 14) * s
    const y = (at(x) + Math.max(at(x - reach), at(x + reach))) / 2 + 8 * s
    // Painted apart so its foot can dissolve into the hillside.
    const hw = 130
    const up = 180
    const dn = 50
    const k = Math.min(3, s / px)
    const [cv, g] = canvas(Math.ceil(hw * 2 * k), Math.ceil((up + dn) * k))
    g.setTransform(k, 0, 0, k, hw * k, up * k)
    if (b.landmark === 'pagoda') pagoda(g, b, pal, L, rng)
    else if (b.landmark === 'ruins') temple(g, b, pal, L, rng)
    else windmill(g, b, pal, L, rng)
    g.globalCompositeOperation = 'destination-out'
    rect(g, -hw, 4, hw * 2, dn, down(g, 4, dn - 14, 'rgba(0,0,0,0)', 'rgba(0,0,0,1)'))
    c.drawImage(cv, x - hw * s, y - up * s, hw * 2 * s, (up + dn) * s)
    release(cv)
  }
}

export function rect(c: Ctx, x: number, y: number, w: number, h: number, fill: string | CanvasGradient) {
  c.fillStyle = fill
  c.fillRect(x, y, w, h)
}

export function poly(c: Ctx, pts: number[], fill: string | CanvasGradient) {
  c.beginPath()
  for (let k = 0; k < pts.length; k += 2) c.lineTo(pts[k], pts[k + 1])
  c.closePath()
  c.fillStyle = fill
  c.fill()
}

/** A horizontal ramp from the shaded side to the lit side. */
export function across(c: Ctx, x: number, w: number, L: number, dark: string, lit: string, mid?: string) {
  const g = c.createLinearGradient(x - (L * w) / 2, 0, x + (L * w) / 2, 0)
  g.addColorStop(0, dark)
  if (mid) g.addColorStop(0.5, mid)
  g.addColorStop(1, lit)
  return g
}

export function down(c: Ctx, y0: number, y1: number, a: string, z: string) {
  const g = c.createLinearGradient(0, y0, 0, y1)
  g.addColorStop(0, a)
  g.addColorStop(1, z)
  return g
}

/** A mound of ground that carries a building down into the slope. */
function footing(c: Ctx, w: number, y: number, pal: LandmarkPalette, L: number) {
  c.beginPath()
  c.moveTo(-w - 40, 90)
  c.quadraticCurveTo(-w - 8, y + 10, -w, y)
  c.lineTo(w, y)
  c.quadraticCurveTo(w + 8, y + 10, w + 40, 90)
  c.closePath()
  c.fillStyle = across(c, 0, w * 2 + 40, L, pal.dark, pal.lit, pal.body)
  c.fill()
}

/** Fades the foot of a building into the air. */
function mist(c: Ctx, w: number, h: number, col: string) {
  c.save()
  c.globalCompositeOperation = 'source-atop'
  rect(c, -w - 50, -h, w * 2 + 100, h + 120, down(c, -h, 30, rgba(col, 0), rgba(col, 0.5)))
  c.restore()
}

function pagoda(c: Ctx, b: Biome, pal: LandmarkPalette, L: number, rng: Rng) {
  const wall = mix(pal.body, '#8a4a50', 0.45)
  const wallLit = mix(wall, b.glow, 0.45)
  const wallDark = mix(wall, pal.dark, 0.7)
  const roof = mix(pal.dark, '#3a3048', 0.45)
  const roofLit = mix(roof, b.glow, 0.4)
  footing(c, 22, -8, pal, L)
  let y = -8
  let w = 26
  const tiers = 4 + rng.int(2)
  c.scale(tiers > 4 ? 0.9 : 1, tiers > 4 ? 0.9 : 1)
  for (let k = 0; k < tiers; k++) {
    const bw = w * 1.15
    const h = 17 - k * 0.8
    rect(c, -bw / 2, y - h, bw, h, across(c, 0, bw, L, wallDark, wallLit, wall))
    // Pillars and a doorway.
    for (let p = 0; p <= 4; p++) rect(c, -bw / 2 + (p / 4) * (bw - 1.6), y - h, 1.6, h, rgba(roof, 0.55))
    rect(c, -bw * 0.12, y - h * 0.75, bw * 0.24, h * 0.75, rgba('#2a1830', 0.5))
    rect(c, -bw * 0.08, y - h * 0.65, bw * 0.16, h * 0.4, rgba('#ffc070', 0.55))
    // Balcony.
    rect(c, -bw * 0.68, y - 1.5, bw * 1.36, 2.5, roof)
    rect(c, -bw * 0.68, y - 6, bw * 1.36, 1, rgba(roof, 0.8))
    for (let p = -4; p <= 4; p++) rect(c, (p / 4) * bw * 0.66 - 0.4, y - 6, 0.8, 5, rgba(roof, 0.7))
    rect(c, -bw / 2, y - h, bw, h * 0.6, down(c, y - h, y - h * 0.4, 'rgba(20,10,30,0.55)', 'rgba(20,10,30,0)'))
    // Curved roof with upturned eaves.
    const e = y - h + 3
    const span = w * 1.35
    const top = e - 11
    const path = () => {
      c.beginPath()
      c.moveTo(-span, e - 4)
      c.quadraticCurveTo(-span * 0.55, e - 1, -w * 0.42, top)
      c.lineTo(w * 0.42, top)
      c.quadraticCurveTo(span * 0.55, e - 1, span, e - 4)
      c.quadraticCurveTo(span * 0.7, e + 1.5, w * 0.6, e + 0.5)
      c.lineTo(-w * 0.6, e + 0.5)
      c.quadraticCurveTo(-span * 0.7, e + 1.5, -span, e - 4)
      c.closePath()
    }
    path()
    c.fillStyle = across(c, 0, span * 2, L, roof, roofLit, mix(roof, roofLit, 0.3))
    c.fill()
    c.save()
    path()
    c.clip()
    c.strokeStyle = 'rgba(20,10,30,0.18)'
    c.lineWidth = 0.7
    c.beginPath()
    for (let p = -8; p <= 8; p++) {
      c.moveTo((p / 8) * w * 0.42, top)
      c.lineTo((p / 8) * span, e + 2)
    }
    c.stroke()
    c.restore()
    c.strokeStyle = rgba(b.glow, 0.6)
    c.lineWidth = 1
    c.beginPath()
    c.moveTo(L * span, e - 4)
    c.quadraticCurveTo(L * span * 0.55, e - 1, L * w * 0.42, top)
    c.stroke()
    y = top + 1
    w *= 0.86
  }
  poly(c, [-w * 0.6, y, 0, y - 8, w * 0.6, y], across(c, 0, w, L, roof, roofLit))
  rect(c, -0.9, y - 32, 1.8, 26, roof)
  for (let k = 0; k < 6; k++) rect(c, -3 + k * 0.25, y - 12 - k * 2.8, 6 - k * 0.5, 1.4, across(c, 0, 6, L, roof, mix(roof, '#ffd080', 0.6)))
  c.fillStyle = mix(roof, '#ffd080', 0.6)
  c.beginPath()
  c.arc(0, y - 32, 1.8, 0, Math.PI * 2)
  c.fill()
  mist(c, 50, 24, pal.foot)
}

function temple(c: Ctx, b: Biome, pal: LandmarkPalette, L: number, rng: Rng) {
  const body = mix(pal.body, b.glow, 0.16)
  const lit = mix(pal.lit, '#ffffff', 0.12)
  const dark = mix(pal.dark, pal.body, 0.35)
  const n = 4 + rng.int(4)
  const pitch = 19
  const half = ((n - 1) * pitch) / 2
  const H = 66
  const kept = Math.max(3, Math.min(n, Math.round(n * rng.range(0.55, 1.05))))
  const flip = rng.next() < 0.5 ? -1 : 1
  const colX = (k: number) => flip * (-half + k * pitch)

  // Shadowed inner wall.
  const inner = (kept - 1) * pitch
  const ix = Math.min(colX(0), colX(kept - 1))
  rect(c, ix, -H, inner, H, rgba(dark, 0.45))

  // Stepped plinth running down into the hill.
  for (let k = 0; k < 3; k++) {
    const w = half + 12 + k * 5
    if (k === 2) footing(c, w, 8, pal, L)
    else rect(c, -w, k * 4, w * 2, 4, across(c, 0, w * 2, L, dark, body, body))
    rect(c, -w, k * 4, w * 2, 1.2, rgba(lit, 0.6))
  }

  const column = (x: number, h: number, broken: boolean) => {
    const r0 = 4.6
    const r1 = 3.7
    const rt = r0 + (r1 - r0) * (h / H)
    const pts = [x - r0, 0, x - rt, -h]
    if (broken) pts.push(x - rt * 0.3, -h - rng.range(1, 5), x + rt * 0.3, -h + rng.range(0, 3), x + rt, -h - rng.range(-2, 3))
    else pts.push(x + rt, -h)
    pts.push(x + r0, 0)
    poly(c, pts, across(c, x, r0 * 2, L, dark, lit, body))
    for (const f of [-0.45, 0, 0.45]) rect(c, x + f * r0 - 0.35, -h + 2, 0.7, h - 4, 'rgba(10,14,30,0.16)')
    for (let d = 14; d < h - 4; d += 14) rect(c, x - r0 + 0.5, -d, r0 * 2 - 1, 0.7, 'rgba(10,14,30,0.18)')
    rect(c, x - 6, -3, 12, 3, across(c, x, 12, L, dark, lit, body))
    if (!broken) {
      poly(c, [x - r1, -h + 4, x - 6, -h, x + 6, -h, x + r1, -h + 4], across(c, x, 12, L, dark, lit, body))
      rect(c, x - 6.5, -h - 2.5, 13, 2.8, across(c, x, 13, L, dark, lit, body))
      rect(c, x - r1, -h + 4, r1 * 2, 5, down(c, -h + 4, -h + 9, 'rgba(10,14,30,0.4)', 'rgba(10,14,30,0)'))
    }
  }
  for (let k = 0; k < n; k++) {
    if (k < kept) column(colX(k), H, false)
    else column(colX(k), Math.max(8, (H - (k - kept + 1) * 14) * rng.range(0.5, 1)), true)
  }

  // Entablature and pediment over the standing columns only.
  const a = colX(0) - flip * 9
  const z = colX(kept - 1) + flip * (kept === n ? 9 : rng.range(6, 14))
  const top = -H - 2.5
  const whole = kept === n
  const beam = [a, top, a, top - 12, z - (whole ? 0 : flip * 6), top - 12]
  if (whole) beam.push(z, top - 12, z, top)
  else beam.push(z - flip * 4, top - 8, z + flip * 2, top - 6, z, top)
  poly(c, beam, down(c, top - 12, top, lit, body))
  const lo = Math.min(a, z)
  const len = Math.abs(z - a) - (whole ? 0 : 6)
  const lx = whole || flip > 0 ? lo : lo + 6
  for (let t = lx + 3; t < lx + len - 3; t += 9.5) rect(c, t, top - 10, 3.5, 5, rgba(dark, 0.45))
  rect(c, lx - 2, top - 14, len + 4, 2.6, lit)
  rect(c, lx, top - 1, len, 1.5, rgba(dark, 0.5))
  const apexX = 0
  const apexY = top - 14 - (half + 10) * 0.32
  const edge = flip * -(half + 11)
  const slope = (x: number) => apexY + (Math.abs(x - apexX) / (half + 11)) * (top - 14 - apexY)
  const end = whole ? -edge : flip * Math.min(half, (z - edge) * flip * 0.75 - half - 11)
  const ped = [edge, top - 14]
  if (end * flip > 0) ped.push(apexX, apexY)
  ped.push(end, slope(end))
  if (!whole) ped.push(end + flip * 3, (slope(end) + top - 14) / 2, end - flip * 1, top - 14)
  poly(c, ped, across(c, 0, half * 2, L, dark, lit, body))
  c.strokeStyle = rgba(lit, 0.8)
  c.lineWidth = 2
  c.beginPath()
  c.moveTo(edge, top - 14)
  if (end * flip > 0) c.lineTo(apexX, apexY)
  c.lineTo(end, slope(end))
  c.stroke()
  // Ivy.
  c.fillStyle = rgba(mix(pal.dark, '#2f5a50', 0.5), 0.75)
  c.beginPath()
  for (let v = 0; v < 3; v++) {
    const vx = colX(rng.int(n)) + rng.range(-3, 3)
    const len2 = rng.range(10, 30)
    for (let k = 0; k < 14; k++) {
      const px = vx + rng.range(-5, 5)
      const py = -rng.next() * len2
      c.moveTo(px + 2.2, py)
      c.arc(px, py, rng.range(1, 2.4), 0, Math.PI * 2)
    }
  }
  c.fill()
  mist(c, half + 40, 26, pal.foot)
}

function windmill(c: Ctx, b: Biome, pal: LandmarkPalette, L: number, rng: Rng) {
  const wall = mix(pal.body, '#fff0d0', 0.35)
  const lit = mix(wall, b.glow, 0.5)
  const dark = mix(wall, pal.dark, 0.65)
  const wood = mix(pal.dark, '#3a2418', 0.5)
  footing(c, 11, 0, pal, L)
  poly(c, [-11, 1, -6.5, -44, 6.5, -44, 11, 1], across(c, 0, 22, L, dark, lit, wall))
  for (let y = -8; y > -44; y -= 7) rect(c, -8 + -y * 0.04, y, 16 + y * 0.08, 0.6, 'rgba(60,30,20,0.15)')
  rect(c, -2.5, -10, 5, 12, wood)
  rect(c, -1.6, -26, 3.2, 5, wood)
  rect(c, -1.2, -25.5, 2.4, 4, rgba('#ffc060', 0.7))
  rect(c, -14, -16, 28, 2, wood)
  rect(c, -14, -21, 28, 0.8, wood)
  for (let x = -14; x <= 14; x += 4) rect(c, x, -21, 0.7, 5, wood)
  c.beginPath()
  c.moveTo(-9, -43)
  c.quadraticCurveTo(-8, -54, 0, -57)
  c.quadraticCurveTo(8, -54, 9, -43)
  c.closePath()
  c.fillStyle = across(c, 0, 18, L, wood, mix(wood, b.glow, 0.45))
  c.fill()
  mist(c, 20, 14, pal.foot)
  c.translate(0, -46)
  c.rotate(rng.range(0, 1.5))
  for (let k = 0; k < 4; k++) {
    c.rotate(Math.PI / 2)
    rect(c, 9, 1, 24, 7, rgba(mix(wall, '#fff8e8', 0.5), 0.85))
    c.strokeStyle = rgba(wood, 0.8)
    c.lineWidth = 0.6
    c.beginPath()
    c.rect(9, 1, 24, 7)
    c.moveTo(9, 4.5)
    c.lineTo(33, 4.5)
    for (let x = 13; x < 33; x += 4) {
      c.moveTo(x, 1)
      c.lineTo(x, 8)
    }
    c.stroke()
    rect(c, 0, -1, 34, 2, wood)
  }
  c.fillStyle = wood
  c.beginPath()
  c.arc(0, 0, 2.6, 0, Math.PI * 2)
  c.fill()
}
