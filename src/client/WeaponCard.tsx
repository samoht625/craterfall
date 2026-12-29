import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { weaponInfo } from '../shared/weaponinfo'
import { weapon } from '../shared/weapons'
import { iconColor } from './armory'
import { CategoryPill, PackTag } from './ui'
import { viewport } from './viewport'
import { WeaponIcon } from './WeaponIcon'

interface Open {
  id: string
  anchor: HTMLElement
  touch: boolean
}

let open: Open | null = null
const subs = new Set<() => void>()
function set(next: Open | null) {
  if (open === next || (open && next && open.id === next.id && open.anchor === next.anchor && open.touch === next.touch)) return
  open = next
  for (const fn of subs) fn()
}
const subscribe = (fn: () => void) => {
  subs.add(fn)
  return () => void subs.delete(fn)
}

/**
 * Props that attach the weapon card to an element.
 * `above` prefers placing the card over the element; `tap` opens it on a touch tap.
 */
export function weaponCard(id: string | undefined, o: { above?: boolean; tap?: boolean } = {}) {
  if (!id) return {}
  return { 'data-wcard': id, 'data-wcard-above': o.above ? '' : undefined, 'data-wcard-tap': o.tap ? '' : undefined }
}

/** Touch-only button that opens the card for its weapon. */
export function WeaponInfoButton({ id, standalone = false }: { id: string; standalone?: boolean }) {
  const label = `Details for ${weapon(id).name}`
  if (standalone)
    return (
      <button type="button" className="winfo winfo-solo" data-winfo={id} aria-label={label}>
        i
      </button>
    )
  return (
    <span className="winfo" data-winfo={id} role="button" aria-label={label}>
      i
    </span>
  )
}

export function WeaponCard({ id }: { id: string }) {
  const d = weapon(id)
  const info = weaponInfo(d)
  return (
    <div className="wcard" role="tooltip" id="weapon-card" data-testid="weapon-card" style={{ ['--c' as string]: iconColor(id) } as CSSProperties}>
      <div className="wcard-head">
        <WeaponIcon id={id} size={40} />
        <div className="min-w-0 flex-1">
          <div className="head truncate text-[15px] text-white">{d.name}</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <CategoryPill id={id} />
            <PackTag id={id} />
          </div>
        </div>
      </div>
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
  )
}

const anchorOf = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>('[data-wcard]') : null)
const HOLD_MS = 420

/** Listens for weapon hovers and touch gestures and renders the one shared card. */
export function WeaponCardHost() {
  const cur = useSyncExternalStore(subscribe, () => open)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let hover: HTMLElement | null = null
    let hoverTimer = 0
    let holdTimer = 0
    let holdStart: { x: number; y: number } | null = null
    let swallow = false
    let dismissed: HTMLElement | null = null
    let still: { x: number; y: number } | null = null

    const show = (el: HTMLElement, touch: boolean, id = el.dataset.wcard) => {
      if (id && el.isConnected) set({ id, anchor: el, touch })
    }
    const stopHover = () => {
      clearTimeout(hoverTimer)
      hover = null
      if (open && !open.touch) set(null)
    }
    const stopHold = () => {
      clearTimeout(holdTimer)
      holdStart = null
    }

    const move = (e: PointerEvent) => {
      if (holdStart && Math.hypot(e.clientX - holdStart.x, e.clientY - holdStart.y) > 10) stopHold()
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return
      if (e.buttons) return
      if (still) {
        if (Math.hypot(e.clientX - still.x, e.clientY - still.y) < 4) return
        still = null
      }
      const el = anchorOf(e.target)
      if (el === dismissed) return
      dismissed = null
      if (!el) return stopHover()
      if (el === hover) {
        if (open?.anchor === el && open.id !== el.dataset.wcard) show(el, false)
        return
      }
      clearTimeout(hoverTimer)
      hover = el
      if (open && !open.touch) show(el, false)
      else hoverTimer = window.setTimeout(() => show(el, false), 110)
    }
    const leave = (e: PointerEvent) => {
      if (!e.relatedTarget && e.pointerType === 'mouse') stopHover()
    }
    const down = (e: PointerEvent) => {
      swallow = false
      const el = anchorOf(e.target)
      const t = e.target instanceof Element ? e.target : null
      if (t?.closest('[data-winfo]')) return
      if (open?.touch) {
        set(null)
        if (t?.closest('.wcard-pos')) {
          swallow = true
          e.stopPropagation()
          return
        }
      }
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        dismissed = el
        still = { x: e.clientX, y: e.clientY }
        stopHover()
        return
      }
      if (!el) return
      holdStart = { x: e.clientX, y: e.clientY }
      holdTimer = window.setTimeout(() => {
        holdStart = null
        swallow = true
        show(el, true)
      }, HOLD_MS)
    }
    const up = () => stopHold()
    const click = (e: MouseEvent) => {
      if (swallow) {
        swallow = false
        e.stopPropagation()
        e.preventDefault()
        return
      }
      const t = e.target instanceof Element ? e.target : null
      const info = t?.closest<HTMLElement>('[data-winfo]')
      if (info) {
        e.stopPropagation()
        e.preventDefault()
        const el = anchorOf(info) ?? info
        set(open?.anchor === el && open.id === info.dataset.winfo && open.touch ? null : { id: info.dataset.winfo!, anchor: el, touch: true })
        return
      }
      const el = anchorOf(t)
      if (el?.hasAttribute('data-wcard-tap') && (e as PointerEvent).pointerType !== 'mouse' && matchMedia('(hover: none), (pointer: coarse)').matches) show(el, true)
    }
    const menu = (e: Event) => {
      if (anchorOf(e.target) && (open?.touch || holdStart)) e.preventDefault()
    }
    const scroll = () => {
      stopHold()
      if (open && !open.touch) stopHover()
    }
    const key = (e: KeyboardEvent) => {
      if (open && (e.key === 'Escape' || e.key === ' ')) {
        dismissed = open.anchor
        still = null
        clearTimeout(hoverTimer)
        hover = null
        set(null)
      }
    }
    const focus = (e: FocusEvent) => {
      const el = anchorOf(e.target)
      if (el && el.matches(':focus-visible')) show(el, false)
    }
    const blur = (e: FocusEvent) => {
      if (open && !open.touch && anchorOf(e.target) === open.anchor && hover !== open.anchor) set(null)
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
    document.addEventListener('pointerup', up, o)
    document.addEventListener('pointercancel', up, o)
    document.addEventListener('click', click, o)
    document.addEventListener('contextmenu', menu, o)
    document.addEventListener('scroll', scroll, o)
    document.addEventListener('keydown', key, o)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', blur)
    window.addEventListener('resize', resize)
    return () => {
      clearTimeout(hoverTimer)
      stopHold()
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerover', move)
      document.removeEventListener('pointerout', leave)
      document.removeEventListener('pointerdown', down, o)
      document.removeEventListener('pointerup', up, o)
      document.removeEventListener('pointercancel', up, o)
      document.removeEventListener('click', click, o)
      document.removeEventListener('contextmenu', menu, o)
      document.removeEventListener('scroll', scroll, o)
      document.removeEventListener('keydown', key, o)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('focusout', blur)
      window.removeEventListener('resize', resize)
    }
  }, [])

  useLayoutEffect(() => {
    if (!cur || !box.current) return
    const el = box.current
    place(el, cur.anchor, cur.touch)
    const watch = window.setInterval(() => {
      if (!cur.anchor.isConnected || !cur.anchor.getClientRects().length) set(null)
      else if (!cur.touch && cur.anchor.dataset.wcard && cur.anchor.dataset.wcard !== cur.id) set({ ...cur, id: cur.anchor.dataset.wcard })
    }, 150)
    return () => clearInterval(watch)
  }, [cur])

  if (!cur) return null
  return createPortal(
    <div ref={box} className={`wcard-pos ${cur.touch ? 'touch' : ''}`}>
      <WeaponCard id={cur.id} />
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
  const scale = Math.min(1, (bottom - top) / h0, (right - left) / w0)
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
    const x = onLeft ? cx(Math.max(left, (left + fold - 22) / 2 - w / 2)) : cx((fold + 22 + right) / 2 - w / 2)
    el.style.transform = `translate(${x}px, ${cy((top + bottom - h) / 2)}px) scale(${scale})`
    return
  }

  const ceiling = Math.min(a.top, anchor.closest('.console')?.getBoundingClientRect().top ?? a.top)
  const above: [number, number] | null = ceiling - gap - h >= top ? [midX, ceiling - gap - h] : null
  const below: [number, number] | null = a.bottom + gap + h <= bottom ? [midX, a.bottom + gap] : null
  const toRight: [number, number] | null = a.right + gap + w <= right ? [a.right + gap, midY] : null
  const toLeft: [number, number] | null = a.left - gap - w >= left ? [a.left - gap - w, midY] : null
  const sides = a.left + a.width / 2 < window.innerWidth / 2 ? [toRight, toLeft] : [toLeft, toRight]
  const order = anchor.hasAttribute('data-wcard-above') || touch ? [above, below, ...sides] : [...sides, below, above]
  let at = order.find((p) => p)
  if (!at) at = [midX, a.top + a.height / 2 > window.innerHeight / 2 ? top : bottom - h]
  el.style.transform = `translate(${Math.round(at[0])}px, ${Math.round(at[1])}px) scale(${scale})`
}
