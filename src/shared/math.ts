/** Deterministic helpers. Only IEEE-exact operations are used inside the simulation. */

export class Rng {
  constructor(public state: number) {
    this.state = state >>> 0 || 0x9e3779b9
  }
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next()
  }
  int(n: number): number {
    return Math.floor(this.next() * n)
  }
  pick<T>(items: readonly T[]): T {
    return items[this.int(items.length)]
  }
  shuffle<T>(items: readonly T[]): T[] {
    const out = items.slice()
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(i + 1)
      ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
  }
}

const PI = 3.141592653589793

/** Sine of an angle in degrees using a fixed polynomial. */
export function sinDeg(deg: number): number {
  let d = deg % 360
  if (d < 0) d += 360
  let sign = 1
  if (d >= 180) {
    d -= 180
    sign = -1
  }
  if (d > 90) d = 180 - d
  const x = (d * PI) / 180
  const x2 = x * x
  const s = x * (1 - (x2 / 6) * (1 - (x2 / 20) * (1 - (x2 / 42) * (1 - (x2 / 72) * (1 - x2 / 110)))))
  return sign * s
}

export function cosDeg(deg: number): number {
  return sinDeg(deg + 90)
}

/** Unit vector for a game angle (0 = right, 90 = up) in screen coordinates. */
export function dirOf(deg: number): { x: number; y: number } {
  return { x: cosDeg(deg), y: -sinDeg(deg) }
}

export function len(x: number, y: number): number {
  return Math.sqrt(x * x + y * y)
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

export function normAngle(deg: number): number {
  return ((Math.round(deg) % 360) + 360) % 360
}

/** Rotate a screen-space vector counterclockwise by deg. */
export function rotate(x: number, y: number, deg: number): { x: number; y: number } {
  const c = cosDeg(deg)
  const s = sinDeg(deg)
  return { x: x * c + y * s, y: y * c - x * s }
}
