import { useEffect, useRef, useState } from 'react'
import { weapon } from '../shared/weapons'
import { audio } from './audio'
import { category, categoryColor, iconColor, packOf } from './armory'
import { drawTank } from './gfx/tank'
import { Icon } from './icons'
import { WeaponIcon } from './WeaponIcon'

export function MuteButton() {
  const [muted, setMuted] = useState(audio.muted)
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={muted ? 'Unmute' : 'Mute'}
      title={muted ? 'Unmute' : 'Mute'}
      onClick={() => {
        audio.setMuted(!muted)
        setMuted(!muted)
      }}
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
    <span className="pack-tag" style={{ ['--c' as string]: p.color }} title={p.mixed ? 'Later mobile expansions' : `${p.name} Pack`}>
      {p.mixed ? 'Mobile' : p.name}
    </span>
  )
}

/** Drawn portrait of a team's tank for menus and consoles. */
export function TankPortrait({ i, width = 96, angle, className = '' }: { i: number; width?: number; angle?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const height = Math.round(width * 0.62)
  const a = angle ?? (i === 0 ? 28 : 152)
  useEffect(() => {
    const cv = ref.current!
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    cv.width = Math.round(width * dpr)
    cv.height = Math.round(height * dpr)
    const c = cv.getContext('2d')!
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, width, height)
    const scale = width / 52
    drawTank(c, i, { x: width / 2, y: height - 2.5 * scale, tilt: 0, angle: a, recoil: 0, hit: 0, roll: 0, scale, time: 20, facing: i === 0 ? 1 : -1, wind: i === 0 ? 2 : -2, lamp: 0.4 })
  }, [i, width, height, a])
  return <canvas ref={ref} className={className} style={{ width, height }} aria-hidden />
}

/** Stats and description for one weapon. */
export function WeaponDetail({ id, compact }: { id: string; compact?: boolean }) {
  const w = weapon(id)
  return (
    <div key={id} className={`wdetail fade ${compact ? 'compact' : ''}`} style={{ ['--c' as string]: iconColor(id) }}>
      <WeaponIcon id={id} size={compact ? 40 : 56} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="head truncate text-[15px] text-white sm:text-base">{w.name}</span>
          <CategoryPill id={id} />
          <PackTag id={id} />
        </div>
        <p className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-slate-300">{w.desc}</p>
      </div>
      {!compact && (
        <div className="wstats">
          <span>
            <b className="num">{w.damage || '—'}</b>
            Power
          </span>
          <span>
            <b className="num">{w.radius}</b>
            Blast
          </span>
          <span className="rating" title={`Rating ${w.value}/10`}>
            <span className="flex gap-[2px]">
              {Array.from({ length: 10 }, (_, k) => (
                <i key={k} className={k < w.value ? 'on' : ''} />
              ))}
            </span>
            Rating
          </span>
        </div>
      )}
    </div>
  )
}

export function Counter({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    const start = from.current
    if (start === value) return
    const t0 = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / 500)
      const v = Math.round(start + (value - start) * (1 - (1 - t) ** 3))
      from.current = v
      setShown(v)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{shown}</>
}
