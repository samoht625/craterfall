import type { Rng } from '../../shared/math'
import { canvas, mix, rgb, rgba, type Biome, type PropKind, type RGB } from './biome'

export const PROP_W = 64
export const PROP_H = 80
const TAU = Math.PI * 2
const toHex = (c: RGB) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')

/** Props that stay rigid in the wind. */
const RIGID = new Set<PropKind>(['rock', 'cactus', 'agave', 'crystal', 'shard', 'obsidian', 'vent', 'charred', 'coral', 'lantern', 'pillar', 'arch', 'urn', 'mushroom'])
export const isRigid = (k: PropKind) => RIGID.has(k)

/** A scenery sprite that stands on the terrain line at (PROP_W / 2, PROP_H - 2). */
export function propSprite(b: Biome, kind: PropKind, L: number, rng: Rng): HTMLCanvasElement {
  const S = 3.5
  const [cv, g] = canvas(PROP_W * S, PROP_H * S)
  g.scale(S, S)
  g.translate(PROP_W / 2, PROP_H - 2)
  g.lineCap = 'round'
  g.lineJoin = 'round'
  const night = b.moon
  const lit = (h: string) => mix(h, b.glow, 0.34)
  const dim = (h: string) => mix(h, toHex(b.deep), 0.45)
  const stone = toHex(night ? [b.stone[0] * 0.62, b.stone[1] * 0.68, b.stone[2] * 0.8] : b.stone)
  const fleck = toHex(b.fleck)
  const trunk = mix(toHex(b.deep), '#6a4430', 0.5)
  const [f1, f2] = b.foliage

  const poly = (pts: number[][], fill: string | CanvasGradient) => {
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.closePath()
    g.fillStyle = fill
    g.fill()
  }
  const dot = (x: number, y: number, r: number, fill: string | CanvasGradient) => {
    g.beginPath()
    g.arc(x, y, r, 0, TAU)
    g.fillStyle = fill
    g.fill()
  }
  const line = (pts: number[][], w: number, col: string) => {
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.lineWidth = w
    g.strokeStyle = col
    g.stroke()
  }
  const grad = (x0: number, y0: number, x1: number, y1: number, col: string) => {
    const gr = g.createLinearGradient(x0, y0, x1, y1)
    gr.addColorStop(0, lit(col))
    gr.addColorStop(0.5, col)
    gr.addColorStop(1, dim(col))
    return gr
  }
  const halo = (x: number, y: number, r: number, col: string, a = 0.5) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r)
    gr.addColorStop(0, rgba(col, a))
    gr.addColorStop(0.4, rgba(col, a * 0.35))
    gr.addColorStop(1, rgba(col, 0))
    g.fillStyle = gr
    g.fillRect(x - r, y - r, r * 2, r * 2)
  }
  const blob = (x: number, y: number, r: number, col: string) => {
    const gr = g.createRadialGradient(x + L * r * 0.4, y - r * 0.45, r * 0.05, x, y, r * 1.05)
    gr.addColorStop(0, lit(col))
    gr.addColorStop(0.55, col)
    gr.addColorStop(1, dim(col))
    dot(x, y, r, gr)
  }
  /** A cluster of leaf clumps with a crisp lit edge. */
  const canopy = (x: number, y: number, r: number, col: string, alt = col) => {
    const clumps: [number, number, number][] = []
    for (let k = 0; k < 14; k++) {
      const a = rng.range(0, TAU)
      const d = Math.sqrt(rng.next()) * r * 0.7
      clumps.push([x + Math.cos(a) * d * 1.15, y + Math.sin(a) * d * 0.8, r * rng.range(0.28, 0.42)])
    }
    for (const [cx, cy, cr] of clumps) dot(cx - L * 0.8, cy + 1.4, cr, dim(col))
    clumps.sort((p, q) => q[1] - p[1])
    for (const [cx, cy, cr] of clumps) blob(cx, cy, cr, rng.next() < 0.4 ? alt : col)
    for (let k = 0; k < 18; k++) {
      const a = rng.range(-Math.PI, 0)
      const d = r * rng.range(0.3, 0.95)
      dot(x + Math.cos(a) * d + L * r * 0.15, y + Math.sin(a) * d * 0.75, rng.range(0.5, 1.1), rgba(lit(alt), 0.8))
    }
  }
  const branch = (x: number, y: number, a: number, len: number, w: number, depth: number, col: string) => {
    const ex = x + Math.cos(a) * len
    const ey = y + Math.sin(a) * len
    line([[x, y], [(x + ex) / 2 + rng.range(-1, 1), (y + ey) / 2], [ex, ey]], w, col)
    if (depth > 0) {
      branch(ex, ey, a - rng.range(0.3, 0.7), len * 0.7, w * 0.65, depth - 1, col)
      branch(ex, ey, a + rng.range(0.3, 0.7), len * 0.68, w * 0.65, depth - 1, col)
    }
  }
  const tree = (col: string, alt: string, h: number, r: number) => {
    poly([[-3, 3], [-1.6, -h], [1.6, -h], [3, 3]], grad(L * 3, -h / 2, -L * 3, -h / 2, trunk))
    branch(0, -h * 0.7, -2.2, r * 0.6, 1.8, 1, trunk)
    branch(0, -h * 0.8, -0.95, r * 0.6, 1.8, 1, trunk)
    canopy(0, -h - r * 0.55, r, col, alt)
  }
  const spike = (x: number, y: number, len: number, w: number, a: number, col: string, glow = 0) => {
    g.save()
    g.translate(x, y)
    g.rotate(a)
    const tip = -len
    const sh = -len * 0.72
    poly([[-w, 3], [-w, sh], [0, tip], [0, 3]], mix(col, toHex(b.deep), L > 0 ? 0.45 : 0.05))
    poly([[0, 3], [0, tip], [w, sh], [w, 3]], mix(col, toHex(b.deep), L > 0 ? 0.05 : 0.45))
    line([[L * w * 0.95, sh], [0, tip]], 0.7, mix(col, '#ffffff', 0.6))
    line([[0, 0], [0, tip]], 0.4, rgba('#ffffff', 0.35))
    if (glow) halo(0, -len * 0.5, len * 0.6, col, glow)
    g.restore()
  }
  const rock = (w: number, h: number, col = stone) => {
    const pts = [[-w, 3], [-w * 0.9, -h * 0.45], [-w * 0.4, -h * 0.95], [w * 0.25, -h], [w * 0.8, -h * 0.6], [w, 3]]
    poly(pts, grad(L * w, -h, -L * w, 0, col))
    poly([[L * w * 0.2, -h * 0.98], [L * w * 0.8, -h * 0.6], [L * w * 0.4, -h * 0.3], [-L * w * 0.1, -h * 0.6]], rgba(b.glow, 0.25))
    line([[-L * w * 0.1, -h * 0.6], [-L * w * 0.3, 0]], 0.6, rgba(dim(col), 0.6))
    if (b.dressing !== 'sand' && b.dressing !== 'rock') {
      g.beginPath()
      g.moveTo(-w * 0.5, -h * 0.8)
      g.quadraticCurveTo(0, -h * 1.25, w * 0.5, -h * 0.85)
      g.quadraticCurveTo(w * 0.1, -h * 0.6, 0, -h * 0.75)
      g.quadraticCurveTo(-w * 0.25, -h * 0.62, -w * 0.5, -h * 0.8)
      g.fillStyle = rgb(b.crust)
      g.fill()
    }
  }
  const column = (x: number, w: number, h: number, col: string) => {
    const gr = g.createLinearGradient(x + L * w, 0, x - L * w, 0)
    gr.addColorStop(0, lit(col))
    gr.addColorStop(0.45, col)
    gr.addColorStop(1, dim(col))
    g.fillStyle = gr
    g.fillRect(x - w, -h, w * 2, h + 3)
    for (let k = -1; k <= 1; k++) line([[x + k * w * 0.5, -h + 2], [x + k * w * 0.5, -2]], 0.4, rgba(dim(col), 0.5))
    g.fillStyle = gr
    g.fillRect(x - w * 1.4, -2.5, w * 2.8, 5)
  }

  switch (kind) {
    case 'pine':
    case 'snowpine': {
      const h = rng.range(30, 48)
      const pine = b.id === 'autumn' ? '#3e5a32' : f1
      g.fillStyle = trunk
      g.fillRect(-1.4, -7, 2.8, 10)
      const tiers = 6
      for (let t = 0; t < tiers; t++) {
        const y0 = -5 - (t * h) / (tiers + 1.2)
        const w = (h * 0.28) * (1 - t / (tiers + 1))
        const top = y0 - h * 0.3
        for (const sx of [-L, L]) {
          g.beginPath()
          g.moveTo(0, top)
          g.quadraticCurveTo(sx * w * 0.45, top + (y0 - top) * 0.65, sx * w, y0)
          g.lineTo(sx * w * 0.6, y0 - 1)
          g.lineTo(sx * w * 0.4, y0 + 1)
          g.lineTo(0, y0 - 0.4)
          g.closePath()
          g.fillStyle = sx === L ? mix(pine, b.glow, 0.22) : dim(pine)
          g.fill()
        }
        if (kind === 'snowpine') {
          const sy = top + (y0 - top) * 0.55
          g.beginPath()
          g.moveTo(0, top)
          g.quadraticCurveTo(w * 0.25, top + 2, w * 0.6, sy)
          g.quadraticCurveTo(0, sy - 1, -w * 0.5, sy)
          g.quadraticCurveTo(-w * 0.2, top + 2, 0, top)
          g.fillStyle = 'rgba(248,252,255,0.95)'
          g.fill()
        }
      }
      break
    }
    case 'oak':
      tree(mix(f1, f2, 0.45), f2, rng.range(14, 20), rng.range(12, 15))
      break
    case 'cherry': {
      tree(f1, f2, rng.range(14, 20), rng.range(13, 16))
      for (let k = 0; k < 20; k++) dot(rng.range(-15, 15), rng.range(-42, -16), rng.range(0.5, 1), '#fff0f6')
      break
    }
    case 'maple': {
      const red = rng.next() < 0.5
      tree(red ? f1 : f2, red ? f2 : '#f0b040', rng.range(13, 20), rng.range(12, 16))
      break
    }
    case 'bush': {
      const c = toHex(night ? b.crustDark : b.crust)
      const col = b.id === 'autumn' ? '#b4562a' : b.id === 'sakura' ? c : mix(c, f1, 0.4)
      canopy(0, -6, rng.range(7, 9), col, b.id === 'sakura' ? f2 : lit(col))
      break
    }
    case 'flowers':
      for (let k = 0; k < 9; k++) {
        const x = rng.range(-10, 10)
        const h = rng.range(5, 12)
        line([[x, 2], [x + rng.range(-1.5, 1.5), -h]], 0.7, toHex(b.crustDark))
        const col = b.flowers[k % 3]
        for (let p = 0; p < 5; p++) dot(x + Math.cos((p / 5) * TAU) * 1.1, -h + Math.sin((p / 5) * TAU) * 1.1, 0.9, col)
        dot(x, -h, 0.7, '#f0a020')
      }
      break
    case 'rock':
      rock(rng.range(6, 10), rng.range(6, 11))
      break
    case 'cactus': {
      const h = rng.range(20, 32)
      const arm = (pts: number[][], w: number) => {
        line(pts, w, dim(f1))
        line(pts.map(([x, y]) => [x + L * 0.5, y]), w * 0.7, f1)
        line(pts.map(([x, y]) => [x + L * w * 0.28, y]), w * 0.2, lit(f1))
      }
      arm([[0, -h * 0.42], [-7, -h * 0.42], [-7, -h * 0.78]], 3.8)
      if (rng.next() < 0.7) arm([[0, -h * 0.55], [6, -h * 0.55], [6, -h * 0.88]], 3.4)
      arm([[0, 2], [0, -h]], 5.4)
      dot(0, -h - 2.4, 1.3, '#ff7a8a')
      break
    }
    case 'agave':
      for (let k = -4; k <= 4; k++) {
        const a = -Math.PI / 2 + k * 0.28
        const len = 11 - Math.abs(k) * 0.9
        poly([[k * 0.4 - 1.4, 2], [Math.cos(a) * len, Math.sin(a) * len - 1], [k * 0.4 + 1.4, 2]], k * L > 0 ? lit(f2) : mix(f1, f2, 0.5))
      }
      break
    case 'crystal': {
      halo(0, -8, 18, fleck, 0.35)
      spike(-4, 0, rng.range(8, 12), 2.2, -0.4, fleck, 0.2)
      spike(4, 0, rng.range(7, 11), 2, 0.45, fleck, 0.2)
      spike(0, 0, rng.range(14, 20), 3, 0.05, fleck, 0.25)
      break
    }
    case 'shard': {
      const c = mix('#8fd8ec', fleck, 0.3)
      spike(-5, 0, rng.range(10, 15), 3.4, -0.35, mix(c, '#4a90b8', 0.3))
      spike(4, 0, rng.range(8, 13), 3, 0.4, c)
      spike(0, 0, rng.range(18, 26), 4.4, -0.05, c)
      break
    }
    case 'obsidian':
      spike(-5, 0, rng.range(10, 14), 3.2, -0.4, f1)
      spike(5, 0, rng.range(8, 12), 2.8, 0.35, f1)
      spike(0, 0, rng.range(18, 26), 4.6, 0.08, '#2c2434')
      line([[-1, -2], [1, -8], [-0.5, -13]], 0.8, fleck)
      halo(0, -6, 10, fleck, 0.25)
      break
    case 'vent':
      rock(9, 7, '#3a3036')
      halo(0, -7, 14, fleck, 0.6)
      g.beginPath()
      g.ellipse(0, -6.6, 4, 1.4, 0, 0, TAU)
      g.fillStyle = '#ffd070'
      g.fill()
      line([[-2, -6], [-4, -2], [-3, 1]], 0.8, fleck)
      break
    case 'charred':
      branch(0, 3, -Math.PI / 2 + rng.range(-0.15, 0.15), rng.range(12, 16), 3, 3, '#1e1418')
      line([[L * 1.2, 0], [L * 1, -10]], 0.7, rgba(fleck, 0.7))
      break
    case 'palm': {
      const h = rng.range(34, 48)
      const bend = rng.range(-9, 9)
      const tx = bend
      g.beginPath()
      g.moveTo(-2.4, 3)
      g.quadraticCurveTo(0, -h * 0.6, tx - 1.2, -h)
      g.lineTo(tx + 1.2, -h)
      g.quadraticCurveTo(3, -h * 0.6, 2.4, 3)
      g.closePath()
      g.fillStyle = grad(L * 4, -h / 2, -L * 4, -h / 2, '#9a7050')
      g.fill()
      for (let k = 1; k < 9; k++) {
        const t = k / 9
        const x = 2 * (1 - t) * t * 1 + t * t * tx
        line([[x - 1.5, -h * t], [x + 1.7, -h * t]], 0.6, 'rgba(70,44,30,0.5)')
      }
      for (let k = 0; k < 8; k++) {
        const a = -Math.PI + (k / 7) * Math.PI + rng.range(-0.12, 0.12)
        const len = rng.range(15, 20)
        const ex = tx + Math.cos(a) * len
        const ey = -h + Math.sin(a) * len * 0.5 + 7
        const mx = tx + Math.cos(a) * len * 0.55
        const my = -h - 8 + Math.sin(a) * 4
        const col = Math.cos(a) * L > 0 ? f2 : f1
        g.beginPath()
        g.moveTo(tx, -h)
        g.quadraticCurveTo(mx, my - 3, ex, ey)
        g.quadraticCurveTo(mx, my + 4, tx, -h + 1)
        g.fillStyle = k % 2 ? col : mix(col, f1, 0.5)
        g.fill()
        line([[tx, -h], [mx, my], [ex, ey]], 0.5, rgba('#e8ffc0', 0.4))
      }
      dot(tx - 1.5, -h + 1.5, 1.5, '#6a4424')
      dot(tx + 1.6, -h + 2, 1.5, '#7a5030')
      break
    }
    case 'fern':
      for (let k = 0; k < 7; k++) {
        const a = -Math.PI + 0.3 + (k / 6) * (Math.PI - 0.6)
        const ex = Math.cos(a) * 12
        const ey = Math.sin(a) * 11 - 1
        g.beginPath()
        g.moveTo(0, 1)
        g.quadraticCurveTo(ex * 0.4, ey - 4, ex, ey)
        g.quadraticCurveTo(ex * 0.6, ey * 0.5 + 2, 0, 1)
        g.fillStyle = k % 2 ? f2 : f1
        g.fill()
      }
      dot(L * 3, -7, 1.6, '#ff6a7a')
      dot(-L * 4, -5, 1.3, '#ffd040')
      break
    case 'coral':
      branch(-2, 2, -1.9, 6, 2.2, 2, '#ff7a7a')
      branch(2, 2, -1.2, 5, 2, 2, '#ffb070')
      blob(6, -2, 3.4, '#f4a0c0')
      break
    case 'lantern': {
      const c = '#9a9aa4'
      column(0, 1.8, 8, c)
      g.fillStyle = c
      g.fillRect(-5, -9.5, 10, 1.8)
      g.fillRect(-3.6, -15, 7.2, 5.5)
      halo(0, -12, 9, '#ffcf80', 0.5)
      g.fillStyle = '#ffe0a0'
      g.fillRect(-1.6, -13.8, 3.2, 3)
      g.beginPath()
      g.moveTo(-8, -15)
      g.quadraticCurveTo(0, -17, 0, -21)
      g.quadraticCurveTo(0, -17, 8, -15)
      g.closePath()
      g.fillStyle = grad(L * 6, -18, -L * 6, -15, c)
      g.fill()
      dot(0, -21.5, 1.2, c)
      break
    }
    case 'pillar': {
      const h = rng.range(20, 40)
      column(0, 4, h, stone)
      if (rng.next() < 0.5) {
        g.fillStyle = lit(stone)
        g.fillRect(-6.5, -h - 3, 13, 3.4)
      } else poly([[-4, -h], [4, -h], [4, -h - rng.range(1, 6)], [0, -h - 2]], stone)
      line([[-2, -h * 0.7], [1, -h * 0.5], [-1, -h * 0.35]], 0.6, dim(stone))
      for (let k = 0; k < 6; k++) dot(-L * rng.range(1, 4.5), -rng.range(0, h * 0.5), rng.range(1, 2), toHex(b.crustDark))
      break
    }
    case 'arch': {
      const h = 24
      column(-12, 3.2, h, stone)
      column(12, 3.2, h, stone)
      g.beginPath()
      g.arc(0, -h, 15.2, Math.PI, 0)
      g.lineTo(8.8, -h)
      g.arc(0, -h, 8.8, 0, Math.PI, true)
      g.closePath()
      g.fillStyle = grad(L * 12, -h - 14, -L * 12, -h, stone)
      g.fill()
      for (let k = 1; k < 6; k++) {
        const a = Math.PI + (k / 6) * Math.PI
        line([[Math.cos(a) * 8.8, -h + Math.sin(a) * 8.8], [Math.cos(a) * 15.2, -h + Math.sin(a) * 15.2]], 0.5, dim(stone))
      }
      break
    }
    case 'urn':
      g.beginPath()
      g.moveTo(-3, 2)
      g.quadraticCurveTo(-9, -8, -2.5, -13)
      g.lineTo(-3.5, -16)
      g.lineTo(3.5, -16)
      g.lineTo(2.5, -13)
      g.quadraticCurveTo(9, -8, 3, 2)
      g.closePath()
      g.fillStyle = grad(L * 6, -10, -L * 6, -4, stone)
      g.fill()
      line([[-5.5, -8], [5.5, -8]], 0.6, dim(stone))
      break
    case 'glowplant': {
      const h = rng.range(16, 28)
      for (let k = -1; k <= 1; k++) {
        const x = k * 5
        const y = -h * (k ? 0.7 : 1)
        const col = k === 1 ? f2 : f1
        g.beginPath()
        g.moveTo(k * 1.5, 2)
        g.quadraticCurveTo(k * -3, y * 0.5, x, y)
        g.lineWidth = 1.4
        g.strokeStyle = '#2a6a8a'
        g.stroke()
        halo(x, y, 9, col, 0.55)
        dot(x, y, 2.4, col)
        dot(x, y, 1.1, '#ffffff')
      }
      break
    }
    case 'mushroom':
      for (const [x, h, r, col] of [[-5, 9, 4.5, f2], [1, 16, 7, f1], [6, 7, 3.5, f1]] as [number, number, number, string][]) {
        const hh = h * rng.range(0.8, 1.2)
        line([[x, 2], [x * 1.1, -hh]], r * 0.4, '#c8c0f0')
        halo(x * 1.1, -hh, r * 2, col, 0.5)
        g.beginPath()
        g.ellipse(x * 1.1, -hh, r, r * 0.75, 0, Math.PI, 0)
        g.closePath()
        g.fillStyle = mix(col, '#3a1a70', 0.3)
        g.fill()
        line([[x * 1.1 - r * 0.85, -hh], [x * 1.1 + r * 0.85, -hh]], 1, mix(col, '#ffffff', 0.5))
        dot(x * 1.1 + r * 0.3, -hh - r * 0.35, 0.7, '#ffffff')
        dot(x * 1.1 - r * 0.35, -hh - r * 0.25, 0.6, '#ffffff')
      }
      break
    case 'tendril':
      for (let k = -2; k <= 2; k++) {
        const h = rng.range(12, 24)
        g.beginPath()
        g.moveTo(k * 1.5, 2)
        g.bezierCurveTo(k * 6, -h * 0.4, k * -1, -h * 0.7, k * 4 + 1, -h)
        g.lineWidth = 1.6
        g.strokeStyle = k % 2 ? '#8a50e0' : '#2ac8c0'
        g.stroke()
        halo(k * 4 + 1, -h, 5, f1, 0.6)
        dot(k * 4 + 1, -h, 1.2, '#e0fff8')
      }
      break
    default: {
      const never: never = kind
      return never
    }
  }
  return cv
}
