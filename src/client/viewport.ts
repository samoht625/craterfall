import { platform } from './platform'

/**
 * Measures the usable viewport (window minus safe-area insets) and tags the
 * root element with a layout so styles can follow folding and unfolding.
 */
export interface Viewport {
  width: number
  height: number
  top: number
  right: number
  bottom: number
  left: number
  layout: 'book' | 'upright' | 'compact' | 'base'
}

const listeners = new Set<(v: Viewport) => void>()
let probe: HTMLDivElement | null = null
let current: Viewport | null = null

function measure(): Viewport {
  const cs = getComputedStyle(probe!)
  const top = parseFloat(cs.paddingTop) || 0
  const right = parseFloat(cs.paddingRight) || 0
  const bottom = parseFloat(cs.paddingBottom) || 0
  const left = parseFloat(cs.paddingLeft) || 0
  const width = Math.max(1, window.innerWidth - left - right)
  const height = Math.max(1, window.innerHeight - top - bottom)
  const touch = platform.native || matchMedia('(pointer: coarse)').matches
  let layout: Viewport['layout'] = 'base'
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (platform.native && Math.min(vw, vh) >= 560 && Math.max(vw, vh) >= 800 && Math.max(vw, vh) < 1200) {
    // The open iPhone Duo, whatever its safe areas take.
    layout = vw > vh ? 'book' : 'upright'
  } else if (touch && width >= 700 && vw >= 760 && vw < 1200 && height >= 430 && height <= 860 && width > height * 1.05) layout = 'book'
  else if (touch && width >= 540 && vw < 700 && height >= 760 && height > width * 1.1) layout = 'upright'
  else if (vw < 720 && (height <= 800 || (platform.native && vw < 540)) && width < height * 1.05) layout = 'compact'
  return { width, height, top, right, bottom, left, layout }
}

function update() {
  const v = measure()
  current = v
  const root = document.documentElement
  root.dataset.layout = v.layout
  root.toggleAttribute('data-short', v.height < 600)
  root.style.setProperty('--uw', `${v.width}px`)
  root.style.setProperty('--uh', `${v.height}px`)
  for (const fn of listeners) fn(v)
}

export function startViewport() {
  if (probe) return
  probe = document.createElement('div')
  probe.className = 'safe-probe'
  probe.setAttribute('aria-hidden', 'true')
  document.body.appendChild(probe)
  update()
  let raf = 0
  const schedule = () => {
    update()
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(update)
  }
  window.addEventListener('resize', schedule)
  window.addEventListener('orientationchange', schedule)
  window.visualViewport?.addEventListener('resize', schedule)
  screen.orientation?.addEventListener('change', schedule)
  matchMedia('(pointer: coarse)').addEventListener('change', schedule)
  new ResizeObserver(schedule).observe(probe, { box: 'border-box' })
}

/** Re-measures after the native shell changes the safe areas. */
export function refreshViewport() {
  if (probe) update()
}

export function viewport(): Viewport {
  if (!current) startViewport()
  return current!
}

export function onViewport(fn: (v: Viewport) => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
