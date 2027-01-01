import { platform } from './platform'

const STEPS = [2, 1.75, 1.5, 1.25]

/**
 * Watches frame times and lowers the canvas density when the device cannot
 * hold 60 fps. Changes wait for a quiet moment so a blast never hitches.
 */
export class Pacer {
  private slow = 0
  private frames = 0
  private total = 0
  private strikes = 0
  private pending = false

  /** Returns true when the canvas should be resized. `density` is what the canvas draws at now. */
  frame(ms: number, busy: boolean, density = platform.densityCap) {
    if (ms <= 0 || ms >= 100) return false
    this.frames++
    this.total += ms
    if (ms > 22) this.slow++
    if (this.frames >= 90) {
      const avg = this.total / this.frames
      this.strikes = avg > 20 && this.slow > 30 ? this.strikes + 1 : 0
      if (this.strikes >= 2) {
        this.pending = true
        this.strikes = 0
      }
      this.frames = this.total = this.slow = 0
    }
    if (!this.pending || busy) return false
    this.pending = false
    const next = STEPS.find((s) => s < Math.min(platform.densityCap, density) - 0.01)
    if (!next) return false
    platform.densityCap = next
    platform.effects = Math.max(0.45, platform.effects - 0.1)
    return true
  }
}
