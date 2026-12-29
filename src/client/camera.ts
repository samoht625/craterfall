import { clamp } from '../shared/math'
import { H, W } from '../shared/terrain'
import type { Cam } from './gfx/sky'

const MAX_SCALE = 8
/** How far above the ground level the view may rise to follow a high shot. */
const SKY_LIFT = 180

export const finite = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback)

/** Smallest scale at which the battlefield still spans the whole viewport. */
export function coverScale(cw: number) {
  return Math.max(1, finite(cw, 1)) / W
}

export function safeScale(scale: number, cw: number) {
  const lo = coverScale(cw)
  return clamp(Number.isFinite(scale) && scale > 0 ? scale : lo, lo, Math.max(MAX_SCALE, lo * 4))
}

/**
 * Keeps the viewport inside the battlefield: no gap beside either edge and
 * none below the floor. The sky above the world stays open, within a limit.
 */
export function clampCam(c: Cam): Cam {
  const cw = Math.max(1, finite(c.cw, 1))
  const ch = Math.max(1, finite(c.ch, 1))
  const scale = safeScale(c.scale, cw)
  const ox = clamp(finite(c.ox, cw / 2 - (W / 2) * scale), cw - W * scale, 0)
  const floor = ch - H * scale
  const viewH = ch / scale
  // The bottom of the view never rises above this world row.
  const highestBottom = Math.min(H, Math.max(Math.min(viewH, H) * 0.75, 320))
  const ceiling = Math.min(ch - highestBottom * scale, Math.max(floor, 0) + SKY_LIFT * scale)
  const oy = clamp(finite(c.oy, floor), floor, Math.max(floor, ceiling))
  return { scale, ox, oy, cw, ch }
}

/** Offsets the camera by a screen shake without exposing anything outside the world. */
export function shakeCam(c: Cam, sx: number, sy: number, amp: number): Cam {
  if (!(amp > 0) || !Number.isFinite(sx) || !Number.isFinite(sy)) return c
  const m = Math.min(amp, 12)
  const scale = Math.max(c.scale, (c.cw + 2 * m) / W)
  const k = scale / c.scale
  const ox = c.cw / 2 - (c.cw / 2 - c.ox) * k + clamp(sx, -m, m)
  const oy = c.ch / 2 - (c.ch / 2 - c.oy) * k + clamp(sy, -m, m)
  return clampCam({ scale, ox, oy, cw: c.cw, ch: c.ch })
}
