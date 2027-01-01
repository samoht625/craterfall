import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { weaponInfo } from '../shared/weaponinfo'
import { weapon } from '../shared/weapons'
import { iconColor } from './armory'
import { Icon } from './icons'
import { platform } from './platform'
import { CategoryPill, PackTag } from './ui'
import { viewport } from './viewport'
import { WeaponIcon } from './WeaponIcon'

interface Open {
  id: string
  anchor: HTMLElement
  pinned: boolean
}

let open: Open | null = null
const subs = new Set<() => void>()
function set(next: Open | null) {
  if (open === next || (open && next && open.id === next.id && open.anchor === next.anchor && open.pinned === next.pinned)) return
  open = next
  for (const fn of subs) fn()
}
const subscribe = (fn: () => void) => {
  subs.add(fn)
  return () => void subs.delete(fn)
}

const TOUCH = '(hover: none), (pointer: coarse)'
const subscribeTouch = (fn: () => void) => {
  const m = matchMedia(TOUCH)
  m.addEventListener('change', fn)
  return () => m.removeEventListener('change', fn)
}
/** Whether the primary pointer is a finger. */
export const useTouch = () => useSyncExternalStore(subscribeTouch, () => platform.native || matchMedia(TOUCH).matches)

/** Props that show the weapon card while a mouse hovers the element. */
export function weaponCard(id: string | undefined, above = false) {
  if (!id) return {}
  return { 'data-wcard': id, 'data-wcard-above': above ? '' : undefined }
}

/** Labeled console button that pins the card open until the next tap. */
export function WeaponInfoButton({ id }: { id: string }) {
  const cur = useSyncExternalStore(subscribe, () => open)
  return (
    <button
      type="button"
      className="winfo"
      data-winfo=""
      data-testid="weapon-details"
      aria-label={`Details for ${weapon(id).name}`}
      aria-expanded={!!cur?.pinned}
      onClick={(e) => set(open?.pinned ? null : { id, anchor: e.currentTarget, pinned: true })}
    >
      <Icon name="book" size={13} />
      Details
    </button>
  )
}

export function WeaponCard({ id, action, onClose, footer, docked }: { id: string; action?: ReactNode; onClose?: () => void; footer?: ReactNode; docked?: boolean }) {
  const d = weapon(id)
  const info = weaponInfo(d)
  return (
    <div className={`wcard ${action || onClose || docked ? 'docked' : ''}`} role="region" aria-label={`${d.name} details`} data-testid="weapon-card" style={{ ['--c' as string]: iconColor(id) } as CSSProperties}>
      <div className="wcard-head">
        <WeaponIcon id={id} size={52} />
        <div className="min-w-0 flex-1">
          <div className="head truncate text-[15px] text-white">{d.name}</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <CategoryPill id={id} />
            <PackTag id={id} />
          </div>
        </div>
        {onClose && (
          <button type="button" className="icon-btn wcard-close" aria-label="Hide details" onClick={onClose}>
            <Icon name="close" size={14} />
          </button>
        )}
      </div>
      <div className="wcard-body scroll-thin">
        <p className="wcard-about">{info.about}</p>
        <dl className="wcard-stats">
          <div>
            <dt>Per hit</dt>
            <dd className="num">{info.perHit}</dd>
            <small>{info.perHit === '0' ? 'utility' : 'points'}</small>
          </div>
          <div>
            <dt>Max total</dt>
            <dd className="num">{info.total}</dd>
            <small>{info.totalNote}</small>
          </div>
          <div>
            <dt>{info.radiusLabel}</dt>
            <dd className="num">{info.radius}</dd>
            <small>{info.radius === 'None' ? 'no area hit' : 'map units'}</small>
          </div>
        </dl>
        <dl className="wcard-rows">
          <div>
            <dt>Projectiles</dt>
            <dd>{info.shots}</dd>
          </div>
          <div>
            <dt>Terrain</dt>
            <dd>{info.terrain}</dd>
          </div>
        </dl>
        <ul className="wcard-tags">
          {info.tags.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
      {action && <div className="wcard-action">{action}</div>}
      {footer}
    </div>
  )
}

const anchorOf = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>('[data-wcard]') : null)

/** Listens for weapon hovers and renders the floating card. */
export function WeaponCardHost() {
  const cur = useSyncExternalStore(subscribe, () => open)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let hover: HTMLElement | null = null
    let hoverTimer = 0
    let swallow = false
    let dismissed: HTMLElement | null = null
    let still: { x: number; y: number } | null = null

    const show = (el: HTMLElement) => {
      const id = el.dataset.wcard
      if (id && el.isConnected) set({ id, anchor: el, pinned: false })
    }
    const stopHover = () => {
      clearTimeout(hoverTimer)
      hover = null
      if (open && !open.pinned) set(null)
    }
    const mouse = (e: PointerEvent) => e.pointerType === 'mouse' || e.pointerType === 'pen'

    const move = (e: PointerEvent) => {
      if (!mouse(e) || e.buttons || open?.pinned) return
      if (still) {
        if (Math.hypot(e.clientX - still.x, e.clientY - still.y) < 4) return
        still = null
      }
      const el = anchorOf(e.target)
      if (el === dismissed) return
      dismissed = null
      if (!el) return stopHover()
      if (el === hover) return
      clearTimeout(hoverTimer)
      hover = el
      if (open) show(el)
      else hoverTimer = window.setTimeout(() => show(el), 110)
    }
    const leave = (e: PointerEvent) => {
      if (!e.relatedTarget && mouse(e)) stopHover()
    }
    const down = (e: PointerEvent) => {
      swallow = false
      const t = e.target instanceof Element ? e.target : null
      if (t?.closest('[data-winfo]')) return
      if (open?.pinned) {
        set(null)
        if (t?.closest('.wcard-pos')) {
          swallow = true
          e.stopPropagation()
          return
        }
      }
      if (mouse(e)) {
        dismissed = anchorOf(t)
        still = { x: e.clientX, y: e.clientY }
        stopHover()
      } else stopHover()
    }
    const click = (e: MouseEvent) => {
      if (!swallow) return
      swallow = false
      e.stopPropagation()
      e.preventDefault()
    }
    const scroll = () => stopHover()
    const key = (e: KeyboardEvent) => {
      if (open && (e.key === 'Escape' || e.key === ' ')) {
        // Escape closes a pinned card and nothing else.
        if (open.pinned && e.key === 'Escape') e.preventDefault()
        dismissed = open.anchor
        still = null
        clearTimeout(hoverTimer)
        hover = null
        set(null)
      }
    }
    const focus = (e: FocusEvent) => {
      const el = anchorOf(e.target)
      if (el && e.target instanceof Element && e.target.matches(':focus-visible') && (platform.native ? document.documentElement.hasAttribute('data-keys') : !matchMedia(TOUCH).matches)) show(el)
    }
    const blur = (e: FocusEvent) => {
      if (open && !open.pinned && anchorOf(e.target) === open.anchor && hover !== open.anchor) set(null)
    }
    const resize = () => {
      stopHover()
      set(null)
    }

    const o = { capture: true }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerover', move)
    document.addEventListener('pointerout', leave)
    document.addEventListener('pointerdown', down, o)
    document.addEventListener('click', click, o)
    document.addEventListener('scroll', scroll, o)
    document.addEventListener('keydown', key, o)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', blur)
    window.addEventListener('resize', resize)
    return () => {
      clearTimeout(hoverTimer)
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerover', move)
      document.removeEventListener('pointerout', leave)
      document.removeEventListener('pointerdown', down, o)
      document.removeEventListener('click', click, o)
      document.removeEventListener('scroll', scroll, o)
      document.removeEventListener('keydown', key, o)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('focusout', blur)
      window.removeEventListener('resize', resize)
    }
  }, [])

  useLayoutEffect(() => {
    if (!cur || !box.current) return
    place(box.current, cur.anchor, cur.pinned)
    const watch = window.setInterval(() => {
      if (!cur.anchor.isConnected || !cur.anchor.getClientRects().length) set(null)
      else if (!cur.pinned && cur.anchor.dataset.wcard && cur.anchor.dataset.wcard !== cur.id) set({ ...cur, id: cur.anchor.dataset.wcard })
    }, 150)
    return () => clearInterval(watch)
  }, [cur])

  if (!cur) return null
  return createPortal(
    <div ref={box} className={`wcard-pos ${cur.pinned ? 'touch' : ''}`}>
      <WeaponCard id={cur.id} footer={cur.pinned && <div className="wcard-hint">Tap the card to close</div>} />
    </div>,
    document.body,
  )
}

function place(el: HTMLElement, anchor: HTMLElement, touch: boolean) {
  const v = viewport()
  const pad = 8
  const gap = 10
  const left = v.left + pad
  const right = v.left + v.width - pad
  const top = v.top + pad
  const bottom = v.top + v.height - pad
  const a = anchor.getBoundingClientRect()
  el.style.transform = 'none'
  const w0 = el.offsetWidth
  const h0 = el.offsetHeight
  const upright = v.layout === 'upright'
  const room = upright ? window.innerHeight / 2 - 30 - top : bottom - top
  const scale = Math.min(1, room / h0, (right - left) / w0)
  const w = w0 * scale
  const h = h0 * scale
  const cx = (x: number) => Math.max(left, Math.min(right - w, x))
  const cy = (y: number) => Math.max(top, Math.min(bottom - h, y))
  const midX = cx(a.left + a.width / 2 - w / 2)
  const midY = cy(a.top + a.height / 2 - h / 2)

  // On a folding screen, keep the card on the page opposite the tapped weapon.
  if (touch && v.layout === 'book') {
    const fold = window.innerWidth / 2
    const onLeft = a.left + a.width / 2 > fold
    const x = onLeft ? cx((left + fold - 22) / 2 - w / 2) : cx((fold + 22 + right) / 2 - w / 2)
    el.style.transform = `translate(${x}px, ${cy((top + bottom - h) / 2)}px) scale(${scale})`
    return
  }
  if (upright) {
    const y = a.top > window.innerHeight / 2 ? window.innerHeight / 2 - 22 - h : window.innerHeight / 2 + 22
    el.style.transform = `translate(${midX}px, ${y}px) scale(${scale})`
    return
  }

  const ceiling = Math.min(a.top, anchor.closest('.console')?.getBoundingClientRect().top ?? a.top)
  const above: [number, number] | null = ceiling - gap - h >= top ? [midX, ceiling - gap - h] : null
  const below: [number, number] | null = a.bottom + gap + h <= bottom ? [midX, a.bottom + gap] : null
  const toRight: [number, number] | null = a.right + gap + w <= right ? [a.right + gap, midY] : null
  const toLeft: [number, number] | null = a.left - gap - w >= left ? [a.left - gap - w, midY] : null
  const sides = a.left + a.width / 2 < window.innerWidth / 2 ? [toRight, toLeft] : [toLeft, toRight]
  const order = anchor.hasAttribute('data-wcard-above') || touch ? [above, below, ...sides] : [...sides, below, above]
  const at = order.find((p) => p) ?? [midX, a.top + a.height / 2 > window.innerHeight / 2 ? top : bottom - h]
  el.style.transform = `translate(${Math.round(at[0])}px, ${Math.round(at[1])}px) scale(${scale})`
}
