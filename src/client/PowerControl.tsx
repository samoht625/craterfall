import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type SyntheticEvent } from 'react'
import { Icon } from './icons'

const isolate = (e: SyntheticEvent) => e.stopPropagation()

/** Keeps a press that began on one power control from reaching any other. */
const guard = {
  onPointerUp: isolate,
  onPointerMove: isolate,
  onClick: isolate,
  onContextMenu: (e: SyntheticEvent) => e.preventDefault(),
}

/**
 * Mobile browsers snap a touch that lands in a gap onto the nearest control.
 * Only accept a press whose actual position is inside the control.
 */
function outside(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect()
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
}

function PowerStep({ label, icon, disabled, onStep }: { label: string; icon: 'minus' | 'plus'; disabled: boolean; onStep: () => void }) {
  const timer = useRef<number | null>(null)
  const pointer = useRef<number | null>(null)
  const fn = useRef(onStep)
  fn.current = onStep
  const [held, setHeld] = useState(false)
  const stop = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    pointer.current = null
    setHeld(false)
  }
  useEffect(() => stop, [])
  useEffect(() => {
    if (disabled) stop()
  }, [disabled])
  const release = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (pointer.current === e.pointerId) stop()
  }
  return (
    <button
      type="button"
      className={`step power-step ${icon} ${held ? 'held' : ''}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      {...guard}
      onPointerDown={(e) => {
        e.stopPropagation()
        if (disabled || pointer.current !== null || e.button !== 0 || outside(e)) return
        e.preventDefault()
        pointer.current = e.pointerId
        e.currentTarget.setPointerCapture(e.pointerId)
        setHeld(true)
        fn.current()
        const again = (delay: number) => {
          timer.current = window.setTimeout(() => {
            fn.current()
            again(90)
          }, delay)
        }
        again(400)
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !disabled) fn.current()
      }}
    >
      <Icon name={icon} size={18} stroke={3} />
    </button>
  )
}

function PowerMeter({ power, disabled, onChange }: { power: number; disabled: boolean; onChange: (p: number) => void }) {
  const rail = useRef<HTMLDivElement>(null)
  const pointer = useRef<number | null>(null)
  const grab = useRef(0)
  const [dragging, setDragging] = useState(false)
  const valueAt = (x: number) => {
    const r = rail.current!.getBoundingClientRect()
    return Math.max(0, Math.min(100, Math.round(((x - r.left) / r.width) * 100)))
  }
  const end = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    if (pointer.current !== e.pointerId) return
    pointer.current = null
    setDragging(false)
  }
  useEffect(() => {
    if (disabled) {
      pointer.current = null
      setDragging(false)
    }
  }, [disabled])
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    if (disabled || pointer.current !== null || e.button !== 0 || outside(e)) return
    e.preventDefault()
    pointer.current = e.pointerId
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    // Grabbing the thumb keeps its offset so the value does not jump.
    const r = rail.current!.getBoundingClientRect()
    const thumbX = r.left + (r.width * power) / 100
    const onThumb = Math.abs(e.clientX - thumbX) <= 12
    grab.current = onThumb ? e.clientX - thumbX : 0
    if (!onThumb) onChange(valueAt(e.clientX))
  }
  return (
    <div className={`power-meter ${disabled ? 'off' : ''} ${dragging ? 'dragging' : ''}`} style={{ '--p': power / 100 } as CSSProperties} data-testid="power-meter">
      <div className="power-readout" aria-hidden>
        <span className="lbl">Power</span>
        <span className="power-val num" data-testid="power">
          {power}
        </span>
      </div>
      <div
        className="power-bar"
        role="slider"
        aria-label="Power"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={power}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : 0}
        {...guard}
        onPointerDown={down}
        onPointerMove={(e) => {
          e.stopPropagation()
          if (pointer.current !== e.pointerId) return
          onChange(valueAt(e.clientX - grab.current))
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        <div className="power-track" aria-hidden>
          <div className="power-fill" />
        </div>
        <div className="power-rail" ref={rail} aria-hidden>
          <i className="power-thumb" />
        </div>
      </div>
    </div>
  )
}

interface Props {
  power: number
  disabled: boolean
  onStep: (delta: 1 | -1) => void
  onChange: (power: number) => void
}

export function PowerControl({ power, disabled, onStep, onChange }: Props) {
  return (
    <div className="inst inst-power" style={{ gridArea: 'power' }} role="group" aria-label="Power control" onPointerDown={isolate} {...guard}>
      <div className="power-row">
        <PowerStep label="Less power" icon="minus" disabled={disabled} onStep={() => onStep(-1)} />
        <PowerMeter power={power} disabled={disabled} onChange={onChange} />
        <PowerStep label="More power" icon="plus" disabled={disabled} onStep={() => onStep(1)} />
      </div>
    </div>
  )
}
