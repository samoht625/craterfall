/** Minimal SVG writer for weapon illustrations on a 64×64 tile. */

export const INK = '#1a1420'

export interface Tone {
  hi: string
  mid: string
  lo: string
}

const t = (hi: string, mid: string, lo: string): Tone => ({ hi, mid, lo })

export const C = {
  red: t('#ffa08a', '#f2382c', '#a3121f'),
  orange: t('#ffd27a', '#ff8a1f', '#c9400c'),
  gold: t('#fff6a8', '#ffc920', '#c9780a'),
  lime: t('#eaff9a', '#a6dc24', '#4f8a10'),
  green: t('#9cf5a0', '#2fc25a', '#11753a'),
  teal: t('#a8fff0', '#16c6b4', '#0a7780'),
  sky: t('#b8f0ff', '#2fb6ff', '#1366c4'),
  blue: t('#9cbcff', '#3a6cf0', '#1c3596'),
  violet: t('#e2c0ff', '#9a52f0', '#57219c'),
  pink: t('#ffc4ec', '#f54cb6', '#a31c72'),
  ice: t('#ffffff', '#a8e6ff', '#4aa6dc'),
  steel: t('#ffffff', '#b4c0d0', '#64718a'),
  iron: t('#8a96ac', '#4c5670', '#262c40'),
  dirt: t('#e8b072', '#b0703a', '#6e3e1e'),
  tan: t('#fff0c4', '#e6b86e', '#a87838'),
  white: t('#ffffff', '#eef2fa', '#b4c0d6'),
  olive: t('#c8d88a', '#7c9238', '#46561c'),
  tar: t('#7a7088', '#3c3448', '#1c1824'),
  ember: t('#fff27a', '#ffb020', '#f0501a'),
  goo: t('#e6ffb0', '#7ee03a', '#3a8e1e'),
  wood: t('#f0b878', '#c07a3a', '#7a4420'),
} satisfies Record<string, Tone>

export type ToneName = keyof typeof C

const n = (v: number) => Math.round(v * 10) / 10

export class Pen {
  private out: string[] = []
  private grads = new Map<Tone, string>()
  private clips = 0
  /** Stroke scale compensation for nested transforms. */
  private zoom = 1

  fill(tone: Tone | string) {
    if (typeof tone === 'string') return tone
    let id = this.grads.get(tone)
    if (!id) {
      id = `g${this.grads.size}`
      this.grads.set(tone, id)
    }
    return `url(#${id})`
  }

  private sw(w = 2.3) {
    return n(w / Math.sqrt(this.zoom))
  }

  private edge(tone: Tone | string, w?: number) {
    const s = this.sw(w)
    return s ? `fill="${this.fill(tone)}" stroke="${INK}" stroke-width="${s}"` : `fill="${this.fill(tone)}"`
  }

  p(d: string, tone: Tone | string, w?: number) {
    this.out.push(`<path d="${d}" ${this.edge(tone, w)}/>`)
    return this
  }
  c(x: number, y: number, r: number, tone: Tone | string, w?: number) {
    this.out.push(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" ${this.edge(tone, w)}/>`)
    return this
  }
  e(x: number, y: number, rx: number, ry: number, tone: Tone | string, w?: number) {
    this.out.push(`<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" ${this.edge(tone, w)}/>`)
    return this
  }
  r(x: number, y: number, w: number, h: number, tone: Tone | string, rad = 2, sw?: number) {
    this.out.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(rad)}" ${this.edge(tone, sw)}/>`)
    return this
  }
  /** Plain stroke without outline. */
  l(d: string, color: string, w = 1.6, op = 1, dash?: string) {
    this.out.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${n(w)}"${op < 1 ? ` opacity="${op}"` : ''}${dash ? ` stroke-dasharray="${dash}"` : ''}/>`)
    return this
  }
  /** Thick inked stroke. */
  k(d: string, tone: Tone | string, w = 3) {
    const col = typeof tone === 'string' ? tone : tone.mid
    this.l(d, INK, w + this.sw(2))
    this.l(d, col, w)
    return this
  }
  /** Inked stroke with a specular line. */
  tube(d: string, tone: Tone, w = 4) {
    this.k(d, tone.lo, w)
    this.out.push(`<path d="${d}" fill="none" stroke="${tone.mid}" stroke-width="${n(w * 0.72)}" transform="translate(${n(-w * 0.08)} ${n(-w * 0.1)})"/>`)
    this.out.push(`<path d="${d}" fill="none" stroke="${tone.hi}" stroke-width="${n(w * 0.22)}" transform="translate(${n(-w * 0.18)} ${n(-w * 0.22)})" opacity=".85"/>`)
    return this
  }
  /** Flat translucent shape. */
  f(d: string, color: string, op = 1) {
    this.out.push(`<path d="${d}" fill="${color}"${op < 1 ? ` opacity="${op}"` : ''}/>`)
    return this
  }
  dot(x: number, y: number, r: number, color: string, op = 1) {
    this.out.push(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${color}"${op < 1 ? ` opacity="${op}"` : ''}/>`)
    return this
  }
  glow(x: number, y: number, r: number, color = '#ffffff', op = 0.5) {
    this.dot(x, y, r, color, op * 0.45)
    this.dot(x, y, r * 0.62, color, op * 0.7)
    return this
  }
  shine(x: number, y: number, rx: number, ry: number, rot = -35) {
    this.out.push(`<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="#fff" opacity=".85" transform="rotate(${rot} ${n(x)} ${n(y)})"/>`)
    return this
  }
  ball(x: number, y: number, r: number, tone: Tone, w?: number) {
    this.c(x, y, r, tone, w)
    if (r >= 2.5) this.shine(x - r * 0.38, y - r * 0.4, r * 0.32, r * 0.18)
    return this
  }
  star(x: number, y: number, R: number, r: number, pts: number, tone: Tone | string, rot = -90, w?: number) {
    return this.p(starPath(x, y, R, r, pts, rot), tone, w)
  }
  sparkle(x: number, y: number, R: number, color = '#ffffff') {
    const q = R * 0.28
    this.out.push(`<path d="M${n(x)} ${n(y - R)}Q${n(x + q * 0.4)} ${n(y - q * 0.4)} ${n(x + R)} ${n(y)}Q${n(x + q * 0.4)} ${n(y + q * 0.4)} ${n(x)} ${n(y + R)}Q${n(x - q * 0.4)} ${n(y + q * 0.4)} ${n(x - R)} ${n(y)}Q${n(x - q * 0.4)} ${n(y - q * 0.4)} ${n(x)} ${n(y - R)}Z" fill="${color}" stroke="${INK}" stroke-width="${this.sw(1.3)}"/>`)
    return this
  }
  raw(s: string) {
    this.out.push(s)
    return this
  }
  /** Fill and outline a path, with extra detail clipped inside it. */
  inset(d: string, tone: Tone | string, detail: (pen: Pen) => void, w?: number) {
    const id = `c${this.clips++}`
    this.out.push(`<clipPath id="${id}"><path d="${d}"/></clipPath><path d="${d}" fill="${this.fill(tone)}"/><g clip-path="url(#${id})">`)
    detail(this)
    this.out.push(`</g><path d="${d}" fill="none" stroke="${INK}" stroke-width="${this.sw(w)}"/>`)
    return this
  }
  at(x: number, y: number, body: (pen: Pen) => void, s = 1, rot = 0) {
    const z = this.zoom
    this.out.push(`<g transform="translate(${n(x)} ${n(y)})${rot ? ` rotate(${n(rot)})` : ''}${s !== 1 ? ` scale(${Math.round(s * 100) / 100})` : ''}">`)
    this.zoom = z * s
    body(this)
    this.out.push('</g>')
    this.zoom = z
    return this
  }

  done(tile: [string, string, string]) {
    const [light, face, deep] = tile
    let defs = `<linearGradient id="tf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset=".55" stop-color="${face}"/><stop offset="1" stop-color="${deep}"/></linearGradient>`
    for (const [g, id] of this.grads)
      defs += `<linearGradient id="${id}" x1=".15" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="${g.hi}"/><stop offset=".42" stop-color="${g.mid}"/><stop offset="1" stop-color="${g.lo}"/></linearGradient>`
    defs += '<clipPath id="tc"><rect x="4" y="4" width="56" height="56" rx="2.5"/></clipPath>'
    const frame =
      `<rect width="64" height="64" rx="7" fill="${INK}"/>` +
      `<rect x="1.6" y="1.6" width="60.8" height="60.8" rx="5.5" fill="${face}"/>` +
      `<path d="M2.4 59.5V7.5a5 5 0 0 1 5-5H59.5L56 6H8a2 2 0 0 0-2 2v48z" fill="#fff" opacity=".8"/>` +
      `<path d="M61.6 4.5v52a5 5 0 0 1-5 5H4.5L8 58h48a2 2 0 0 0 2-2V8z" fill="${INK}" opacity=".28"/>` +
      `<rect x="4.5" y="4.5" width="55" height="55" rx="2.5" fill="url(#tf)" stroke="${INK}" stroke-opacity=".25" stroke-width="1"/>` +
      `<path d="M5 5h54L5 26z" fill="#fff" opacity=".16"/>`
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" stroke-linecap="round" stroke-linejoin="round"><defs>${defs}</defs>${frame}<g clip-path="url(#tc)"><ellipse cx="33" cy="55" rx="20" ry="3.4" fill="${INK}" opacity=".18"/>${this.out.join('')}</g></svg>`
  }
}

export function starPath(x: number, y: number, R: number, r: number, pts: number, rot = -90) {
  const a: string[] = []
  for (let i = 0; i < pts * 2; i++) {
    const ang = ((rot + (i / (pts * 2)) * 360) * Math.PI) / 180
    const rr = i % 2 ? r : R
    a.push(`${i ? 'L' : 'M'}${n(x + Math.cos(ang) * rr)} ${n(y + Math.sin(ang) * rr)}`)
  }
  return a.join('') + 'Z'
}

export const polar = (x: number, y: number, r: number, deg: number): [number, number] => {
  const a = (deg * Math.PI) / 180
  return [x + Math.cos(a) * r, y + Math.sin(a) * r]
}

export const circ = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(r * 2)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-r * 2)} 0z`
