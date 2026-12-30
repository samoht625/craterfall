import { flushMatch } from './setup'
import { createRoot } from 'react-dom/client'
import { App } from '../client/App'
import { isPaused, platform, setPaused } from '../client/platform'
import '../client/styles.css'
import { refreshViewport, startViewport } from '../client/viewport'
import { WeaponCardHost } from '../client/WeaponCard'
import { boot, send, type Insets } from './bridge'
import './fonts.css'
import './ios.css'

const root = document.documentElement

function applyInsets(i: Insets) {
  root.style.setProperty('--sat', `${i.top}px`)
  root.style.setProperty('--sar', `${i.right}px`)
  root.style.setProperty('--sab', `${i.bottom}px`)
  root.style.setProperty('--sal', `${i.left}px`)
  const f = i.fold
  if (f) {
    root.style.setProperty('--fold-x', `clamp(calc(var(--sal) + var(--uw) * 0.42), ${f.x}px, calc(var(--sal) + var(--uw) * 0.58))`)
    root.style.setProperty('--fold-y', `clamp(calc(var(--sat) + var(--uh) * 0.4), ${f.y}px, calc(var(--sat) + var(--uh) * 0.6))`)
    root.style.setProperty('--crease', `${Math.max(32, Math.min(56, f.size))}px`)
  } else for (const k of ['--fold-x', '--fold-y', '--crease']) root.style.removeProperty(k)
  refreshViewport()
}

/** Raises the page just enough to keep a focused field above the keyboard. */
function applyKeyboard(height: number) {
  const app = document.getElementById('root')!
  app.style.transform = ''
  const field = document.activeElement
  if (height <= 0 || !(field instanceof HTMLInputElement)) return
  const overlap = field.getBoundingClientRect().bottom + 16 - (window.innerHeight - height)
  if (overlap > 0) app.style.transform = `translateY(${-Math.ceil(overlap)}px)`
}

document.addEventListener('focusout', () => {
  setTimeout(() => {
    if (!(document.activeElement instanceof HTMLInputElement)) applyKeyboard(0)
  })
})

window.__ptShell = {
  pause: (on) => setPaused(on),
  insets: applyInsets,
  keyboard: applyKeyboard,
}

const prevent = (e: Event) => e.preventDefault()
for (const e of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick', 'dragstart']) document.addEventListener(e, prevent, { passive: false })
document.addEventListener('contextmenu', (e) => {
  if (!(e.target instanceof HTMLInputElement)) e.preventDefault()
})
document.addEventListener('selectstart', (e) => {
  if (!(e.target instanceof HTMLInputElement)) e.preventDefault()
})
// Keep the page itself from scrolling when the keyboard opens.
window.addEventListener('scroll', () => {
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0)
})
document.addEventListener('input', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type === 'range') platform.haptic('tick')
})
document.addEventListener('click', (e) => {
  const b = e.target instanceof Element ? e.target.closest('button') : null
  if (b && !b.disabled && b.matches('.toggle, .seg button, .chip, .pack-toggle, .setting-row, .icon-btn, .btn-ghost')) platform.haptic('select')
})
window.addEventListener('error', (e) => send({ t: 'log', text: String(e.message) }))
window.addEventListener('unhandledrejection', (e) => send({ t: 'log', text: String(e.reason) }))

/**
 * When iOS restarts WebKit's GPU process, every cached canvas comes back blank
 * and no event says so. A probe pixel notices, and the shell reloads the game
 * with the running match.
 */
const probe = document.createElement('canvas')
probe.width = probe.height = 1
const probeCtx = probe.getContext('2d')
probeCtx?.fillRect(0, 0, 1, 1)
const probeAlpha = () => probeCtx?.getImageData(0, 0, 1, 1).data[3]
const armed = probeAlpha() === 255
const watch = window.setInterval(() => {
  if (!armed || isPaused() || probeAlpha() !== 0) return
  clearInterval(watch)
  flushMatch()
  send({ t: 'reload' })
}, 2000)

applyInsets(boot.insets)
startViewport()

const fonts = ['400 16px Inter', '700 16px Inter', '700 16px "JetBrains Mono"', '700 16px Outfit', '16px "Russo One"']
const loaded = Promise.race([Promise.all(fonts.map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 800))]).catch(() => {})

void loaded.then(() => {
  createRoot(document.getElementById('root')!).render(
    <>
      <App />
      <WeaponCardHost />
    </>,
  )
  // Reveal once the menu has painted its first frames.
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => send({ t: 'ready' }))))
})
