import { useEffect, useRef, useState } from 'react'
import { audio } from './audio'
import { category, categoryColor } from './armory'
import { Icon } from './icons'

export function MuteButton() {
  const [muted, setMuted] = useState(audio.muted)
  return (
    <button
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
