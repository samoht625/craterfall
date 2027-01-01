interface Press {
  pointerId: number
  pointerType: string
  button: number
  isPrimary: boolean
}

/**
 * Follows the one pointer that owns a drag. Fingers, Apple Pencil and the
 * primary mouse button may start it; a second finger or a resting palm may
 * not take over, though a pencil does take over from a finger.
 */
export class Drag {
  private id: number | null = null
  private type = ''

  get active() {
    return this.id !== null
  }

  start(e: Press) {
    if (!primary(e)) return false
    if (this.id !== null && this.id !== e.pointerId) {
      const pencil = e.pointerType === 'pen' && this.type === 'touch'
      // A new primary pointer of the same kind means the old one's release was lost.
      const stale = e.isPrimary && e.pointerType === this.type
      if (!pencil && !stale) return false
    }
    this.id = e.pointerId
    this.type = e.pointerType
    return true
  }

  owns(e: Press) {
    return this.id !== null && this.id === e.pointerId
  }

  end(e: Press) {
    if (this.owns(e)) this.id = null
  }

  reset() {
    this.id = null
  }
}

/** False for secondary mouse and trackpad clicks. */
export const primary = (e: Press) => e.pointerType !== 'mouse' || e.button === 0
