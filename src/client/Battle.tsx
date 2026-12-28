import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from 'react'
import { MAX_MOVES, VOLLEYS, isBuried, pivot, winner } from '../shared/game'
import { weapon } from '../shared/weapons'
import { categoryColor } from './armory'
import type { MatchController } from './controller'
import { Icon } from './icons'
import { rangeStyle } from './Options'
import { Renderer, TEAM } from './renderer'
import { CategoryPill, Counter, MuteButton } from './ui'
import { WeaponIcon } from './WeaponIcon'

function Repeat({ onStep, disabled, label, children }: { onStep: () => void; disabled: boolean; label: string; children: ReactNode }) {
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

function AngleDial({ angle, color, disabled, onChange }: { angle: number; color: string; disabled: boolean; onChange: (a: number) => void }) {
  const drag = useRef(false)
  const set = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const dx = e.clientX - (r.left + r.width / 2)
    const dy = r.top + r.height / 2 - e.clientY
    if (Math.hypot(dx, dy) > 3) onChange((Math.atan2(dy, dx) * 180) / Math.PI)
  }
  const a = (angle * Math.PI) / 180
  const x = 20 + Math.cos(a) * 13
  const y = 20 - Math.sin(a) * 13
  return (
    <svg
      width="40"
      height="40"
      viewBox="0 0 40 40"
      className={`shrink-0 touch-none ${disabled ? 'opacity-50' : 'cursor-grab'}`}
      aria-hidden
      onPointerDown={(e) => {
        if (disabled) return
        drag.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        set(e)
      }}
      onPointerMove={(e) => drag.current && set(e)}
      onPointerUp={() => (drag.current = false)}
      onPointerCancel={() => (drag.current = false)}
    >
      <circle cx="20" cy="20" r="18" fill="rgba(0,0,0,0.35)" stroke="rgba(255,255,255,0.12)" />
      {Array.from({ length: 12 }, (_, i) => {
        const t = (i / 12) * Math.PI * 2
        return <line key={i} x1={20 + Math.cos(t) * 15} y1={20 + Math.sin(t) * 15} x2={20 + Math.cos(t) * 17} y2={20 + Math.sin(t) * 17} stroke="rgba(255,255,255,0.25)" />
      })}
      <line x1="20" y1="20" x2={x} y2={y} stroke={color} strokeWidth="3" strokeLinecap="round" />
      <circle cx={x} cy={y} r="3" fill="#fff" stroke={color} strokeWidth="1.5" />
      <circle cx="20" cy="20" r="3" fill={color} />
    </svg>
  )
}

function WindMeter({ wind, on }: { wind: number; on: boolean }) {
  const mag = Math.abs(wind)
  return (
    <span className="hud-pill" data-testid="wind" title={on ? 'Wind' : 'Wind is off'}>
      <svg width="26" height="14" viewBox="0 0 26 14" aria-hidden className={wind < 0 ? '-scale-x-100' : ''}>
        {mag === 0 ? (
          <path d="M6 7h14" stroke="#7d889b" strokeWidth="2" strokeLinecap="round" />
        ) : (
          <>
            <path d="M2 7h20M17 2.5L22.5 7 17 11.5" fill="none" stroke="#7dd3fc" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
      </svg>
      <span className="flex items-end gap-[2px]" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="w-[3px] rounded-full" style={{ height: 4 + i * 2, background: mag > i * 2 ? '#7dd3fc' : 'rgba(255,255,255,0.14)' }} />
        ))}
      </span>
      <span className="num font-bold text-white">{on ? mag : '—'}</span>
      <span className="sr-only">{on ? `Wind ${wind < 0 ? 'left' : 'right'} ${mag}` : 'No wind'}</span>
    </span>
  )
}

interface Props {
  ctl: MatchController
  onExit: () => void
  onRematch: () => void
  onNewDraft?: () => void
  rematchLabel?: string
  rematchDisabled?: boolean
  onReset?: () => void
  status?: string
}

export function Battle({ ctl, onExit, onRematch, onNewDraft, rematchLabel = 'Rematch', rematchDisabled, onReset, status }: Props) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion)
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const hud = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  const renderer = useRef<Renderer | null>(null)
  const dragging = useRef(false)
  const [picker, setPicker] = useState(false)
  const [menu, setMenu] = useState(false)
  const [portrait, setPortrait] = useState(false)
  const [overview, setOverview] = useState(false)

  useEffect(() => {
    const cv = canvas.current!
    const box = wrap.current!
    const r = new Renderer(cv)
    renderer.current = r
    const fit = () => {
      const top = hud.current ? hud.current.getBoundingClientRect().bottom : 0
      const bottom = dock.current ? box.clientHeight - dock.current.getBoundingClientRect().top : 0
      r.resize(box.clientWidth, box.clientHeight, top, bottom)
      setPortrait(r.portrait)
    }
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    if (dock.current) ro.observe(dock.current)
    fit()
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
    if (renderer.current) renderer.current.overview = overview
  }, [overview])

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
          setMenu(false)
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
  const firing = !!ctl.sim || ctl.pending
  const team = TEAM[s.turn]

  const capsule = (i: number) => (
    <div className={`capsule flex-1 sm:max-w-[240px] ${s.turn === i && !s.over ? 'active' : ''} ${i === 1 ? 'flex-row-reverse pr-2! pl-3.5!' : ''}`} style={{ ['--c' as string]: TEAM[i] }}>
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white sm:h-7 sm:w-7 sm:text-[11px]" style={{ background: `linear-gradient(180deg, ${TEAM[i]}, color-mix(in srgb, ${TEAM[i]} 55%, #000))`, boxShadow: 'inset 0 1px 0 rgba(255,255,255,.4)' }}>
        {i + 1}
      </span>
      <span className={`display min-w-0 flex-1 truncate text-sm font-semibold text-slate-100 ${i === 1 ? 'text-right' : ''}`}>{s.tanks[i].name}</span>
      <span className="num text-lg font-bold" style={{ color: TEAM[i] }} data-testid={`score-${i}`}>
        <Counter value={s.tanks[i].score} />
      </span>
    </div>
  )

  return (
    <div ref={wrap} className="relative h-full overflow-hidden bg-ink" data-testid="battle" style={{ ['--c' as string]: team }}>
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

      <div ref={hud} className="pointer-events-none absolute inset-x-0 top-0 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4 sm:pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-6xl items-center gap-1.5 sm:gap-2">
          <div className="pointer-events-auto">
            <button className="icon-btn" aria-label="Menu" onClick={() => setMenu(true)}>
              <Icon name="menu" />
            </button>
          </div>
          {capsule(0)}
          <div className="hidden flex-1 items-center justify-center gap-2 md:flex">
            <Volley s={s.practice} volley={volley} name={active.name} color={team} />
            <WindMeter wind={s.wind} on={s.options.wind} />
          </div>
          {capsule(1)}
          <div className="pointer-events-auto flex gap-1.5">
            <MuteButton />
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
          <div className="flex items-center gap-1.5 md:hidden">
            <Volley s={s.practice} volley={volley} name={active.name} color={team} />
            <WindMeter wind={s.wind} on={s.options.wind} />
            {portrait && (
              <button className="hud-pill pointer-events-auto w-8 justify-center px-0!" aria-label={overview ? 'Follow camera' : 'Overview camera'} onClick={() => setOverview(!overview)}>
                <Icon name={overview ? 'zoom' : 'expand'} size={15} />
              </button>
            )}
          </div>
          <span className="sr-only" data-testid="turn">
            {s.practice ? 'Target Practice' : `${active.name}'s turn`}
          </span>
          {status && (
            <span className="hud-pill border-amber-400/40! text-amber-200!">
              <span className="pulse-dot h-2 w-2 rounded-full bg-amber-400" /> {status}
            </span>
          )}
          {ctl.notice && <span className="hud-pill pop border-rose-400/40! text-rose-200!">{ctl.notice}</span>}
          {buried && (
            <span className="hud-pill border-amber-400/40! text-amber-200!">
              <Icon name="alert" size={14} /> Buried! Dig out or blast free
            </span>
          )}
        </div>
      </div>

      <div ref={dock} className="pointer-events-none absolute inset-x-0 bottom-0 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {onReset && (
          <div className="mx-auto mb-2 flex max-w-6xl justify-end">
            <button className="btn btn-ghost btn-sm glass pointer-events-auto" onClick={onReset}>
              <Icon name="refresh" size={14} /> Reset Terrain
            </button>
          </div>
        )}
        <div className="deck glass pointer-events-auto mx-auto max-w-6xl">
          <div className="instrument" style={{ gridArea: 'angle' }}>
            <Repeat label="Decrease angle" disabled={!can} onStep={() => ctl.setAim(ctl.angle - 1, ctl.power)}>
              <Icon name="minus" size={15} stroke={2.5} />
            </Repeat>
            <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
              <span className="hidden min-[380px]:block">
                <AngleDial angle={ctl.angle} color={team} disabled={!can} onChange={(a) => ctl.setAim(a, ctl.power)} />
              </span>
              <div className="min-w-[44px]">
                <div className="eyebrow text-[9px]!">Angle</div>
                <div className="num text-[17px] leading-tight font-bold" data-testid="angle">
                  {ctl.angle}°
                </div>
              </div>
            </div>
            <Repeat label="Increase angle" disabled={!can} onStep={() => ctl.setAim(ctl.angle + 1, ctl.power)}>
              <Icon name="plus" size={15} stroke={2.5} />
            </Repeat>
          </div>

          <div className="instrument" style={{ gridArea: 'power' }}>
            <Repeat label="Less power" disabled={!can} onStep={() => ctl.setAim(ctl.angle, ctl.power - 1)}>
              <Icon name="minus" size={15} stroke={2.5} />
            </Repeat>
            <div className="min-w-0 flex-1 px-1">
              <div className="flex items-baseline justify-between">
                <span className="eyebrow text-[9px]!">Power</span>
                <span className="num text-[15px] leading-none font-bold">{ctl.power}</span>
              </div>
              <input aria-label="Power" className="gauge block" type="range" min={0} max={100} value={ctl.power} disabled={!can} style={rangeStyle(ctl.power, 0, 100, '#ffd27a', team)} onChange={(e) => ctl.setAim(ctl.angle, Number(e.target.value))} />
            </div>
            <Repeat label="More power" disabled={!can} onStep={() => ctl.setAim(ctl.angle, ctl.power + 1)}>
              <Icon name="plus" size={15} stroke={2.5} />
            </Repeat>
          </div>

          <button className="instrument text-left transition hover:border-white/20 disabled:opacity-50" style={{ gridArea: 'weapon' }} disabled={!can || !cur} onClick={() => setPicker(true)} data-testid="weapon-button" title={cur?.desc}>
            {cur && <WeaponIcon id={cur.id} size={36} />}
            <span className="min-w-0 flex-1">
              <span className="display block truncate text-sm font-semibold">{cur?.name ?? '—'}</span>
              <span className="block truncate text-[11px] text-slate-400">
                {s.practice ? 'All weapons' : <><span className="num text-slate-200">{active.weapons.length}</span> remaining</>}
              </span>
            </span>
            <Icon name="up" size={15} className="shrink-0 text-slate-400" />
          </button>

          <div className="instrument justify-between" style={{ gridArea: 'move' }}>
            <button className="step" aria-label="Move left" disabled={!can || active.moves === 0} onClick={() => ctl.move(-1)}>
              <Icon name="left" size={12} />
            </button>
            <div className="flex flex-col items-center gap-1.5 px-1" aria-label={`${active.moves} moves left`}>
              <span className="eyebrow text-[9px]!">Move</span>
              {s.practice ? (
                <span className="num text-xs leading-none">∞</span>
              ) : (
                <span className="flex gap-1">
                  {Array.from({ length: MAX_MOVES }, (_, i) => (
                    <span key={i} className={`pip ${i < active.moves ? 'on' : ''}`} />
                  ))}
                </span>
              )}
            </div>
            <button className="step" aria-label="Move right" disabled={!can || active.moves === 0} onClick={() => ctl.move(1)}>
              <Icon name="right" size={12} />
            </button>
          </div>

          <button className={`fire ${can ? 'ready' : ''} ${firing ? 'firing' : ''}`} style={{ gridArea: 'fire' }} disabled={!can} onClick={() => ctl.fire()} data-testid="fire">
            {can && <Icon name="fire" size={18} />}
            {firing ? 'FIRING' : can ? 'FIRE' : ctl.isCpuTurn ? 'CPU AIMING' : s.over ? 'MATCH OVER' : 'WAITING'}
          </button>
        </div>
      </div>

      {picker && can && (
        <div className="fade absolute inset-0 z-20 flex items-end justify-center bg-black/45 sm:p-4" onClick={() => setPicker(false)}>
          <div className="glass glass-strong sheet flex max-h-[72%] w-full max-w-3xl flex-col rounded-b-none! sm:rounded-b-[20px]!" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Choose weapon">
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
            <div className="flex items-center justify-between px-4 pt-3 pb-2">
              <div>
                <h2 className="display text-lg font-semibold">Loadout</h2>
                <p className="text-xs text-slate-400">{s.practice ? 'Every weapon is available in practice.' : `${active.weapons.length} weapons remaining · each fires once`}</p>
              </div>
              <button className="icon-btn" aria-label="Close" onClick={() => setPicker(false)}>
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="scroll-thin grid min-h-0 auto-rows-max content-start gap-2 overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:grid-cols-2">
              {active.weapons.map((id) => {
                const w = weapon(id)
                return (
                  <button
                    key={id}
                    className="wcard"
                    aria-pressed={id === ctl.weapon}
                    style={{ ['--c' as string]: categoryColor(id) }}
                    onClick={() => {
                      ctl.selectWeapon(id)
                      setPicker(false)
                    }}
                  >
                    <WeaponIcon id={id} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="display truncate text-sm font-semibold">{w.name}</span>
                        <CategoryPill id={id} />
                      </span>
                      <span className="mt-0.5 block text-xs leading-snug text-slate-400">{w.desc}</span>
                    </span>
                    {id === ctl.weapon && <Icon name="check" size={16} className="shrink-0" />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {menu && (
        <div className="fade absolute inset-0 z-40 flex items-center justify-center bg-black/50 p-4" onClick={() => setMenu(false)}>
          <div className="glass glass-strong pop w-full max-w-xs space-y-2 p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Match menu">
            <h2 className="display mb-3 text-center text-xl font-semibold">Paused</h2>
            <button className="btn btn-primary w-full" onClick={() => setMenu(false)}>
              Resume
            </button>
            <button className="btn btn-ghost w-full" onClick={onExit}>
              <Icon name="home" size={16} /> Leave match
            </button>
            <p className="hidden pt-2 text-center text-[11px] leading-relaxed text-slate-500 sm:block">←/→ angle · ↑/↓ power · ,/. move · A/Z weapon · Space fire</p>
          </div>
        </div>
      )}

      {s.over && !ctl.sim && (
        <div className="fade absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-black/55 p-4 backdrop-blur-sm" data-testid="game-over">
          <div className="glass glass-strong pop my-auto w-full max-w-md overflow-hidden">
            <div className="px-6 pt-6 pb-5 text-center" style={{ background: `radial-gradient(120% 100% at 50% 0%, ${win === null ? 'rgba(255,255,255,.12)' : TEAM[win] + '40'}, transparent 70%)` }}>
              <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl" style={{ color: win === null ? '#fff' : TEAM[win], background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.12)' }}>
                <Icon name="trophy" size={24} />
              </div>
              <div className="eyebrow">Match complete</div>
              <h2 className="display mt-1 text-3xl font-bold" style={{ color: win === null ? '#fff' : TEAM[win] }}>
                {win === null ? "It's a tie!" : `${s.tanks[win].name} wins!`}
              </h2>
            </div>
            <div className="space-y-4 px-6 pb-6">
              <div className="grid grid-cols-2 gap-2">
                {[0, 1].map((i) => (
                  <div key={i} className="well p-3 text-center" style={win === i ? { borderColor: TEAM[i] + '80' } : undefined}>
                    <div className="truncate text-xs font-medium text-slate-400">{s.tanks[i].name}</div>
                    <div className="num text-3xl font-bold" style={{ color: TEAM[i] }}>
                      {s.tanks[i].score}
                    </div>
                  </div>
                ))}
              </div>
              <div className="well divide-y divide-white/5 text-[13px]">
                <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                  <span className="text-slate-400">Biggest shot</span>
                  {ctl.stats.best ? (
                    <span className="flex min-w-0 items-center gap-2">
                      <WeaponIcon id={ctl.stats.best.weapon} size={22} />
                      <span className="truncate">{weapon(ctl.stats.best.weapon).name}</span>
                      <span className="num font-bold" style={{ color: TEAM[ctl.stats.best.seat] }}>
                        +{ctl.stats.best.points}
                      </span>
                    </span>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </div>
                {(
                  [
                    ['Scoring shots', ctl.stats.hits],
                    ['Self-damage', ctl.stats.self],
                  ] as const
                ).map(([label, v]) => (
                  <div key={label} className="flex items-center justify-between px-3 py-2.5">
                    <span className="text-slate-400">{label}</span>
                    <span className="num flex gap-3 font-bold">
                      <span style={{ color: TEAM[0] }}>{v[0]}</span>
                      <span style={{ color: TEAM[1] }}>{v[1]}</span>
                    </span>
                  </div>
                ))}
              </div>
              <div className="grid gap-2">
                <button className="btn btn-primary w-full" disabled={rematchDisabled} onClick={onRematch}>
                  <Icon name="refresh" size={16} /> {rematchLabel}
                </button>
                <div className="grid grid-cols-2 gap-2">
                  {onNewDraft && (
                    <button className="btn btn-ghost" disabled={rematchDisabled} onClick={onNewDraft}>
                      <Icon name="grid" size={16} /> New Draft
                    </button>
                  )}
                  <button className={`btn btn-ghost ${onNewDraft ? '' : 'col-span-2'}`} onClick={onExit}>
                    <Icon name="home" size={16} /> Menu
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Volley({ s, volley, name, color }: { s: boolean; volley: number; name: string; color: string }) {
  return (
    <span className="hud-pill">
      <span className="h-2 w-2 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
      <span className="max-w-[72px] truncate font-semibold sm:max-w-[110px]" style={{ color }}>
        {name}
      </span>
      <span className="h-3.5 w-px bg-white/15" />
      {s ? (
        <span>Practice</span>
      ) : (
        <span>
          Volley <span className="num font-bold text-white">{volley}</span>
          <span className="num text-slate-500"> / {VOLLEYS}</span>
        </span>
      )}
    </span>
  )
}
