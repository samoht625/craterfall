/** Device-pixel rectangle. */
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Copies a rectangle of a same-sized image pixel for pixel. */
export function copyRect(c: CanvasRenderingContext2D, src: CanvasImageSource, x0: number, y0: number, x1: number, y1: number) {
  if (x1 > x0 && y1 > y0) c.drawImage(src, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0)
}

/** Draws part of a sprite placed at (x, y), limited to `box`. */
export function drawPart(c: CanvasRenderingContext2D, src: HTMLCanvasElement, x: number, y: number, box?: Box) {
  if (!box) {
    c.drawImage(src, x, y)
    return
  }
  const x0 = Math.max(x, box.x0)
  const y0 = Math.max(y, box.y0)
  const x1 = Math.min(x + src.width, box.x1)
  const y1 = Math.min(y + src.height, box.y1)
  if (x1 > x0 && y1 > y0) c.drawImage(src, x0 - x, y0 - y, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0)
}

export function release(cv: HTMLCanvasElement | null | undefined) {
  if (cv) cv.width = cv.height = 0
}

export function sized(cv: HTMLCanvasElement | null, w: number, h: number) {
  const out = cv ?? document.createElement('canvas')
  if (out.width !== w) out.width = w
  if (out.height !== h) out.height = h
  return out
}

/** Opaque bounds of a sprite, in its own pixels. */
export function alphaBounds(cv: HTMLCanvasElement): Box {
  const w = cv.width
  const h = cv.height
  const d = cv.getContext('2d')!.getImageData(0, 0, w, h).data
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3] > 0) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        y1 = y
      }
  if (x1 < 0) return { x0: 0, y0: 0, x1: 1, y1: 1 }
  return { x0: Math.max(0, x0 - 1), y0: Math.max(0, y0 - 1), x1: Math.min(w, x1 + 2), y1: Math.min(h, y1 + 2) }
}

/** A short list of screen rectangles to repaint, merged where they overlap. */
export class Tiles {
  w = 0
  h = 0
  private list: Box[] = []
  private pool: Box[] = []
  private whole = false

  resize(w: number, h: number) {
    this.w = w
    this.h = h
    this.clear()
  }

  clear() {
    for (const b of this.list) this.pool.push(b)
    this.list.length = 0
    this.whole = false
  }

  all() {
    this.clear()
    this.whole = true
  }

  add(x0: number, y0: number, x1: number, y1: number) {
    if (this.whole) return
    let a = Math.max(0, Math.floor(x0))
    let b = Math.max(0, Math.floor(y0))
    let c = Math.min(this.w, Math.ceil(x1))
    let d = Math.min(this.h, Math.ceil(y1))
    if (!(c > a && d > b)) return
    const L = this.list
    for (let i = 0; i < L.length; i++) {
      const q = L[i]
      if (a > q.x1 + 8 || c < q.x0 - 8 || b > q.y1 + 8 || d < q.y0 - 8) continue
      const ua = Math.min(a, q.x0)
      const ub = Math.min(b, q.y0)
      const uc = Math.max(c, q.x1)
      const ud = Math.max(d, q.y1)
      const sum = (c - a) * (d - b) + (q.x1 - q.x0) * (q.y1 - q.y0)
      if ((uc - ua) * (ud - ub) > sum * 1.25 + 4096) continue
      a = ua
      b = ub
      c = uc
      d = ud
      this.pool.push(q)
      L.splice(i, 1)
      i = -1
    }
    const q = this.pool.pop() ?? { x0: 0, y0: 0, x1: 0, y1: 0 }
    q.x0 = a
    q.y0 = b
    q.x1 = c
    q.y1 = d
    L.push(q)
    if (L.length > 48) this.collapse()
  }

  private collapse() {
    const L = this.list
    const q = L[0]
    for (let i = 1; i < L.length; i++) {
      const o = L[i]
      q.x0 = Math.min(q.x0, o.x0)
      q.y0 = Math.min(q.y0, o.y0)
      q.x1 = Math.max(q.x1, o.x1)
      q.y1 = Math.max(q.y1, o.y1)
      this.pool.push(o)
    }
    L.length = 1
  }

  regions(): Box[] {
    if (this.whole) {
      this.whole = false
      this.add(0, 0, this.w, this.h)
    }
    return this.list
  }
}

/**
 * Accumulates large soft sprites at a fraction of the screen resolution.
 * The sprites are 64 texels wide, so a sprite blown up far past that size
 * loses no detail when it is gathered in a smaller buffer.
 */
export class SoftLayer {
  private cv: HTMLCanvasElement | null = null
  private g: CanvasRenderingContext2D | null = null
  private k = 1
  private x0 = 0
  private y0 = 0
  private x1 = 0
  private y1 = 0
  private open = false
  private m = [1, 0, 0]
  private W = 0
  private H = 0
  private hosted = false
  private dpr = 0
  /** Smallest sprite diameter, in device pixels, gathered here. */
  min = Infinity

  /** Gathers into a canvas the browser composites itself. */
  host(cv: HTMLCanvasElement, g: CanvasRenderingContext2D) {
    this.dispose()
    this.cv = cv
    this.g = g
    this.hosted = true
    cv.width = 1
    cv.height = 1
  }

  /** Ends gathering and leaves the result in the hosted canvas. Returns whether anything was drawn. */
  keep() {
    this.open = false
    this.min = Infinity
    return this.x1 > this.x0
  }

  begin(c: CanvasRenderingContext2D, op: GlobalCompositeOperation, dpr: number) {
    const target = c.canvas
    const k = dpr >= 1.5 ? 4 : 2
    const w = Math.ceil(target.width / k)
    const h = Math.ceil(target.height / k)
    if (!this.cv || this.cv.width !== w || this.cv.height !== h || (this.hosted && (this.dpr !== dpr || this.W !== target.width || this.H !== target.height))) {
      this.cv = sized(this.cv, w, h)
      this.g = this.cv.getContext('2d')!
      if (this.hosted) {
        this.dpr = dpr
        const st = this.cv.style
        st.width = `${(w * k) / dpr}px`
        st.height = `${(h * k) / dpr}px`
        st.clipPath = `inset(0 ${(w * k - target.width) / dpr}px ${(h * k - target.height) / dpr}px 0)`
      }
    }
    if (this.hosted) {
      const g = this.g!
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.globalAlpha = 1
      g.globalCompositeOperation = 'source-over'
      g.clearRect(0, 0, w, h)
    }
    this.k = k
    this.W = target.width
    this.H = target.height
    const t = c.getTransform()
    this.m[0] = t.a
    this.m[1] = t.e
    this.m[2] = t.f
    const g = this.g!
    g.setTransform(1 / k, 0, 0, 1 / k, 0, 0)
    g.globalCompositeOperation = op
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'low'
    this.x0 = this.y0 = Infinity
    this.x1 = this.y1 = -Infinity
    this.open = true
    this.min = 40 * k
  }

  /** Draws a square sprite centered at (x, y) in world units. Returns false when it is too small to gather. */
  add(img: CanvasImageSource, x: number, y: number, r: number, a: number) {
    if (!this.open) return false
    const s = this.m[0]
    const d = r * 2 * s
    if (d < this.min) return false
    if (!(a > 0)) return true
    const px = this.m[1] + (x - r) * s
    const py = this.m[2] + (y - r) * s
    if (px > this.W || py > this.H || px + d < 0 || py + d < 0) return true
    const g = this.g!
    g.globalAlpha = Math.min(1, a)
    g.drawImage(img, px, py, d, d)
    if (px < this.x0) this.x0 = px
    if (py < this.y0) this.y0 = py
    if (px + d > this.x1) this.x1 = px + d
    if (py + d > this.y1) this.y1 = py + d
    return true
  }

  end(c: CanvasRenderingContext2D, op: GlobalCompositeOperation) {
    this.open = false
    this.min = Infinity
    if (!(this.x1 > this.x0) || !this.cv || !this.g) return
    const k = this.k
    const bx0 = Math.max(0, Math.floor(this.x0 / k) - 1)
    const by0 = Math.max(0, Math.floor(this.y0 / k) - 1)
    const bx1 = Math.min(this.cv.width, Math.ceil(this.x1 / k) + 1)
    const by1 = Math.min(this.cv.height, Math.ceil(this.y1 / k) + 1)
    if (bx1 <= bx0 || by1 <= by0) return
    const bw = bx1 - bx0
    const bh = by1 - by0
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.globalCompositeOperation = op
    c.globalAlpha = 1
    c.imageSmoothingEnabled = true
    c.imageSmoothingQuality = 'low'
    c.drawImage(this.cv, bx0, by0, bw, bh, bx0 * k, by0 * k, bw * k, bh * k)
    c.restore()
    const g = this.g
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.clearRect(bx0, by0, bw, bh)
  }

  dispose() {
    if (!this.hosted) release(this.cv)
    this.cv = null
    this.g = null
    this.hosted = false
  }
}
