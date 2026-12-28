import type { Shape } from '../../shared/arsenal/spec'
import type { Entity } from '../../shared/sim'
import { mix, rgba } from './biome'

type Ctx = CanvasRenderingContext2D
type Glow = (c: Ctx, x: number, y: number, r: number, color: string, a?: number) => void

const tones = new Map<string, { light: string; dark: string; edge: string }>()
function tone(color: string) {
  let t = tones.get(color)
  if (!t) {
    t = { light: mix(color, '#ffffff', 0.55), dark: mix(color, '#14121c', 0.45), edge: mix(color, '#0b0d14', 0.72) }
    tones.set(color, t)
  }
  return t
}

function ball(c: Ctx, r: number, color: string) {
  const t = tone(color)
  c.fillStyle = t.edge
  c.beginPath()
  c.arc(0, 0, r + 0.9, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = t.dark
  c.beginPath()
  c.arc(0, 0, r, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = color
  c.beginPath()
  c.arc(-r * 0.15, -r * 0.18, r * 0.8, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = t.light
  c.beginPath()
  c.arc(-r * 0.38, -r * 0.4, r * 0.3, 0, Math.PI * 2)
  c.fill()
}

function poly(c: Ctx, pts: number[], fill: string, stroke?: string) {
  c.beginPath()
  for (let i = 0; i < pts.length; i += 2) {
    if (i) c.lineTo(pts[i], pts[i + 1])
    else c.moveTo(pts[i], pts[i + 1])
  }
  c.closePath()
  if (stroke) {
    c.strokeStyle = stroke
    c.lineWidth = 1.4
    c.lineJoin = 'round'
    c.stroke()
  }
  c.fillStyle = fill
  c.fill()
}

function star(n: number, r0: number, r1: number, rot: number) {
  const pts: number[] = []
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i / (n * 2)) * Math.PI * 2
    const r = i % 2 ? r1 : r0
    pts.push(Math.cos(a) * r, Math.sin(a) * r)
  }
  return pts
}

function light(c: Ctx, glow: Glow, x: number, y: number, r: number, color: string, a: number) {
  c.globalCompositeOperation = 'lighter'
  glow(c, x, y, r, color, a)
  c.globalCompositeOperation = 'source-over'
  c.globalAlpha = 1
}

/** Shapes that hang in place rather than fly. */
export const ANCHORED = new Set<Shape>(['fog', 'vortex', 'turret'])

/** Draws an expansion projectile at the origin. */
export function drawShape(c: Ctx, e: Entity, shape: Shape, s: number, time: number, glow: Glow) {
  const col = e.color
  const t = tone(col)
  const heading = Math.atan2(e.vy, e.vx)
  const still = e.vx === 0 && e.vy === 0
  switch (shape) {
    case 'orb':
      light(c, glow, 0, 0, s * 4.2, col, 0.85)
      c.fillStyle = t.light
      c.beginPath()
      c.arc(0, 0, s * 0.8, 0, Math.PI * 2)
      c.fill()
      return
    case 'ball':
      ball(c, s * 1.05, col)
      return
    case 'rock': {
      const r = s * 1.2
      c.rotate(e.age * 0.12)
      poly(c, [-r, -r * 0.3, -r * 0.4, -r, r * 0.5, -r * 0.85, r, -r * 0.1, r * 0.6, r * 0.8, -r * 0.4, r], col, t.edge)
      poly(c, [r, -r * 0.1, r * 0.6, r * 0.8, -r * 0.4, r, 0, 0], t.dark)
      poly(c, [-r, -r * 0.3, -r * 0.4, -r, 0, -r * 0.2], t.light)
      return
    }
    case 'cube': {
      const r = s
      c.rotate(e.age * 0.1 + e.x * 0.01)
      poly(c, [-r, -r, r, -r, r, r, -r, r], col, t.edge)
      poly(c, [-r, r, r, r, r, 0, 0, 0], t.dark)
      c.fillStyle = t.light
      c.fillRect(-r * 0.7, -r * 0.7, r * 0.8, r * 0.25)
      light(c, glow, 0, 0, r * 3, col, 0.35)
      return
    }
    case 'star':
      light(c, glow, 0, 0, s * 4, col, 0.7)
      poly(c, star(5, s * 1.5, s * 0.65, e.age * 0.15), t.light, col)
      return
    case 'ring': {
      const r = s * 1.1 + Math.sin(time * 0.2) * 0.6
      light(c, glow, 0, 0, r * 3.5, col, 0.7)
      c.strokeStyle = col
      c.lineWidth = Math.max(1.2, r * 0.35)
      c.beginPath()
      c.arc(0, 0, r, 0, Math.PI * 2)
      c.stroke()
      c.strokeStyle = '#ffffff'
      c.lineWidth = 0.8
      c.beginPath()
      c.arc(0, 0, r, time * 0.15, time * 0.15 + 2)
      c.stroke()
      return
    }
    case 'blade':
      c.rotate(e.age * 0.4)
      poly(c, [-s * 1.6, s * 0.8, 0, -s * 1.2, s * 1.6, s * 0.8, 0, -s * 0.2], t.light, t.edge)
      return
    case 'bead':
      light(c, glow, 0, 0, s * 2.6, col, 0.35)
      c.rotate(heading)
      c.fillStyle = col
      c.beginPath()
      c.ellipse(0, 0, s * 1.15, s * 0.85, 0, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = 'rgba(255,255,255,0.6)'
      c.beginPath()
      c.arc(s * 0.2, -s * 0.3, s * 0.3, 0, Math.PI * 2)
      c.fill()
      return
    case 'bubble': {
      const r = s * 1.3
      c.fillStyle = rgba(col, 0.25)
      c.beginPath()
      c.arc(0, 0, r, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = t.light
      c.lineWidth = 0.9
      c.stroke()
      c.fillStyle = '#ffffff'
      c.beginPath()
      c.arc(-r * 0.4, -r * 0.4, r * 0.22, 0, Math.PI * 2)
      c.fill()
      return
    }
    case 'saw':
      poly(c, star(10, s * 1.35, s * 1.0, time * 0.35), '#d7dde6', '#2a2f3a')
      c.fillStyle = col
      c.beginPath()
      c.arc(0, 0, s * 0.55, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = '#2a2f3a'
      c.beginPath()
      c.arc(0, 0, s * 0.2, 0, Math.PI * 2)
      c.fill()
      return
    case 'saucer': {
      const r = s * 1.6
      light(c, glow, 0, r * 0.4, r * 2.4, col, 0.5)
      c.fillStyle = 'rgba(190,240,255,0.85)'
      c.beginPath()
      c.arc(0, -r * 0.2, r * 0.55, Math.PI, 0)
      c.fill()
      c.fillStyle = '#b8c2d4'
      c.beginPath()
      c.ellipse(0, 0, r * 1.2, r * 0.38, 0, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = t.edge
      c.lineWidth = 0.8
      c.stroke()
      c.fillStyle = col
      for (let i = -1; i <= 1; i++) c.fillRect(i * r * 0.6 - 0.7, -0.5, 1.4, 1.4)
      return
    }
    case 'barrel':
      c.rotate(e.x * 0.15)
      ball(c, s * 1.1, col)
      c.strokeStyle = t.edge
      c.lineWidth = 1
      c.beginPath()
      c.arc(0, 0, s * 0.65, 0, Math.PI * 2)
      c.stroke()
      return
    case 'hammer': {
      const r = s * 1.2
      if (!still) c.rotate(e.age * 0.25)
      c.fillStyle = '#7a5232'
      c.fillRect(-r * 0.15, -r * 0.6, r * 0.3, r * 1.8)
      poly(c, [-r, -r * 1.3, r, -r * 1.3, r, -r * 0.5, -r, -r * 0.5], col, t.edge)
      c.fillStyle = t.light
      c.fillRect(-r * 0.8, -r * 1.2, r * 1.6, r * 0.18)
      light(c, glow, 0, -r * 0.9, r * 2.5, col, 0.4)
      return
    }
    case 'coin': {
      const w = Math.abs(Math.cos(e.age * 0.2)) * 0.8 + 0.2
      c.fillStyle = '#b8860b'
      c.beginPath()
      c.ellipse(0, 0, s * w + 0.4, s * 1.1, 0, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = '#ffd54a'
      c.beginPath()
      c.ellipse(-0.2, -0.2, s * w * 0.8, s * 0.9, 0, 0, Math.PI * 2)
      c.fill()
      light(c, glow, 0, 0, s * 2.5, '#ffc83d', 0.3)
      return
    }
    case 'feather':
      c.rotate(heading + Math.sin(e.age * 0.15) * 0.4)
      c.fillStyle = t.light
      c.beginPath()
      c.ellipse(0, 0, s * 1.8, s * 0.6, 0, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = t.dark
      c.lineWidth = 0.6
      c.beginPath()
      c.moveTo(-s * 2, 0)
      c.lineTo(s * 1.8, 0)
      c.stroke()
      return
    case 'spike':
      c.rotate(heading)
      light(c, glow, -s, 0, s * 3, col, 0.6)
      poly(c, [s * 2.2, 0, -s * 1.4, -s * 0.7, -s * 0.8, 0, -s * 1.4, s * 0.7], t.light, t.dark)
      return
    case 'clover':
      c.rotate(e.age * 0.12)
      c.fillStyle = col
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2
        c.beginPath()
        c.arc(Math.cos(a) * s * 0.65, Math.sin(a) * s * 0.65, s * 0.62, 0, Math.PI * 2)
        c.fill()
      }
      c.fillStyle = t.light
      c.beginPath()
      c.arc(0, 0, s * 0.3, 0, Math.PI * 2)
      c.fill()
      return
    case 'ghost': {
      const r = s * 1.2
      light(c, glow, 0, 0, r * 3.5, col, 0.6)
      c.fillStyle = rgba(t.light, 0.85)
      c.beginPath()
      c.arc(0, -r * 0.2, r, Math.PI, 0)
      c.lineTo(r, r)
      c.lineTo(r * 0.3, r * 0.6)
      c.lineTo(-r * 0.3, r)
      c.lineTo(-r, r * 0.6)
      c.fill()
      c.fillStyle = '#14121c'
      c.fillRect(-r * 0.45, -r * 0.4, r * 0.25, r * 0.35)
      c.fillRect(r * 0.2, -r * 0.4, r * 0.25, r * 0.35)
      return
    }
    case 'anvil': {
      const r = s * 1.4
      poly(c, [-r * 1.3, -r, r, -r, r, -r * 0.4, r * 0.4, 0, r * 0.7, r, -r * 0.7, r, -r * 0.4, 0, -r * 0.7, -r * 0.4], '#4b5563', '#161a22')
      c.fillStyle = '#9ca3af'
      c.fillRect(-r * 1.2, -r, r * 2.2, r * 0.2)
      return
    }
    case 'crystal':
      light(c, glow, 0, 0, s * 3, col, 0.55)
      c.rotate(e.age * 0.1)
      poly(c, [0, -s * 1.6, s * 0.8, 0, 0, s * 1.6, -s * 0.8, 0], col, t.dark)
      poly(c, [0, -s * 1.6, s * 0.8, 0, 0, 0], t.light)
      return
    case 'fog': {
      // Size here is the cloud radius in world units.
      const R = e.size
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4 + time * 0.01
        const d = R * (0.2 + ((i * 0.37) % 0.6))
        const rr = R * (0.35 + ((i * 0.21) % 0.25)) + Math.sin(time * 0.05 + i) * 2
        c.fillStyle = rgba(i % 2 ? col : t.light, 0.16)
        c.beginPath()
        c.arc(Math.cos(a) * d, Math.sin(a) * d * 0.6 - R * 0.2, rr, 0, Math.PI * 2)
        c.fill()
      }
      return
    }
    case 'turret': {
      const r = s
      light(c, glow, 0, -r * 0.5, r * 2.6, col, 0.4)
      poly(c, [-r, r * 0.6, r, r * 0.6, r * 0.6, -r * 0.1, -r * 0.6, -r * 0.1], '#3a4150', '#151820')
      c.strokeStyle = '#1c2029'
      c.lineWidth = r * 0.3
      c.lineCap = 'round'
      const a = -Math.PI / 2 + Math.sin(time * 0.08) * 1.1
      c.beginPath()
      c.moveTo(0, -r * 0.4)
      c.lineTo(Math.cos(a) * r * 1.3, -r * 0.4 + Math.sin(a) * r * 1.3)
      c.stroke()
      c.save()
      c.translate(0, -r * 0.4)
      ball(c, r * 0.55, col)
      c.restore()
      return
    }
    case 'vortex': {
      const r = e.size
      c.globalCompositeOperation = 'lighter'
      glow(c, 0, 0, r * 2, col, 0.5)
      c.globalAlpha = 0.8
      c.strokeStyle = t.light
      c.lineWidth = 1.4
      for (let k = 0; k < 3; k++) {
        c.beginPath()
        for (let i = 0; i <= 16; i++) {
          const f = i / 16
          const a = time * 0.2 + k * 2.1 + f * 4
          const px = Math.cos(a) * r * f
          const py = Math.sin(a) * r * f
          if (i) c.lineTo(px, py)
          else c.moveTo(px, py)
        }
        c.stroke()
      }
      c.globalCompositeOperation = 'source-over'
      c.globalAlpha = 1
      return
    }
    default: {
      const never: never = shape
      void never
    }
  }
}
