import { rgba } from './biome'
import { Look, rgbOf, type GpuFx } from './gpu-fx'

type Ctx = CanvasRenderingContext2D

/** World transform of the frame, for cheap rotated sprite draws. */
export class Xform {
  s = 1
  x = 0
  y = 0
  private turned = false
  /** Takes the sprites instead of the canvas while set. */
  gpu: GpuFx | null = null

  read(c: Ctx) {
    const m = c.getTransform()
    this.s = m.a
    this.x = m.e
    this.y = m.f
    this.turned = false
  }

  /** Draws `img` in a frame rotated by `a` around (x, y); the rect is in that frame. */
  draw(c: Ctx, img: CanvasImageSource, x: number, y: number, a: number, rx: number, ry: number, w: number, h: number) {
    if (this.gpu?.image(img, x, y, a, rx, ry, w, h, c.globalAlpha)) return
    const co = Math.cos(a) * this.s
    const si = Math.sin(a) * this.s
    c.setTransform(co, si, -si, co, this.x + x * this.s, this.y + y * this.s)
    c.drawImage(img, rx, ry, w, h)
    this.turned = true
  }

  spin(c: Ctx, img: CanvasImageSource, x: number, y: number, a: number, r: number) {
    this.draw(c, img, x, y, a, -r, -r, r * 2, r * 2)
  }

  reset(c: Ctx) {
    if (!this.turned) return
    c.setTransform(this.s, 0, 0, this.s, this.x, this.y)
    this.turned = false
  }
}

export const easeOut = (t: number) => 1 - (1 - t) ** 3

// ---------- batched strokes and fills ----------

const LEVELS = [0.3, 0.6, 0.95]

/** Collects many small strokes or quads into a handful of paths. */
export class Batch {
  private groups = new Map<string, { color: string; level: number; width: number; path: Path2D }>()
  /** Takes the strokes instead of the canvas while set. */
  gpu: GpuFx | null = null

  private group(color: string, a: number, width: number) {
    const level = a < 0.4 ? 0 : a < 0.75 ? 1 : 2
    const key = `${color}|${level}|${width}`
    let g = this.groups.get(key)
    if (!g) this.groups.set(key, (g = { color, level, width, path: new Path2D() }))
    return g.path
  }

  line(color: string, a: number, width: number, x0: number, y0: number, x1: number, y1: number) {
    if (a <= 0.05) return
    if (this.gpu) {
      if (this.gpu.additive) this.gpu.streak(x0, y0, x1 - x0, y1 - y0, width * 1.6, rgbOf(color), Math.min(1, a), 1.8)
      else this.gpu.line(x0, y0, x1, y1, width, rgbOf(color), a)
      return
    }
    const p = this.group(color, a, width)
    p.moveTo(x0, y0)
    p.lineTo(x1, y1)
  }

  rect(color: string, a: number, x: number, y: number, w: number, h: number) {
    if (a <= 0.05) return
    if (this.gpu) return this.gpu.shape(Look.Chip, x + w / 2, y + h / 2, w * 0.65, h * 0.65, x * 0.3, rgbOf(color), Math.min(1, a))
    this.group(color, a, 0).rect(x, y, w, h)
  }

  /** Tapered spike from a wide head to a point. */
  spike(color: string, a: number, x0: number, y0: number, x1: number, y1: number, w: number) {
    if (a <= 0.05) return
    const dx = x1 - x0
    const dy = y1 - y0
    const l = Math.hypot(dx, dy) || 1
    const nx = (-dy / l) * w
    const ny = (dx / l) * w
    const p = this.group(color, a, 0)
    p.moveTo(x0 + nx, y0 + ny)
    p.lineTo(x1, y1)
    p.lineTo(x0 - nx, y0 - ny)
    p.lineTo(x0 - (dx / l) * w, y0 - (dy / l) * w)
    p.closePath()
  }

  flush(c: Ctx) {
    for (const g of this.groups.values()) {
      c.globalAlpha = LEVELS[g.level]
      if (g.width) {
        c.strokeStyle = g.color
        c.lineWidth = g.width
        c.stroke(g.path)
      } else {
        c.fillStyle = g.color
        c.fill(g.path)
      }
    }
    this.groups.clear()
  }
}

// ---------- ribbons ----------

const side = new Float32Array(512)
const pts = new Float32Array(512)

/** Thins a polyline into `pts`, dropping repeats. Returns the point count. */
function resample(tr: ArrayLike<number>, max: number) {
  const n = tr.length >> 1
  const stride = Math.max(1, Math.ceil(n / max))
  let m = 0
  for (let i = (n - 1) % stride; i < n; i += stride) {
    const x = tr[i * 2]
    const y = tr[i * 2 + 1]
    if (m && Math.abs(x - pts[m * 2 - 2]) + Math.abs(y - pts[m * 2 - 1]) < 0.4) {
      if (i === n - 1) {
        pts[m * 2 - 2] = x
        pts[m * 2 - 1] = y
      }
      continue
    }
    if (m >= 250) break
    pts[m * 2] = x
    pts[m * 2 + 1] = y
    m++
  }
  return m
}

/**
 * Adds a tapered ribbon along a polyline to the current path.
 * `w0` is the half width at the tail (first point), `w1` at the head.
 */
export function ribbon(c: Ctx, tr: ArrayLike<number>, w0: number, w1: number, max = 16, from = 0, pow = 1) {
  const m = resample(tr, max)
  if (m < 2) return false
  const s = Math.min(m - 2, Math.floor(from * (m - 1)))
  const span = m - 1 - s
  for (let i = s; i < m; i++) {
    const a = Math.max(0, i - 1) * 2
    const b = Math.min(m - 1, i + 1) * 2
    const dx = pts[b] - pts[a]
    const dy = pts[b + 1] - pts[a + 1]
    const l = Math.hypot(dx, dy) || 1
    let t = (i - s) / span
    if (pow !== 1) t = t ** pow
    const w = w0 + (w1 - w0) * t
    const nx = (-dy / l) * w
    const ny = (dx / l) * w
    const x = pts[i * 2]
    const y = pts[i * 2 + 1]
    side[i * 2] = x - nx
    side[i * 2 + 1] = y - ny
    if (i === s) c.moveTo(x + nx, y + ny)
    else c.lineTo(x + nx, y + ny)
  }
  for (let i = m - 1; i >= s; i--) c.lineTo(side[i * 2], side[i * 2 + 1])
  c.closePath()
  return true
}

/** Linear fade from the tail of a polyline to its head. */
export function fade(c: Ctx, tr: ArrayLike<number>, color: string, a: number, from = 0) {
  const n = tr.length >> 1
  const s = Math.min(n - 1, Math.floor(from * (n - 1))) * 2
  const e = (n - 1) * 2
  const g = c.createLinearGradient(tr[s], tr[s + 1], tr[e], tr[e + 1])
  g.addColorStop(0, rgba(color, 0))
  g.addColorStop(0.5, rgba(color, a * 0.45))
  g.addColorStop(1, rgba(color, a))
  return g
}

export function polyline(c: Ctx | Path2D, p: ArrayLike<number>) {
  c.moveTo(p[0], p[1])
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1])
}
