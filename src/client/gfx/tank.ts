import { BARREL } from '../../shared/game'
import { TEAM_PAL, mix, rgba } from './biome'
import { release, sized } from './cache'

export interface TankPose {
  x: number
  y: number
  tilt: number
  angle: number
  recoil: number
  hit: number
  roll: number
  scale: number
  time: number
  facing: 1 | -1
  wind?: number
  /** Scene light color used for rim highlights. */
  light?: string
  /** Scene shadow tint. */
  shade?: string
  /** Whether a lamp should glow, 0-1. */
  lamp?: number
}

/** Visual turret pivot for a scaled tank. */
export function visualPivot(p: TankPose) {
  return { x: p.x, y: p.y - 11 * p.scale }
}

function poly(pts: number[]) {
  const p = new Path2D()
  p.moveTo(pts[0], pts[1])
  for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1])
  p.closePath()
  return p
}

const HULL = () => poly([-16, -7.2, -14.2, -11.6, -9, -12.6, 9.5, -12.6, 16.5, -9.2, 15.2, -7.2])
const DECK = () => poly([-14.2, -11.6, -12.6, -13.4, -8.4, -14.2, 8.6, -14.2, 16.5, -9.2, 9.5, -12.6, -9, -12.6])
const TRACK = () => {
  const p = new Path2D()
  p.moveTo(-12.5, 1.2)
  p.lineTo(12.5, 1.2)
  p.quadraticCurveTo(17.2, 0.6, 17, -4.6)
  p.quadraticCurveTo(16.8, -8, 13.5, -8)
  p.lineTo(-13.5, -8)
  p.quadraticCurveTo(-16.8, -8, -17, -4.6)
  p.quadraticCurveTo(-17.2, 0.6, -12.5, 1.2)
  p.closePath()
  return p
}
const TURRET = () => poly([-8.8, 1.6, -9.2, -3.2, -6.6, -6.6, 3.8, -7, 7.6, -4.2, 8.4, -0.6, 7.4, 1.6])
const ROOF = () => poly([-9.2, -3.2, -6.6, -6.6, 3.8, -7, 7.6, -4.2, 3.4, -4.6, -6.2, -4.4])

let shapes: { hull: Path2D; deck: Path2D; track: Path2D; turret: Path2D; roof: Path2D } | null = null

/** Parts of a tank, so the still ones can be cached apart from the moving flag and the glowing lamp. */
const TANK_SHADOW = 1
const TANK_FLAG = 2
const TANK_HULL = 4
const TANK_LAMP = 8
const TANK_TURRET = 16
const TANK_ALL = 31

export function drawTank(c: CanvasRenderingContext2D, i: number, p: TankPose, parts = TANK_ALL) {
  shapes ??= { hull: HULL(), deck: DECK(), track: TRACK(), turret: TURRET(), roof: ROOF() }
  const pal = TEAM_PAL[i]
  const s = p.scale
  const f = p.facing
  const light = p.light ?? '#fff1d8'
  const shade = p.shade ?? '#1a1830'
  const wind = p.wind ?? 0
  c.save()
  c.translate(p.x, p.y)
  c.scale(s, s)
  c.rotate(p.tilt - f * p.recoil * 0.05)
  c.lineJoin = 'round'
  c.lineCap = 'round'

  if (parts & TANK_SHADOW) {
    // Contact shadow.
    c.save()
    c.scale(1, 0.24)
    const sh = c.createRadialGradient(0, 4, 0, 0, 4, 24)
    sh.addColorStop(0, 'rgba(0,0,0,0.6)')
    sh.addColorStop(0.6, 'rgba(0,0,0,0.3)')
    sh.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = sh
    c.beginPath()
    c.arc(0, 4, 24, 0, Math.PI * 2)
    c.fill()
    c.restore()
  }

  if (parts & TANK_FLAG) {
    // Pennant on a whip antenna; streams with the wind.
    const ax = -f * 12
    const top = -27
    const sway = Math.sin(p.time * 0.06 + i) * 0.6 - f * p.recoil * 2.5
    c.strokeStyle = '#141820'
    c.lineWidth = 0.7
    c.beginPath()
    c.moveTo(ax, -12)
    c.quadraticCurveTo(ax, -20, ax + sway, top)
    c.stroke()
    const dir = wind === 0 ? -f : Math.sign(wind)
    const force = Math.min(1, Math.abs(wind) / 6)
    const fx = ax + sway
    const len = 7.5
    const droop = (1 - force) * 3.2
    const wave = (k: number) => Math.sin(p.time * (0.12 + force * 0.16) - k * 1.1 + i) * (0.25 + k * 0.18)
    c.fillStyle = pal.base
    c.beginPath()
    c.moveTo(fx, top)
    for (let k = 1; k <= 6; k++) c.lineTo(fx + (dir * len * k) / 6, top + 0.8 * (k / 6) + droop * (k / 6) + wave(k))
    for (let k = 6; k >= 0; k--) c.lineTo(fx + (dir * (len - (k === 6 ? 1.8 : 0)) * k) / 6, top + 4.2 - 1.6 * (k / 6) + droop * (k / 6) + wave(k))
    c.closePath()
    c.fill()
    c.strokeStyle = pal.deep
    c.lineWidth = 0.4
    c.stroke()
    c.strokeStyle = pal.trim
    c.lineWidth = 0.7
    c.beginPath()
    c.moveTo(fx + dir * 0.6, top + 2)
    for (let k = 1; k <= 4; k++) c.lineTo(fx + (dir * len * k) / 6, top + 2 + droop * (k / 6) + wave(k))
    c.stroke()
  }

  if (parts & TANK_HULL) {
    // Far-side track peeks out for depth.
    c.save()
    c.translate(0.8 * -f, -1.2)
    c.fillStyle = '#0d1016'
    c.fill(shapes.track)
    c.restore()

    // Track assembly.
    c.fillStyle = '#12151c'
    c.fill(shapes.track)
    c.save()
    c.clip(shapes.track)
    const tg0 = c.createLinearGradient(0, -8, 0, 1)
    tg0.addColorStop(0, '#3a4150')
    tg0.addColorStop(1, '#161a22')
    c.fillStyle = tg0
    c.fillRect(-15.5, -6.8, 31, 6.8)
    const wheels = [-11.4, -6.8, -2.3, 2.3, 6.8, 11.4]
    for (const wx of wheels) {
      const wy = -2.5
      c.fillStyle = '#0c0f14'
      c.beginPath()
      c.arc(wx, wy, 2.15, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = '#596377'
      c.beginPath()
      c.arc(wx, wy, 1.6, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = '#9aa4b6'
      c.beginPath()
      c.arc(wx - 0.3, wy - 0.35, 0.9, 0, Math.PI * 2)
      c.fill()
      const a = p.roll / 2.1
      c.fillStyle = '#1d222c'
      for (let b = 0; b < 3; b++) {
        const t = a + (b * Math.PI * 2) / 3
        c.fillRect(wx + Math.cos(t) * 1.1 - 0.25, wy + Math.sin(t) * 1.1 - 0.25, 0.5, 0.5)
      }
    }
    for (const sx of [-14, 14]) {
      c.fillStyle = '#2b313e'
      c.beginPath()
      c.arc(sx, -4.6, 1.9, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = '#7b8598'
      c.lineWidth = 0.5
      c.stroke()
    }
    c.restore()
    c.strokeStyle = '#5a6376'
    c.lineWidth = 1.1
    c.setLineDash([1.2, 0.9])
    c.lineDashOffset = -p.roll
    c.save()
    c.scale(0.97, 0.9)
    c.stroke(shapes.track)
    c.restore()
    c.setLineDash([])
    // Dust caked on the lower track.
    c.fillStyle = 'rgba(120,96,70,0.35)'
    c.fillRect(-12, 0, 24, 1)
  }

  // Hull, drawn facing right.
  c.save()
  c.scale(f, 1)
  if (parts & TANK_HULL) {
    // Exhaust and stowage at the rear.
    c.fillStyle = '#222731'
    c.fillRect(-13.6, -15, 1.6, 2.4)
    c.fillRect(-15.6, -13.2, 3, 2.2)
    c.fillStyle = pal.deep
    c.fill(shapes.deck)
    const dg = c.createLinearGradient(-12, -14, 12, -10)
    dg.addColorStop(0, pal.light)
    dg.addColorStop(1, pal.base)
    c.fillStyle = dg
    c.globalAlpha = 0.85
    c.fill(shapes.deck)
    c.globalAlpha = 1
    c.strokeStyle = pal.deep
    c.lineWidth = 0.6
    c.stroke(shapes.deck)
    // Engine grille.
    c.fillStyle = 'rgba(20,16,20,0.55)'
    for (let g = 0; g < 4; g++) c.fillRect(-12 + g * 1.3, -13.7, 0.7, 1.1)

    const hg = c.createLinearGradient(0, -12.6, 0, -7.2)
    hg.addColorStop(0, pal.light)
    hg.addColorStop(0.18, pal.base)
    hg.addColorStop(0.7, pal.dark)
    hg.addColorStop(1, mix(pal.dark, shade, 0.45))
    c.fillStyle = hg
    c.fill(shapes.hull)
    c.save()
    c.clip(shapes.hull)
    // Clear-coat sheen.
    c.fillStyle = 'rgba(255,255,255,0.16)'
    c.beginPath()
    c.moveTo(-6, -13)
    c.lineTo(-1, -13)
    c.lineTo(-5, -7)
    c.lineTo(-10, -7)
    c.fill()
    // Grime along the lower edge.
    const grime = c.createLinearGradient(0, -9.5, 0, -7)
    grime.addColorStop(0, 'rgba(60,40,28,0)')
    grime.addColorStop(1, 'rgba(60,40,28,0.45)')
    c.fillStyle = grime
    c.fillRect(-17, -10, 34, 3)
    c.restore()
    c.lineWidth = 0.8
    c.strokeStyle = pal.deep
    c.stroke(shapes.hull)
    c.strokeStyle = rgba(light, 0.85)
    c.lineWidth = 0.5
    c.beginPath()
    c.moveTo(-13.6, -11.8)
    c.lineTo(-9, -12.6)
    c.lineTo(9.5, -12.6)
    c.lineTo(15.8, -9.5)
    c.stroke()
    // Panel seams and rivets.
    c.strokeStyle = rgba(pal.deep, 0.5)
    c.lineWidth = 0.45
    c.beginPath()
    for (const sx of [-8, -1, 6.5]) {
      c.moveTo(sx, -12.2)
      c.lineTo(sx, -7.6)
    }
    c.stroke()
    c.fillStyle = rgba(pal.spec, 0.7)
    for (let r = -11; r <= 11; r += 3) c.fillRect(r, -11.6, 0.45, 0.45)
    // Insignia chevron.
    c.fillStyle = pal.trim
    c.beginPath()
    c.moveTo(-6, -11.2)
    c.lineTo(-4.4, -11.2)
    c.lineTo(-3.2, -9.8)
    c.lineTo(-4.4, -8.4)
    c.lineTo(-6, -8.4)
    c.lineTo(-4.8, -9.8)
    c.fill()
    // Segmented side skirt.
    for (let k = 0; k < 5; k++) {
      const x0 = -14.5 + k * 5.8
      c.fillStyle = k % 2 ? pal.dark : mix(pal.dark, pal.base, 0.35)
      c.beginPath()
      c.moveTo(x0, -8)
      c.lineTo(x0 + 5.4, -8)
      c.lineTo(x0 + 5, -5.9)
      c.lineTo(x0 + 0.4, -5.9)
      c.closePath()
      c.fill()
      c.strokeStyle = pal.deep
      c.lineWidth = 0.35
      c.stroke()
      c.fillStyle = 'rgba(255,255,255,0.22)'
      c.fillRect(x0 + 0.3, -7.9, 4.8, 0.35)
    }
    // Headlamp.
    c.fillStyle = '#1a1e26'
    c.fillRect(13.2, -11.4, 1.8, 1.6)
    c.fillStyle = '#fff2c4'
    c.fillRect(14.3, -11.1, 0.9, 1)
  }
  const lamp = p.lamp ?? 0.4
  if (lamp > 0 && parts & TANK_LAMP) {
    c.globalCompositeOperation = 'lighter'
    const lg = c.createRadialGradient(15, -10.6, 0, 15, -10.6, 9 * lamp + 2)
    lg.addColorStop(0, `rgba(255,230,170,${0.55 * lamp + 0.1})`)
    lg.addColorStop(1, 'rgba(255,220,160,0)')
    c.fillStyle = lg
    c.fillRect(3, -22, 24, 24)
    if (lamp > 0.6) {
      const beam = c.createLinearGradient(15, 0, 44, 0)
      beam.addColorStop(0, `rgba(255,226,170,${0.22 * lamp})`)
      beam.addColorStop(1, 'rgba(255,226,170,0)')
      c.fillStyle = beam
      c.beginPath()
      c.moveTo(15, -11.2)
      c.lineTo(44, -16)
      c.lineTo(44, 0)
      c.lineTo(15, -10)
      c.fill()
    }
    c.globalCompositeOperation = 'source-over'
  }
  if (p.hit > 0.05 && parts & TANK_HULL) {
    c.fillStyle = `rgba(255,255,255,${p.hit * 0.75})`
    c.fill(shapes.hull)
  }
  c.restore()
  c.restore()

  if (!(parts & TANK_TURRET)) return
  // Barrel and turret around the visual pivot.
  const vp = visualPivot(p)
  c.save()
  c.translate(vp.x, vp.y)
  c.scale(s, s)
  c.lineJoin = 'round'
  const rad = (-p.angle * Math.PI) / 180
  const barrel = BARREL - p.recoil * 5
  // Turret faces the aim direction.
  const tf = Math.cos(rad) >= 0 ? 1 : -1
  c.save()
  c.rotate(rad)
  c.strokeStyle = '#141820'
  c.lineWidth = 0.6
  const bg = c.createLinearGradient(0, -1.6, 0, 1.6)
  const up = tf > 0 ? 1 : -1
  bg.addColorStop(up > 0 ? 0 : 1, '#d5dbe6')
  bg.addColorStop(0.45, '#7c8698')
  bg.addColorStop(up > 0 ? 1 : 0, '#2c3240')
  c.fillStyle = bg
  const tube = poly([3, -1.5, barrel, -1.15, barrel, 1.15, 3, 1.5])
  c.fill(tube)
  c.stroke(tube)
  // Thermal sleeve.
  c.fillStyle = pal.base
  c.fillRect(6, -1.9, 5.5, 3.8)
  c.strokeRect(6, -1.9, 5.5, 3.8)
  c.fillStyle = 'rgba(255,255,255,0.35)'
  c.fillRect(6.3, up > 0 ? -1.6 : 1, 4.9, 0.6)
  c.fillStyle = pal.dark
  c.fillRect(12, -2, 2.2, 4)
  c.strokeRect(12, -2, 2.2, 4)
  // Muzzle brake.
  c.fillStyle = '#454e60'
  c.beginPath()
  c.roundRect(barrel - 3.8, -2.2, 4.2, 4.4, 0.7)
  c.fill()
  c.stroke()
  c.fillStyle = '#0f1218'
  c.fillRect(barrel - 2.8, -1.3, 0.8, 2.6)
  c.fillRect(barrel - 1.2, -1.3, 0.8, 2.6)
  if (p.recoil > 0.05) {
    c.fillStyle = `rgba(255,140,60,${p.recoil * 0.8})`
    c.fillRect(barrel - 3.8, -2.2, 4.2, 4.4)
  }
  c.restore()

  c.save()
  c.scale(tf, 1)
  // Ring sitting on the deck.
  c.fillStyle = '#1a1e27'
  c.beginPath()
  c.ellipse(0, 1, 9.2, 2, 0, 0, Math.PI * 2)
  c.fill()
  // Rear stowage basket.
  c.strokeStyle = pal.deep
  c.fillStyle = mix(pal.dark, '#000000', 0.3)
  c.lineWidth = 0.5
  c.fillRect(-11.2, -3.6, 2.6, 3.6)
  c.strokeRect(-11.2, -3.6, 2.6, 3.6)
  const tg = c.createLinearGradient(-6, -7, 4, 2)
  tg.addColorStop(0, pal.light)
  tg.addColorStop(0.4, pal.base)
  tg.addColorStop(1, mix(pal.dark, shade, 0.3))
  c.fillStyle = tg
  c.fill(shapes.turret)
  c.fillStyle = mix(pal.light, pal.spec, 0.35)
  c.fill(shapes.roof)
  c.strokeStyle = pal.deep
  c.lineWidth = 0.75
  c.stroke(shapes.turret)
  c.strokeStyle = rgba(light, 0.9)
  c.lineWidth = 0.45
  c.beginPath()
  c.moveTo(-8.6, -3.4)
  c.lineTo(-6.4, -6.2)
  c.lineTo(3.7, -6.6)
  c.stroke()
  // Mantlet.
  c.fillStyle = pal.dark
  c.beginPath()
  c.moveTo(5.4, -4)
  c.lineTo(9, -2.4)
  c.lineTo(9.2, 0.6)
  c.lineTo(5.4, 0.8)
  c.closePath()
  c.fill()
  c.strokeStyle = pal.deep
  c.lineWidth = 0.5
  c.stroke()
  // Side armor plate.
  c.fillStyle = rgba(pal.deep, 0.28)
  c.fillRect(-6.5, -3, 9, 0.5)
  c.fillStyle = pal.trim
  c.fillRect(-4.5, -2, 3.6, 1.4)
  c.fillStyle = pal.deep
  c.fillRect(-4.5, -1.5, 3.6, 0.35)
  // Cupola and sight.
  c.fillStyle = pal.base
  c.beginPath()
  c.roundRect(-5, -8.8, 4.6, 2.4, 0.9)
  c.fill()
  c.stroke()
  c.fillStyle = pal.spec
  c.fillRect(-4.5, -8.5, 3.4, 0.5)
  c.fillStyle = '#1b1f28'
  c.fillRect(1, -8.4, 2.2, 1.6)
  c.fillStyle = '#7fe8ff'
  c.fillRect(2.5, -8, 0.7, 0.7)
  if (p.hit > 0.05) {
    c.fillStyle = `rgba(255,255,255,${p.hit * 0.75})`
    c.fill(shapes.turret)
  }
  c.restore()
  c.restore()
}

interface Piece {
  cv: HTMLCanvasElement | null
  key: string
  x: number
  y: number
}

/** Draws a tank from cached images of its still parts. */
export class TankCache {
  private shadow: Piece = { cv: null, key: '', x: 0, y: 0 }
  private hull: Piece = { cv: null, key: '', x: 0, y: 0 }
  private lamp: Piece = { cv: null, key: '', x: 0, y: 0 }
  private turret: Piece = { cv: null, key: '', x: 0, y: 0 }
  private k = 0
  private px = NaN
  private py = NaN
  private pt = NaN
  private fx = 0
  private fy = 0

  dispose() {
    for (const q of [this.shadow, this.hull, this.lamp, this.turret]) {
      release(q.cv)
      q.cv = null
      q.key = ''
    }
  }

  private piece(q: Piece, key: string, k: number, i: number, p: TankPose, parts: number, x0: number, y0: number, x1: number, y1: number) {
    if (q.cv && q.key === key) return q
    // Pieces are stored in world device pixels, so a pan by whole pixels only moves them.
    const fx = this.fx
    const fy = this.fy
    const left = Math.floor(fx + x0 * k) - 2
    const top = Math.floor(fy + y0 * k) - 2
    const w = Math.ceil(fx + x1 * k) + 2 - left
    const h = Math.ceil(fy + y1 * k) + 2 - top
    q.cv = sized(q.cv, w, h)
    const g = q.cv.getContext('2d')!
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, w, h)
    g.setTransform(k, 0, 0, k, fx - left, fy - top)
    drawTank(g, i, p, parts)
    q.key = key
    q.x = left
    q.y = top
    return q
  }

  draw(c: CanvasRenderingContext2D, i: number, p: TankPose) {
    const moved = p.x !== this.px || p.y !== this.py || p.tilt !== this.pt
    this.px = p.x
    this.py = p.y
    this.pt = p.tilt
    if (moved || p.recoil > 0.002 || p.hit > 0.05) {
      drawTank(c, i, p)
      return
    }
    const m = c.getTransform()
    const k = m.a
    const rescaled = k !== this.k
    this.k = k
    if (rescaled) {
      drawTank(c, i, p)
      return
    }
    const ex = Math.floor(m.e)
    const ey = Math.floor(m.f)
    this.fx = Math.round((m.e - ex) * 256) / 256
    this.fy = Math.round((m.f - ey) * 256) / 256
    const s = p.scale
    const pal = TEAM_PAL[i]
    const base = `${k},${this.fx},${this.fy},${p.x},${p.y},${s},${pal.base},${p.light},${p.shade}`
    const body = `${base},${p.tilt},${p.facing},${p.roll},${p.recoil}`
    const R = 30 * s
    const sh = this.piece(this.shadow, body, k, i, p, TANK_SHADOW, p.x - R, p.y - R, p.x + R, p.y + R)
    const hu = this.piece(this.hull, body, k, i, p, TANK_HULL, p.x - R, p.y - R, p.x + R, p.y + R)
    const lamp = p.lamp ?? 0.4
    const L = (lamp > 0.6 ? 50 : 32) * s
    const lp = lamp > 0 ? this.piece(this.lamp, `${body},${lamp}`, k, i, p, TANK_LAMP, p.x - L, p.y - L, p.x + L, p.y + L) : null
    const vp = visualPivot(p)
    const T = (BARREL + 4) * s
    const tu = this.piece(this.turret, `${base},${p.angle},${p.recoil}`, k, i, p, TANK_TURRET, vp.x - T, vp.y - T, vp.x + T, vp.y + T)
    c.save()
    c.setTransform(1, 0, 0, 1, ex, ey)
    c.imageSmoothingEnabled = false
    c.drawImage(sh.cv!, sh.x, sh.y)
    c.restore()
    drawTank(c, i, p, TANK_FLAG)
    c.save()
    c.setTransform(1, 0, 0, 1, ex, ey)
    c.imageSmoothingEnabled = false
    c.drawImage(hu.cv!, hu.x, hu.y)
    if (lp) {
      c.globalCompositeOperation = 'lighter'
      c.drawImage(lp.cv!, lp.x, lp.y)
      c.globalCompositeOperation = 'source-over'
    }
    c.drawImage(tu.cv!, tu.x, tu.y)
    c.restore()
  }
}
