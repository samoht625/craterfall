import { BARREL } from '../../shared/game'
import { flashShapes, put, putFrom, softSprites, tankKit, type TankKit } from './art-tank'
import { TEAM_PAL } from './biome'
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

/** Parts of a tank, so the still ones can be cached apart from the moving flag and the glowing lamp. */
const TANK_SHADOW = 1
const TANK_FLAG = 2
const TANK_HULL = 4
const TANK_LAMP = 8
const TANK_TURRET = 16
const TANK_ALL = 31

/** Pennant on a whip antenna; streams with the wind. */
function drawFlag(c: CanvasRenderingContext2D, kit: TankKit, i: number, p: TankPose) {
  const f = p.facing
  const wind = p.wind ?? 0
  const ax = -f * 12
  const top = -27
  const sway = Math.sin(p.time * 0.06 + i) * 0.6 - f * p.recoil * 2.5
  c.lineCap = 'round'
  c.strokeStyle = '#141820'
  c.lineWidth = 0.7
  c.beginPath()
  c.moveTo(ax, -13)
  c.quadraticCurveTo(ax, -20, ax + sway, top)
  c.stroke()

  const dir = wind === 0 ? -f : Math.sign(wind)
  const force = Math.min(1, Math.abs(wind) / 6)
  const fx = ax + sway
  const cloth = kit.flag(force, (p.time * (0.12 + force * 0.16) + i) / (Math.PI * 2))
  c.translate(fx, top)
  if (dir < 0) c.scale(-1, 1)
  put(c, cloth)
  if (dir < 0) c.scale(-1, 1)
  c.translate(-fx, -top)
}

export function drawTank(c: CanvasRenderingContext2D, i: number, p: TankPose, parts = TANK_ALL) {
  const pal = TEAM_PAL[i]
  const s = p.scale
  const f = p.facing
  const light = p.light || '#fff1d8'
  const shade = p.shade || '#1a1830'
  const m = c.getTransform()
  const kit = tankKit(pal, light, shade, Math.hypot(m.a, m.b) * s)
  const soft = softSprites()
  const flash = p.hit > 0.05 ? Math.min(1, p.hit * 0.75) : 0

  if (parts & (TANK_SHADOW | TANK_FLAG | TANK_HULL | TANK_LAMP)) {
    c.save()
    c.translate(p.x, p.y)
    c.scale(s, s)
    c.rotate(p.tilt - f * p.recoil * 0.05)
    c.imageSmoothingEnabled = true
    if (parts & TANK_SHADOW) put(c, soft.shadow)
    if (parts & TANK_FLAG) drawFlag(c, kit, i, p)
    if (parts & TANK_HULL) {
      put(c, kit.track(f, p.roll))
      put(c, kit.hull(f))
    }
    const lamp = p.lamp ?? 0.4
    if (lamp > 0 && parts & TANK_LAMP) {
      c.save()
      c.scale(f, 1)
      c.globalCompositeOperation = 'lighter'
      const r = 9 * lamp + 3
      c.globalAlpha = Math.min(1, 0.7 * lamp + 0.15)
      c.drawImage(soft.glow.cv, 16.1 - r, -10.5 - r, r * 2, r * 2)
      if (lamp > 0.6) {
        c.globalAlpha = Math.min(1, 0.32 * lamp)
        put(c, soft.beam, 15.8, -10.5)
      }
      c.restore()
    }
    if (flash && parts & TANK_HULL) {
      c.scale(f, 1)
      c.fillStyle = `rgba(255,255,255,${flash})`
      c.fill(flashShapes().hull)
    }
    c.restore()
  }

  if (!(parts & TANK_TURRET)) return
  // Barrel and turret around the visual pivot.
  const vp = visualPivot(p)
  c.save()
  c.translate(vp.x, vp.y)
  c.scale(s, s)
  c.imageSmoothingEnabled = true
  const rad = (-p.angle * Math.PI) / 180
  const back = -p.recoil * 5
  // Turret faces the aim direction.
  const tf = Math.cos(rad) >= 0 ? 1 : -1
  c.save()
  c.rotate(rad)
  if (tf < 0) c.scale(1, -1)
  putFrom(c, kit.barrel(), back, 3)
  if (p.recoil > 0.05) {
    c.globalAlpha = Math.min(1, p.recoil * 0.9)
    put(c, soft.heat, back)
  }
  c.restore()
  put(c, kit.turret(tf))
  if (flash) {
    c.scale(tf, 1)
    c.fillStyle = `rgba(255,255,255,${flash})`
    c.fill(flashShapes().turret)
  }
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
