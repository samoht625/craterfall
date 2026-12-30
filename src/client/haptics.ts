import { clamp } from '../shared/math'
import { platform, type Haptic } from './platform'

/** Shortest gap in milliseconds between two damage pulses. */
const GAP = 700
/** Gap before a big-hit accent may follow an ordinary pulse. */
const ACCENT_GAP = 300
/** Damage that must build up before a multi-hit shot pulses again. */
const FOLLOW_UP = 20
/** Most pulses one shot may play. */
const MAX_PULSES = 3
/** Damage dealt by one shot that earns the big-hit accent. */
const BIG = 60

/**
 * Turns the damage of one shot into a few well-spaced pulses. The first hit
 * is felt at once; later hits from multi-hit weapons add up quietly.
 */
export class DamageFeel {
  private dealt = 0
  private taken = 0
  private total = 0
  private pulses = 0
  private last = -Infinity
  private accented = false

  constructor(private play: (kind: Haptic, strength: number) => void = (kind, strength) => platform.haptic(kind, strength)) {}

  reset() {
    this.dealt = this.taken = this.total = this.pulses = 0
    this.accented = false
  }

  add(points: number, hurting: boolean) {
    if (hurting) this.taken += points
    else {
      this.dealt += points
      this.total += points
    }
  }

  /** Plays a pulse when one is due. `now` is in milliseconds. */
  flush(now: number) {
    const since = now - this.last
    if (!this.accented && this.total >= BIG) {
      if (since < ACCENT_GAP) return
      this.accented = true
      return this.pulse('crit', 1, now)
    }
    const hurting = this.taken > this.dealt
    const points = hurting ? this.taken : this.dealt
    // Keep the last pulse for the big-hit accent.
    const limit = hurting || this.accented ? MAX_PULSES : MAX_PULSES - 1
    if (points <= 0 || since < GAP || this.pulses >= limit) return
    if (this.pulses > 0 && points < FOLLOW_UP) return
    this.pulse(hurting ? 'hurt' : 'hit', clamp(points / 50, 0, 1), now)
  }

  private pulse(kind: Haptic, strength: number, now: number) {
    this.pulses++
    this.last = now
    this.dealt = this.taken = 0
    this.play(kind, strength)
  }
}
