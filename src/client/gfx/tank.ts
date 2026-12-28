import { BARREL } from '../../shared/game'
import { TEAM_PAL, rgba } from './biome'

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
}

/** Visual turret pivot for a scaled tank. */
export function visualPivot(p: TankPose) {
  return { x: p.x, y: p.y - 11 * p.scale }
}

export function drawTank(c: CanvasRenderingContext2D, i: number, p: TankPose) {
  const pal = TEAM_PAL[i]
  const s = p.scale
  c.save()
  c.translate(p.x, p.y)
  c.scale(s, s)
  c.rotate(p.tilt)

  // Contact shadow.
  const sh = c.createRadialGradient(0, 1, 0, 0, 1, 20)
  sh.addColorStop(0, 'rgba(0,0,0,0.45)')
  sh.addColorStop(1, 'rgba(0,0,0,0)')
  c.save()
  c.scale(1, 0.22)
  c.fillStyle = sh
  c.beginPath()
  c.arc(0, 4, 20, 0, Math.PI * 2)
  c.fill()
  c.restore()

  const f = p.facing
  // Antenna.
  const ax = -f * 8
  const wob = Math.sin(p.time * 0.08 + i) * 0.8 + p.recoil * 2 * -f
  c.strokeStyle = '#1c2230'
  c.lineWidth = 0.8
  c.beginPath()
  c.moveTo(ax, -11)
  c.quadraticCurveTo(ax, -17, ax + wob, -22)
  c.stroke()
  c.fillStyle = pal.trim
  c.beginPath()
  c.arc(ax + wob, -22, 1, 0, Math.PI * 2)
  c.fill()

  // Exhaust stack.
  c.fillStyle = '#2a3040'
  c.fillRect(-f * 12 - 1, -12.5, 2, 3)

  // Track assembly.
  c.fillStyle = '#151a24'
  c.beginPath()
  c.roundRect(-15.5, -7.5, 31, 8.5, 4.25)
  c.fill()
  c.strokeStyle = '#3a4254'
  c.lineWidth = 1.2
  c.setLineDash([1.4, 1.6])
  c.lineDashOffset = -p.roll
  c.beginPath()
  c.roundRect(-15, -7, 30, 7.5, 3.75)
  c.stroke()
  c.setLineDash([])
  for (let w = 0; w < 5; w++) {
    const wx = -11 + w * 5.5
    const wy = -3.2
    c.fillStyle = '#4a5366'
    c.beginPath()
    c.arc(wx, wy, 2.4, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#8a94a8'
    c.beginPath()
    c.arc(wx, wy, 1.5, 0, Math.PI * 2)
    c.fill()
    const a = p.roll / 2.4
    c.strokeStyle = '#2a3040'
    c.lineWidth = 0.7
    c.beginPath()
    c.moveTo(wx - Math.cos(a) * 1.4, wy - Math.sin(a) * 1.4)
    c.lineTo(wx + Math.cos(a) * 1.4, wy + Math.sin(a) * 1.4)
    c.stroke()
  }

  // Hull.
  const hull = new Path2D()
  hull.moveTo(-15, -6.5)
  hull.lineTo(-12.5, -11.5)
  hull.lineTo(11, -11.5)
  hull.lineTo(15.5, -8)
  hull.lineTo(14, -6.5)
  hull.closePath()
  c.save()
  c.scale(f, 1)
  const hg = c.createLinearGradient(0, -11.5, 0, -6.5)
  hg.addColorStop(0, pal.light)
  hg.addColorStop(0.35, pal.base)
  hg.addColorStop(1, pal.dark)
  c.fillStyle = hg
  c.fill(hull)
  c.lineWidth = 0.9
  c.strokeStyle = pal.deep
  c.stroke(hull)
  // Skirt.
  c.fillStyle = pal.dark
  c.fillRect(-13, -7.2, 26, 1.6)
  // Specular.
  c.strokeStyle = rgba(pal.spec, 0.9)
  c.lineWidth = 0.8
  c.beginPath()
  c.moveTo(-11.8, -10.9)
  c.lineTo(10.6, -10.9)
  c.stroke()
  // Panel seams and rivets.
  c.strokeStyle = rgba(pal.deep, 0.45)
  c.lineWidth = 0.6
  c.beginPath()
  c.moveTo(-5, -11)
  c.lineTo(-5.5, -7.2)
  c.moveTo(4, -11)
  c.lineTo(4.5, -7.2)
  c.stroke()
  c.fillStyle = rgba(pal.trim, 0.95)
  c.fillRect(-10, -9.6, 3.5, 1.2)
  c.fillStyle = '#fff6d8'
  c.beginPath()
  c.arc(13.2, -8.8, 0.8, 0, Math.PI * 2)
  c.fill()
  if (p.hit > 0.05) {
    c.fillStyle = `rgba(255,255,255,${p.hit * 0.8})`
    c.fill(hull)
  }
  c.restore()
  c.restore()

  // Barrel and turret in unrotated space around the visual pivot.
  const vp = visualPivot(p)
  c.save()
  c.translate(vp.x, vp.y)
  c.scale(s, s)
  const rad = (-p.angle * Math.PI) / 180
  const len = BARREL - p.recoil * 5
  c.save()
  c.rotate(rad)
  const bg = c.createLinearGradient(0, -2, 0, 2)
  bg.addColorStop(0, '#c9d1de')
  bg.addColorStop(0.4, '#7d8799')
  bg.addColorStop(1, '#3a4254')
  c.fillStyle = bg
  c.strokeStyle = '#1c2230'
  c.lineWidth = 0.7
  c.beginPath()
  c.rect(2, -1.6, len - 2, 3.2)
  c.fill()
  c.stroke()
  // Mantlet.
  c.fillStyle = pal.dark
  c.beginPath()
  c.roundRect(3, -2.6, 5, 5.2, 1)
  c.fill()
  c.stroke()
  // Muzzle brake.
  c.fillStyle = '#4a5366'
  c.beginPath()
  c.roundRect(len - 3.5, -2.3, 4, 4.6, 0.8)
  c.fill()
  c.stroke()
  c.fillStyle = '#151a24'
  c.fillRect(len - 2.2, -1.2, 1, 2.4)
  c.restore()

  // Turret dome.
  const dome = new Path2D()
  dome.moveTo(-8, 1.5)
  dome.bezierCurveTo(-8.5, -5, -4, -7, 0, -7)
  dome.bezierCurveTo(4, -7, 8.5, -5, 8, 1.5)
  dome.closePath()
  const tg = c.createRadialGradient(-2.5, -5, 0.5, 0, -2, 10)
  tg.addColorStop(0, pal.spec)
  tg.addColorStop(0.25, pal.light)
  tg.addColorStop(0.6, pal.base)
  tg.addColorStop(1, pal.dark)
  c.fillStyle = tg
  c.fill(dome)
  c.strokeStyle = pal.deep
  c.lineWidth = 0.9
  c.stroke(dome)
  c.fillStyle = pal.dark
  c.fillRect(-8, 0.4, 16, 1.4)
  // Hatch.
  c.fillStyle = pal.light
  c.beginPath()
  c.roundRect(-f * 2 - 2.2, -8.2, 4.4, 1.8, 0.8)
  c.fill()
  c.stroke()
  c.fillStyle = rgba(pal.trim, 0.9)
  c.beginPath()
  c.arc(f * 3, -2.6, 1, 0, Math.PI * 2)
  c.fill()
  if (p.hit > 0.05) {
    c.fillStyle = `rgba(255,255,255,${p.hit * 0.8})`
    c.fill(dome)
  }
  c.restore()
}
