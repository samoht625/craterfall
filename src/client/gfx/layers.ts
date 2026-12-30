import { release } from './cache'

function mount(after: Element, el: HTMLElement) {
  el.setAttribute('aria-hidden', 'true')
  el.style.position = 'absolute'
  el.style.left = '0'
  el.style.top = '0'
  el.style.pointerEvents = 'none'
  el.style.display = 'none'
  after.after(el)
}

/** A small canvas laid over the scene, covering one device rectangle of it. */
class Patch {
  readonly cv = document.createElement('canvas')
  readonly c = this.cv.getContext('2d')!
  private used = false
  private shown = false
  private k = 0
  private at = ''
  x = 0
  y = 0

  constructor(after: Element) {
    mount(after, this.cv)
  }

  open(x0: number, y0: number, x1: number, y1: number, k: number) {
    this.x = Math.floor(x0)
    this.y = Math.floor(y0)
    const w = Math.max(1, Math.ceil(x1) - this.x)
    const h = Math.max(1, Math.ceil(y1) - this.y)
    const cv = this.cv
    // Sized in coarse steps and kept while it fits, so a pulsing callout does not reallocate every frame.
    if (cv.width < w || cv.height < h || cv.width > w + 256 || cv.height > h + 256 || this.k !== k) {
      cv.width = Math.ceil((w + 16) / 64) * 64
      cv.height = Math.ceil((h + 16) / 64) * 64
      this.k = k
      cv.style.width = `${cv.width / k}px`
      cv.style.height = `${cv.height / k}px`
      cv.style.maxWidth = 'none'
      this.at = ''
    }
    const at = `translate(${this.x / k}px, ${this.y / k}px)`
    if (at !== this.at) cv.style.transform = this.at = at
    const c = this.c
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.globalAlpha = 1
    c.globalCompositeOperation = 'source-over'
    c.clearRect(0, 0, cv.width, cv.height)
    this.used = true
    if (!this.shown) {
      cv.style.display = ''
      this.shown = true
    }
    return c
  }

  settle() {
    if (!this.used && this.shown) {
      this.cv.style.display = 'none'
      this.shown = false
    }
    this.used = false
  }

  dispose() {
    this.cv.remove()
    release(this.cv)
  }
}

/**
 * Layers the browser composites over the scene: the weather's color grade, the gathered additive light at a
 * reduced resolution, the small callouts that sit above that light, and the screen flash.
 */
export class Layers {
  readonly light = document.createElement('canvas')
  readonly lightCtx = this.light.getContext('2d')!
  private gradeEl = document.createElement('div')
  private flashEl = document.createElement('div')
  private patches: Patch[] = []
  private next = 0
  private lit = false
  private litShown = false
  private covered = false
  private flashing = false
  private flashColor = ''
  private k = 1
  private w = 0
  private h = 0

  static create(scene: HTMLCanvasElement) {
    if (!scene.parentElement || typeof CSS === 'undefined' || !CSS.supports('mix-blend-mode', 'plus-lighter')) return null
    return new Layers(scene)
  }

  private constructor(scene: HTMLCanvasElement) {
    mount(scene, this.gradeEl)
    this.gradeEl.style.width = '100%'
    this.gradeEl.style.height = '100%'
    mount(this.gradeEl, this.light)
    this.light.style.width = '100%'
    this.light.style.height = '100%'
    this.light.style.mixBlendMode = 'plus-lighter'
    mount(this.light, this.flashEl)
    this.flashEl.style.width = '100%'
    this.flashEl.style.height = '100%'
    this.flashEl.style.mixBlendMode = 'plus-lighter'
  }

  /** Tints the scene while light and callouts stay vivid above it. */
  grade(background: string | undefined) {
    this.gradeEl.style.background = background ?? ''
    this.gradeEl.style.display = background ? '' : 'none'
  }

  /** Starts a frame over a scene of `w` by `h` device pixels. */
  begin(w: number, h: number, k: number) {
    this.w = w
    this.h = h
    this.k = k
    this.next = 0
    this.lit = false
    this.covered = false
  }

  /** Marks the light layer as holding this frame's light. */
  showLight() {
    this.lit = true
  }

  get active() {
    return this.lit || this.covered
  }

  /** The element GPU effects are laid over. */
  get under() {
    return this.gradeEl
  }

  /** While GPU effects cover the scene, callouts go above them. */
  cover(on: boolean) {
    this.covered = on
  }

  /** A context for drawing over the light inside a device rectangle, or null when the rectangle is off screen. */
  patch(x0: number, y0: number, x1: number, y1: number) {
    x0 = Math.max(0, x0)
    y0 = Math.max(0, y0)
    x1 = Math.min(this.w, x1)
    y1 = Math.min(this.h, y1)
    if (!(x1 > x0 && y1 > y0)) return null
    let p = this.patches[this.next]
    if (!p) {
      p = new Patch(this.patches[this.patches.length - 1]?.cv ?? this.light)
      this.patches.push(p)
    }
    this.next++
    return { c: p.open(x0, y0, x1, y1, this.k), x: p.x, y: p.y }
  }

  flash(color: string, a: number) {
    const on = a > 0
    if (on) {
      if (color !== this.flashColor) this.flashEl.style.backgroundColor = this.flashColor = color
      this.flashEl.style.opacity = String(Math.min(1, a))
    }
    if (on !== this.flashing) {
      this.flashEl.style.display = on ? '' : 'none'
      this.flashing = on
    }
  }

  end() {
    if (this.lit !== this.litShown) {
      this.light.style.display = this.lit ? '' : 'none'
      this.litShown = this.lit
    }
    for (const p of this.patches) p.settle()
  }

  dispose() {
    this.gradeEl.remove()
    this.light.remove()
    release(this.light)
    this.flashEl.remove()
    for (const p of this.patches) p.dispose()
    this.patches = []
  }
}
