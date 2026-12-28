import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react'
import { VOLLEYS, isBuried, pivot, winner } from '../shared/game'
import { weapon } from '../shared/weapons'
import { audio } from './audio'
import type { MatchController } from './controller'
import { Renderer, TEAM } from './renderer'
import { WeaponIcon } from './WeaponIcon'

function Repeat({ onStep, disabled, label, children }: { onStep: () => void; disabled: boolean; label: string; children: string }) {
  const timer = useRef<number | null>(null)
  const fn = useRef(onStep)
  fn.current = onStep
  const stop = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => stop, [])
  return (
    <button
      className="step touch-none"
      aria-label={label}
      disabled={disabled}
      onPointerDown={(e) => {
        e.preventDefault()
        fn.current()
        const again = (d: number) => {
          timer.current = window.setTimeout(() => {
            fn.current()
            again(60)
          }, d)
        }
        again(350)
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => {
        if (e.key === 'Enter') fn.current()
      }}
    >
      {children}
    </button>
  )
}

export function MuteButton() {
  const [muted, setMuted] = useState(audio.muted)
  return (
    <button
      className="step text-sm"
      aria-label={muted ? 'Unmute' : 'Mute'}
      title={muted ? 'Unmute' : 'Mute'}
      onClick={() => {
        audio.setMuted(!muted)
        setMuted(!muted)
      }}
    >
      {muted ? '🔇' : '🔊'}
    </button>
  )
}

interface Props {
  ctl: MatchController
  onExit: () => void
  onRematch: () => void
  rematchLabel?: string
  rematchDisabled?: boolean
  onReset?: () => void
  status?: string
}

export function Battle({ ctl, onExit, onRematch, rematchLabel = 'Rematch', rematchDisabled, onReset, status }: Props) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion)
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<Renderer | null>(null)
  const dragging = useRef(false)
  const [picker, setPicker] = useState(false)

  useEffect(() => {
    const cv = canvas.current!
    const box = wrap.current!
    const r = new Renderer(cv)
    renderer.current = r
    const ro = new ResizeObserver(() => r.resize(box.clientWidth, box.clientHeight))
    ro.observe(box)
    r.resize(box.clientWidth, box.clientHeight)
    let raf = 0
    let last = performance.now()
    let acc = 0
    const loop = (now: number) => {
      acc = Math.min(acc + now - last, 100)
      last = now
      while (acc >= 1000 / 60) {
        acc -= 1000 / 60
        const sim = ctl.tick()
        if (sim && sim.events.length) {
          const evs = sim.events.splice(0)
          r.handle(evs)
          if (evs.some((e) => e.type === 'score')) ctl.changed()
        }
      }
      r.frame({ state: ctl.state, sim: ctl.sim, aim: { angle: ctl.angle, power: ctl.power }, showArc: ctl.canAct || dragging.current })
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    ctl.resume()
    const prevent = (e: Event) => e.preventDefault()
    cv.addEventListener('touchmove', prevent, { passive: false })
    cv.addEventListener('gesturestart', prevent)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      ctl.dispose()
      cv.removeEventListener('touchmove', prevent)
      cv.removeEventListener('gesturestart', prevent)
    }
  }, [ctl])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type === 'text') return
      const big = e.shiftKey ? 5 : 1
      switch (e.key) {
        case 'ArrowLeft':
          ctl.setAim(ctl.angle + big, ctl.power)
          break
        case 'ArrowRight':
          ctl.setAim(ctl.angle - big, ctl.power)
          break
        case 'ArrowUp':
          ctl.setAim(ctl.angle, ctl.power + big)
          break
        case 'ArrowDown':
          ctl.setAim(ctl.angle, ctl.power - big)
          break
        case ',':
          ctl.move(-1)
          break
        case '.':
          ctl.move(1)
          break
        case 'a':
        case 'A':
          ctl.cycleWeapon(-1)
          break
        case 'z':
        case 'Z':
          ctl.cycleWeapon(1)
          break
        case ' ':
          if (!e.repeat) ctl.fire()
          break
        case 'Escape':
          setPicker(false)
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ctl])

  const aimAt = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = renderer.current
    if (!r || !ctl.canAct) return
    const rect = e.currentTarget.getBoundingClientRect()
    const w = r.toWorld(e.clientX - rect.left, e.clientY - rect.top)
    const p = pivot(ctl.state.tanks[ctl.state.turn])
    const dx = w.x - p.x
    const dy = p.y - w.y
    const dist = Math.hypot(dx, dy)
    if (dist < 6) return
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI
    ctl.setAim(angle, dist / 2.4)
  }

  const s = ctl.state
  const active = s.tanks[s.turn]
  const can = ctl.canAct
  const cur = ctl.weapon ? weapon(ctl.weapon) : null
  const volley = Math.min(VOLLEYS, Math.floor(s.shots / 2) + 1)
  const win = winner(s)
  const buried = can && isBuried(s, s.turn)

  return (
    <div className="safe relative flex h-full flex-col bg-slate-950" data-testid="battle">
      <div className="hud flex items-center gap-2 px-2 py-1.5">
        <button className="step text-sm" aria-label="Menu" onClick={onExit}>
          ✕
        </button>
        {[0, 1].map((i) => (
          <div key={i} className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl px-3 py-1 ${s.turn === i && !s.over ? 'bg-white/15 ring-2' : 'bg-white/5'}`} style={{ ['--tw-ring-color' as string]: TEAM[i] }}>
            <span className="truncate text-sm font-bold" style={{ color: TEAM[i] }}>
              {s.tanks[i].name}
            </span>
            <span className="text-lg font-black tabular-nums" data-testid={`score-${i}`}>
              {s.tanks[i].score}
            </span>
          </div>
        ))}
        <MuteButton />
      </div>

      <div ref={wrap} className="relative min-h-0 flex-1 overflow-hidden">
        <canvas
          ref={canvas}
          className="absolute inset-0 h-full w-full touch-none"
          style={{ cursor: can ? 'crosshair' : 'default' }}
          onPointerDown={(e) => {
            if (!ctl.canAct) return
            dragging.current = true
            e.currentTarget.setPointerCapture(e.pointerId)
            aimAt(e)
          }}
          onPointerMove={(e) => dragging.current && aimAt(e)}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
        />
        <div className="pointer-events-none absolute inset-x-0 top-2 flex flex-wrap items-start justify-center gap-2 px-2 text-xs font-bold sm:text-sm">
          <span className="rounded-full bg-slate-950/60 px-3 py-1" style={{ color: TEAM[s.turn] }} data-testid="turn">
            {s.practice ? 'Target Practice' : `${active.name}'s turn · Volley ${volley}/${VOLLEYS}`}
          </span>
          {s.options.wind && (
            <span className="rounded-full bg-slate-950/60 px-3 py-1 text-sky-200" data-testid="wind">
              Wind {s.wind < 0 ? '←' : s.wind > 0 ? '→' : '·'} {Math.abs(s.wind)}
            </span>
          )}
          {status && <span className="rounded-full bg-amber-500/90 px-3 py-1 text-slate-950">{status}</span>}
          {ctl.notice && <span className="rounded-full bg-rose-500/90 px-3 py-1 text-white">{ctl.notice}</span>}
          {buried && <span className="rounded-full bg-amber-800/90 px-3 py-1 text-amber-100">Buried! Dig out or blast free</span>}
        </div>
        {onReset && (
          <button className="btn btn-ghost absolute right-2 bottom-2 bg-slate-950/70 px-3 py-1.5 text-xs" onClick={onReset}>
            Reset Terrain
          </button>
        )}
      </div>

      <div className="dock border-t border-white/10 bg-slate-900 px-2 py-2">
        <div className="mx-auto grid max-w-6xl grid-cols-2 items-center gap-2 min-[700px]:grid-cols-[1fr_1fr_auto_auto_auto]">
          <div className="flex items-center gap-1.5">
            <Repeat label="Angle left" disabled={!can} onStep={() => ctl.setAim(ctl.angle + 1, ctl.power)}>
              ↺
            </Repeat>
            <div className="min-w-0 flex-1 text-center">
              <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Angle</div>
              <div className="text-lg leading-tight font-black tabular-nums" data-testid="angle">
                {ctl.angle}°
              </div>
            </div>
            <Repeat label="Angle right" disabled={!can} onStep={() => ctl.setAim(ctl.angle - 1, ctl.power)}>
              ↻
            </Repeat>
          </div>
          <div className="flex items-center gap-1.5">
            <Repeat label="Less power" disabled={!can} onStep={() => ctl.setAim(ctl.angle, ctl.power - 1)}>
              −
            </Repeat>
            <div className="min-w-0 flex-1 text-center">
              <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                Power <span className="text-sm text-white tabular-nums">{ctl.power}</span>
              </div>
              <input aria-label="Power" className="block h-6 w-full" type="range" min={0} max={100} value={ctl.power} disabled={!can} onChange={(e) => ctl.setAim(ctl.angle, Number(e.target.value))} />
            </div>
            <Repeat label="More power" disabled={!can} onStep={() => ctl.setAim(ctl.angle, ctl.power + 1)}>
              +
            </Repeat>
          </div>
          <button className="flex min-w-0 cursor-pointer items-center gap-2 rounded-xl bg-white/10 p-1.5 text-left disabled:opacity-50 min-[700px]:w-40 lg:w-52" disabled={!can || !cur} onClick={() => setPicker(true)} data-testid="weapon-button">
            {cur && <WeaponIcon id={cur.id} size={22} />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{cur?.name ?? '—'}</span>
              <span className="block text-[10px] text-slate-400">{s.practice ? 'All weapons' : `${active.weapons.length} left`} ▴</span>
            </span>
          </button>
          <div className="flex items-center justify-between gap-1.5 min-[700px]:justify-start">
            <button className="step" aria-label="Move left" disabled={!can || active.moves === 0} onClick={() => ctl.move(-1)}>
              ◀
            </button>
            <span className="text-center text-[10px] leading-tight font-bold text-slate-400 uppercase">
              Moves
              <span className="mx-auto mt-0.5 block w-6 rounded-full bg-white/15 text-xs text-white">{s.practice ? '∞' : active.moves}</span>
            </span>
            <button className="step" aria-label="Move right" disabled={!can || active.moves === 0} onClick={() => ctl.move(1)}>
              ▶
            </button>
          </div>
          <button
            className="btn fire col-span-2 bg-gradient-to-b from-red-500 to-red-700 py-3 text-xl font-black tracking-widest text-white shadow-lg shadow-red-950/60 hover:from-red-400 min-[700px]:col-span-1 min-[700px]:px-5 lg:px-8"
            disabled={!can}
            onClick={() => ctl.fire()}
            data-testid="fire"
          >
            {ctl.sim || ctl.pending ? '…' : can ? 'FIRE' : ctl.isCpuTurn ? 'CPU AIMING' : 'WAIT'}
          </button>
          {cur && <p className="order-first col-span-2 truncate text-center text-xs text-slate-400 min-[700px]:hidden">{cur.desc}</p>}
        </div>
      </div>

      {picker && can && (
        <div className="absolute inset-0 z-20 flex items-end justify-center bg-black/50" onClick={() => setPicker(false)}>
          <div className="panel max-h-[70%] w-full max-w-2xl overflow-y-auto rounded-b-none bg-slate-900 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-black">Choose weapon</h2>
              <button className="step text-sm" aria-label="Close" onClick={() => setPicker(false)}>
                ✕
              </button>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {active.weapons.map((id) => {
                const w = weapon(id)
                return (
                  <button
                    key={id}
                    title={w.desc}
                    onClick={() => {
                      ctl.selectWeapon(id)
                      setPicker(false)
                    }}
                    className={`flex cursor-pointer items-center gap-2 rounded-xl p-2 text-left ${id === ctl.weapon ? 'bg-orange-500/25 ring-1 ring-orange-400' : 'bg-white/5 hover:bg-white/10'}`}
                  >
                    <WeaponIcon id={id} size={22} />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold">{w.name}</span>
                      <span className="block truncate text-xs text-slate-400">{w.desc}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {s.over && !ctl.sim && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 p-4" data-testid="game-over">
          <div className="panel w-full max-w-sm p-6 text-center">
            <h2 className="text-3xl font-black" style={{ color: win === null ? '#fff' : TEAM[win] }}>
              {win === null ? "It's a tie!" : `${s.tanks[win].name} wins!`}
            </h2>
            <p className="mt-2 text-xl font-bold tabular-nums">
              <span style={{ color: TEAM[0] }}>{s.tanks[0].score}</span> – <span style={{ color: TEAM[1] }}>{s.tanks[1].score}</span>
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <button className="btn btn-primary" disabled={rematchDisabled} onClick={onRematch}>
                {rematchLabel}
              </button>
              <button className="btn btn-ghost" onClick={onExit}>
                Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
