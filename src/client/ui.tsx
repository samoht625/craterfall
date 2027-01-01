import { useEffect, useRef, useState } from 'react'
import { weaponInfo } from '../shared/weaponinfo'
import { weapon } from '../shared/weapons'
import { audio } from './audio'
import { category, categoryColor, iconColor, packOf } from './armory'
import { TEAM } from './gfx/biome'
import { drawTank } from './gfx/tank'
import { Icon } from './icons'
import { platform } from './platform'
import { useSettings } from './settings'
import { WeaponIcon } from './WeaponIcon'

export function MuteButton() {
  const { muted } = useSettings()
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={muted ? 'Unmute' : 'Mute'}
      title={muted ? 'Unmute' : 'Mute'}
      onClick={() => audio.setMuted(!muted)}
    >
      <Icon name={muted ? 'mute' : 'sound'} />
    </button>
  )
}

export function CategoryPill({ id }: { id: string }) {
  return (
    <span className="pill" style={{ ['--c' as string]: categoryColor(id) }}>
      {category(id)}
    </span>
  )
}

export function PackTag({ id }: { id: string }) {
  const p = packOf(id)
  return (
    <span className="pack-tag" style={{ ['--c' as string]: p.color }}>
      {p.name}
    </span>
  )
}

/** Drawn portrait of a team's tank for menus and consoles. */
export function TankPortrait({ i, width = 96, angle, className = '', right = i === 1 }: { i: number; width?: number; angle?: number; className?: string; right?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const height = Math.round(width * 0.62)
  const a = angle ?? (right ? 152 : 28)
  const color = TEAM[i]
  useEffect(() => {
    const cv = ref.current!
    // iPad layouts draw portraits larger than their nominal size.
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * (platform.tablet ? 1.5 : 1)
    const w = Math.round(width * dpr)
    const h = Math.round(height * dpr)
    if (cv.width !== w) cv.width = w
    if (cv.height !== h) cv.height = h
    const c = cv.getContext('2d')!
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, width, height)
    const scale = width / 52
    drawTank(c, i, { x: width / 2, y: height - 2.5 * scale, tilt: 0, angle: a, recoil: 0, hit: 0, roll: 0, scale, time: 20, facing: right ? -1 : 1, wind: right ? -2 : 2, lamp: 0.4 })
  }, [i, right, color, width, height, a])
  return <canvas ref={ref} className={className} style={{ width, height }} aria-hidden />
}

/** Stats and description for one weapon. */
export function WeaponDetail({ id, compact }: { id: string; compact?: boolean }) {
  const w = weapon(id)
  const info = weaponInfo(w)
  return (
    <div key={id} className={`wdetail fade ${compact ? 'compact' : ''}`} style={{ ['--c' as string]: iconColor(id) }}>
      <WeaponIcon id={id} size={compact ? 40 : 56} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="head truncate text-[15px] text-white sm:text-base">{w.name}</span>
          <CategoryPill id={id} />
          <PackTag id={id} />
        </div>
        <p className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-slate-300">{info.about}</p>
      </div>
      {!compact && (
        <div className="wstats">
          <span>
            <b className="num">{info.perHit}</b>
            Per hit
          </span>
          <span title={info.totalNote}>
            <b className="num">{info.total}</b>
            Max total
          </span>
          <span>
            <b className="num">{info.radius}</b>
            {info.radiusLabel}
          </span>
        </div>
      )}

    </div>
  )
}

export function Counter({ value, from: initial = value, ms = 500, delay = 0 }: { value: number; from?: number; ms?: number; delay?: number }) {
  const [shown, setShown] = useState(initial)
  const from = useRef(initial)
  useEffect(() => {
    const start = from.current
    if (start === value) return
    const t0 = performance.now() + delay
    let raf = 0
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - t0) / ms))
      const v = Math.round(start + (value - start) * (1 - (1 - t) ** 3))
      from.current = v
      setShown(v)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, ms, delay])
  return <>{shown}</>
}
