import { Rng } from '../../shared/math'
import { mix, rgba, type Biome } from './biome'
import { paintBridge, paintGrove, paintSkyline } from './range-scenes'

const TAU = Math.PI * 2
/** Waterline of the lagoon on each ridge layer. */
export const LAGOON = [0, 262, 290, 322]

/** Paints a biome's distant landmark onto a ridge layer, in world units. */
export function paintLandmarks(c: CanvasRenderingContext2D, b: Biome, i: number, color: string, span: number, at: (x: number) => number, seed: number, L: number, x0 = 0, x1 = span) {
  const place = new Rng(seed)
  let rng = place
  const near = (spotsAt: number[], r: number) => {
    const out: [number, Rng][] = []
    for (const x of spotsAt) {
      const k = place.int(1 << 30)
      if (x + r > x0 && x - r < x1) out.push([x, new Rng(k)])
    }
    return out
  }
  const lm = b.landmark
  const lit = mix(color, b.glow, 0.3)
  const dark = mix(color, '#000000', 0.25)
  const poly = (pts: [number, number][], fill: string | CanvasGradient) => {
    c.beginPath()
    pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)))
    c.closePath()
    c.fillStyle = fill
    c.fill()
  }
  const rect = (x: number, y: number, w: number, h: number, fill: string) => {
    c.fillStyle = fill
    c.fillRect(x, y, w, h)
  }
  const glow = (x: number, y: number, r: number, col: string, a: number) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, rgba(col, a))
    g.addColorStop(1, rgba(col, 0))
    c.fillStyle = g
    c.fillRect(x - r, y - r, r * 2, r * 2)
  }
  // Keep a landmark inside the visible middle of the span.
  const mid = span / 2
  const spots = (gap: number) => {
    const out: number[] = []
    for (let x = mid + place.range(-0.3, 0.3) * gap; x < span + gap; x += gap * place.range(0.8, 1.2)) out.push(x)
    for (let x = out[0] - gap; x > -gap; x -= gap * place.range(0.8, 1.2)) out.push(x)
    return out
  }
  const base = (x: number, w: number) => Math.max(at(x - w / 2), at(x), at(x + w / 2)) + 8

  /** Flat water from a waterline down, with a scatter of glints. */
  const water = (y: number, topC: string, midC: string, footC: string) => {
    const g = c.createLinearGradient(0, y, 0, y + 140)
    if (i > 1) {
      const f = c.createLinearGradient(0, y - 10, 0, y + 1)
      f.addColorStop(0, rgba(topC, 0))
      f.addColorStop(1, rgba(topC, 1))
      c.fillStyle = f
      c.fillRect(x0, y - 10, x1 - x0, 11)
    }
    g.addColorStop(0, topC)
    g.addColorStop(0.5, midC)
    g.addColorStop(1, footC)
    c.fillStyle = g
    c.fillRect(x0, y, x1 - x0, 462 - y)
    c.fillStyle = 'rgba(255,255,255,0.55)'
    c.beginPath()
    for (let k = 0; k < 500; k++) {
      const sy = y + rng.next() ** 2 * 70
      const sx = rng.range(0, span)
      const sw = rng.range(4, 18)
      if (sx > x0 - 20 && sx < x1) c.rect(sx, sy, sw, 0.8)
    }
    c.fill()
    if (i === 1) rect(x0, y, x1 - x0, 1.5, 'rgba(255,255,255,0.3)')
  }
  const pal = { dark, body: color, lit, foot: mix(color, b.haze, 0.5) }
  if (b.sea && i >= 1) {
    const [topC, midC, footC] = b.sea === 'polar' ? ['#9cc8e2', '#2a7fae', '#2f6796'] : b.sea === 'pacific' ? ['#e8c4a0', '#1c86c2', '#2474b4'] : ['#ecd4c0', '#4c8ea6', '#5c90a6']
    water(LAGOON[i] + (b.sea === 'bay' && i === 1 ? -44 : 26), topC, midC, footC)
  }

  switch (lm) {
    case 'none':
      return
    case 'bridge':
      if (i === 1) paintBridge(c, b, pal, mid + (seed % 2 ? 150 : -150), LAGOON[1] - 40, L, 1, seed)
      else if (i === 0) paintSkyline(c, b, pal, mid + (seed % 2 ? -230 : 230), base(mid, 200) + 10, at, L, x0, x1, 1, seed)
      return
    case 'grove':
      if (i > 0) paintGrove(c, b, i, pal, at, seed, L, x0, x1)
      return
    case 'volcano':
      if (i !== 0) {
        if (b.emit > 0.5 && (i === 2 || i === 3)) {
          c.strokeStyle = rgba('#ff8a3a', 0.55)
          c.lineWidth = 1.6
          for (const [x, own] of near(spots(160), 60)) {
            rng = own
            const y = at(x) + 2
            c.beginPath()
            c.moveTo(x, y)
            let px = x
            for (let k = 1; k < 8; k++) {
              px += rng.range(-4, 4)
              c.lineTo(px, y + k * 6)
            }
            c.stroke()
          }
        }
        return
      }
      for (const [x, own] of near(spots(900), 300)) {
        rng = own
        const y = Math.max(base(x, 200), 290)
        const top = y - 180
        if (b.emit > 0.5) glow(x, top, 120, '#ff7a2a', 0.6)
        const g = c.createLinearGradient(0, top, 0, y + 120)
        g.addColorStop(0, dark)
        g.addColorStop(1, mix(color, b.haze, 0.5))
        poly([[x - 260, y + 140], [x - 150, y + 20], [x - 60, top + 50], [x - 34, top], [x + 34, top], [x + 60, top + 50], [x + 150, y + 20], [x + 260, y + 140]], g)
        poly([[x + L * 34, top], [x + L * 60, top + 50], [x + L * 150, y + 20], [x + L * 90, y + 30], [x + L * 20, top + 40]], rgba(b.glow, 0.18))
        if (b.emit <= 0.5) continue
        rect(x - 30, top - 1, 60, 3, '#ffc060')
        c.strokeStyle = '#ff9a40'
        c.lineWidth = 3
        c.lineCap = 'round'
        for (const o of [-18, 6, 22]) {
          c.beginPath()
          c.moveTo(x + o, top)
          let px = x + o
          for (let k = 1; k < 10; k++) {
            px += o * 0.4 + rng.range(-3, 3)
            c.lineTo(px, top + k * 13)
          }
          c.stroke()
        }
        // Smoke plume.
        for (let k = 0; k < 14; k++) {
          const t = k / 13
          glow(x - L * t * 60 + Math.sin(k) * 8, top - 8 - t * 50, 14 + t * 20, '#3a1a1c', 0.5 * (1 - t * 0.7))
        }
      }
      return
    case 'lagoon':
      if (i >= 1) water(LAGOON[i], i === 1 ? '#5ad2e2' : i === 2 ? '#3cccd4' : '#44e0d0', i === 1 ? '#1a90c0' : '#18b0c0', '#6ae8e0')
      return
    case 'pagoda':
      if (i < 1 || i > 2) return
      for (const [x, own] of near(spots(i === 1 ? 700 : 1100), 80)) {
        rng = own
        const y = base(x, 40)
        let w = i === 1 ? 26 : 32
        let yy = y
        const body = mix(color, '#5a3a48', 0.45)
        for (let k = 0; k < 5; k++) {
          rect(x - w * 0.6, yy - 16, w * 1.2, 16, body)
          rect(x + (L < 0 ? -w * 0.6 : w * 0.3), yy - 16, w * 0.3, 16, rgba(b.glow, 0.25))
          poly([[x - w * 1.2, yy - 14], [x - w * 0.5, yy - 24], [x + w * 0.5, yy - 24], [x + w * 1.2, yy - 14], [x + w * 0.8, yy - 17], [x - w * 0.8, yy - 17]], dark)
          yy -= 22
          w *= 0.84
        }
        rect(x - 1.2, yy - 26, 2.4, 28, dark)
      }
      return
    case 'ruins':
      if (i < 1) return
      for (const [x, own] of near(spots(i === 3 ? 520 : 380), 200)) {
        rng = own
        const s = 0.6 + i * 0.3
        const y = base(x, 120 * s)
        const n = 3 + rng.int(5)
        const body = mix(color, b.glow, 0.12)
        for (let k = 0; k < n; k++) {
          const cx = x + (k - n / 2) * 20 * s
          const h = (rng.next() < 0.3 ? rng.range(20, 50) : 70) * s
          rect(cx - 4 * s, y - h, 8 * s, h + 30, body)
          rect(cx + (L < 0 ? -4 * s : 1.5 * s), y - h, 2.5 * s, h, lit)
          rect(cx - 6 * s, y - h - 4 * s, 12 * s, 4 * s, body)
        }
        const left = x - (n / 2) * 20 * s - 8 * s
        rect(left, y - 82 * s, n * 13 * s, 10 * s, body)
        poly([[left, y - 82 * s], [left + n * 13 * s, y - 82 * s], [left + n * 6.5 * s, y - 98 * s]], mix(body, b.glow, 0.1))
      }
      return
    case 'spires':
      for (const [x, own] of near(spots(120 + i * 40), 60)) {
        rng = own
        const y = base(x, 20) + 10
        const h = rng.range(50, 140) * (1.3 - i * 0.15)
        const w = rng.range(6, 14)
        poly([[x - w, y], [x - w * 0.3, y - h * 0.7], [x + 2, y - h], [x + w * 0.4, y - h * 0.6], [x + w, y]], mix(color, '#10082a', 0.3))
        const col = rng.next() < 0.6 ? '#40ffe0' : '#c070ff'
        c.strokeStyle = rgba(col, 0.35 + i * 0.12)
        c.lineWidth = 1.2
        c.beginPath()
        c.moveTo(x, y)
        c.lineTo(x + 1.5, y - h * 0.95)
        c.stroke()
        glow(x + 2, y - h, 10 + i * 3, col, 0.5 + i * 0.1)
      }
      return
    case 'glacier':
      if (i !== 2) return
      for (const [x, own] of near(spots(700), 260)) {
        rng = own
        const y = base(x, 200) + 20
        const top = y - 70
        const pts: [number, number][] = [[x - 200, y + 40], [x - 190, y]]
        for (let k = -170; k <= 170; k += 20) pts.push([x + k, top + Math.abs(k) * 0.12 + rng.range(-6, 6)])
        c.beginPath()
        c.moveTo(pts[0][0], pts[0][1])
        for (const [px, py] of pts) c.lineTo(px, py)
        c.lineTo(x + 190, y)
        c.lineTo(x + 200, y + 40)
        c.closePath()
        const g = c.createLinearGradient(0, top, 0, y + 40)
        g.addColorStop(0, '#c4f0f6')
        g.addColorStop(0.3, mix('#7ccde0', color, 0.3))
        g.addColorStop(1, mix(color, b.haze, 0.4))
        c.fillStyle = g
        c.fill()
        c.save()
        c.clip()
        for (let k = -180; k < 180; k += rng.range(14, 34)) {
          const w = rng.range(3, 10)
          poly([[x + k, top - 10], [x + k + w, top - 10], [x + k + w * 0.4, y + 40]], rgba(rng.next() < 0.5 ? '#ffffff' : '#3a80a8', 0.22))
        }
        c.restore()
      }
      return
    case 'butte':
      if (i !== 1 && i !== 2) return
      for (const [x, own] of near(spots(650), 120)) {
        rng = own
        const y = base(x, 60) + 10
        for (let k = 0; k < 3; k++) {
          const bx = x + k * 26
          const h = rng.range(50, 110) - k * 18
          poly([[bx - 12, y], [bx - 7, y - h + 6], [bx - 4, y - h], [bx + 6, y - h + 2], [bx + 9, y - h * 0.4], [bx + 16, y]], mix(color, dark, 0.3))
          poly([[bx + L * 6, y - h + 1], [bx + L * 12, y], [bx + L * 2, y], [bx, y - h + 4]], rgba(b.glow, 0.2))
        }
      }
      return
    case 'windmill':
      if (i !== 2) return
      for (const [x, own] of near(spots(900), 300)) {
        rng = own
        const y = base(x, 20)
        poly([[x - 10, y + 6], [x - 6, y - 40], [x + 6, y - 40], [x + 10, y + 6]], mix(color, '#fff0d0', 0.3))
        poly([[x - 9, y - 40], [x, y - 52], [x + 9, y - 40]], dark)
        c.strokeStyle = dark
        c.lineWidth = 2.4
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * TAU + 0.4
          c.beginPath()
          c.moveTo(x, y - 38)
          c.lineTo(x + Math.cos(a) * 28, y - 38 + Math.sin(a) * 28)
          c.stroke()
        }
      }
      return
    default: {
      const never: never = lm
      return never
    }
  }
}
