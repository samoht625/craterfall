import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from 'react'
import { MAX_MOVES, VOLLEYS, isBuried, pivot, sidesSwapped, teamPairFor, winner } from '../shared/game'
import { weapon } from '../shared/weapons'
import { ArsenalBrowser, EquipCard, WeaponRow } from './Arsenal'
import { iconColor } from './armory'
import { audio } from './audio'
import { Callouts, ScoreChart, type CalloutHost } from './Callouts'
import type { MatchController } from './controller'
import { Director } from './director'
import { setTeamPair } from './gfx/biome'
import { Icon } from './icons'
import { Pacer } from './pacing'
import { isPaused, platform } from './platform'
import { Drag, primary } from './pointer'
import { PowerControl } from './PowerControl'
import { Renderer, TEAM, type View } from './renderer'
import { settings } from './settings'
import { SettingsControls } from './SettingsPanel'
import { Counter, MuteButton, TankPortrait, WeaponDetail } from './ui'
import { onViewport, viewport } from './viewport'
import { useTouch, WeaponInfoButton, weaponCard } from './WeaponCard'
import { WeaponIcon } from './WeaponIcon'

function Repeat({ onStep, disabled, label, title, children }: { onStep: () => void; disabled: boolean; label: string; title?: string; children: ReactNode }) {
  const timer = useRef<number | null>(null)
  const fn = useRef(onStep)
  fn.current = onStep
  const stop = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => stop, [])
  useEffect(() => {
    if (disabled) stop()
  }, [disabled])
  return (
    <button
      className="step touch-none"
      aria-label={label}
      title={title}
      disabled={disabled}
      onPointerDown={(e) => {
        if (!primary(e)) return
        e.preventDefault()
        stop()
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
  const [drag] = useState(() => new Drag())
  const set = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const dx = e.clientX - (r.left + r.width / 2)
    const dy = r.top + r.height / 2 - e.clientY
    if (Math.hypot(dx, dy) > 4) onChange((Math.atan2(dy, dx) * 180) / Math.PI)
  }
  const a = (angle * Math.PI) / 180
  const x = 50 + Math.cos(a) * 34
  const y = 50 - Math.sin(a) * 34
  // Arc sweeping up from the nearer horizon.
  const from = Math.cos(a) >= 0 ? 0 : 180
  const sweep = angle <= 180 ? angle - from : angle - (from === 0 ? 360 : 180)
  const arcR = 28
  const sx = 50 + Math.cos((from * Math.PI) / 180) * arcR
  const ex = 50 + Math.cos(a) * arcR
  const ey = 50 - Math.sin(a) * arcR
  return (
    <svg
      viewBox="0 0 100 100"
      className={`dial ${disabled ? 'off' : ''}`}
      aria-hidden
      onPointerDown={(e) => {
        if (disabled || !drag.start(e)) return
        e.currentTarget.setPointerCapture(e.pointerId)
        set(e)
      }}
      onPointerMove={(e) => drag.owns(e) && set(e)}
      onPointerUp={(e) => drag.end(e)}
      onPointerCancel={(e) => drag.end(e)}
      onLostPointerCapture={(e) => drag.end(e)}
    >
      <defs>
        <linearGradient id="dial-rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e4e9f1" />
          <stop offset="0.45" stopColor="#6b7586" />
          <stop offset="1" stopColor="#9aa4b4" />
        </linearGradient>
        <radialGradient id="dial-face">
          <stop offset="0" stopColor="#1d2738" />
          <stop offset="1" stopColor="#05080d" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="49.5" fill="#05080d" />
      <circle cx="50" cy="50" r="48" fill="url(#dial-rim)" />
      <circle cx="50" cy="50" r="44.5" fill="url(#dial-face)" stroke={color} strokeWidth="1.6" />
      <path d="M10 50a40 40 0 0 1 80 0z" fill="rgba(255,255,255,0.05)" />
      <line x1="8" y1="50" x2="92" y2="50" stroke="rgba(255,255,255,0.35)" />
      <line x1="50" y1="8" x2="50" y2="50" stroke="rgba(255,255,255,0.14)" strokeDasharray="2 2" />
      {Array.from({ length: 24 }, (_, i) => {
        const t = (i / 24) * Math.PI * 2
        const long = i % 3 === 0
        const r0 = long ? 35 : 38.5
        return <line key={i} x1={50 + Math.cos(t) * r0} y1={50 - Math.sin(t) * r0} x2={50 + Math.cos(t) * 41.5} y2={50 - Math.sin(t) * 41.5} stroke={t <= Math.PI + 0.01 ? (long ? '#fff' : 'rgba(255,255,255,0.7)') : 'rgba(255,255,255,0.2)'} strokeWidth={long ? 2.2 : 1.2} />
      })}
      {sweep !== 0 && <path d={`M50 50 L${sx} 50 A${arcR} ${arcR} 0 0 ${sweep > 0 ? 0 : 1} ${ex} ${ey} Z`} fill={color} opacity="0.34" />}
      <line x1="50" y1="50" x2={x} y2={y} stroke="#05080d" strokeWidth="10" strokeLinecap="round" />
      <line x1="50" y1="50" x2={x} y2={y} stroke={color} strokeWidth="6" strokeLinecap="round" />
      <circle cx={x} cy={y} r="6.5" fill="#fff" stroke={color} strokeWidth="3" />
      <circle cx="50" cy="50" r="9" fill="#4a5363" stroke="#05080d" strokeWidth="2" />
      <circle cx="50" cy="50" r="4.5" fill={color} />
    </svg>
  )
}

function WindMeter({ wind, on }: { wind: number; on: boolean }) {
  const mag = Math.abs(wind)
  return (
    <span key={wind} className={`wind ${on && mag > 0 ? (wind < 0 ? 'blow-l' : 'blow-r') : ''}`} data-testid="wind" title={on ? 'Wind' : 'Wind is off'} style={{ ['--gust' as string]: `${Math.max(0.5, 1.8 - mag * 0.13)}s` }}>
      <Icon name="wind" size={13} />
      {mag > 0 && wind < 0 && <Icon name="left" size={9} />}
      <span className="num font-bold">{on ? mag : '0'}</span>
      {mag > 0 && wind > 0 && <Icon name="right" size={9} />}
      <span className="sr-only">{on ? `Wind ${wind < 0 ? 'left' : 'right'} ${mag}` : 'No wind'}</span>
    </span>
  )
}

const useAngle = (ctl: MatchController) => useSyncExternalStore(ctl.subscribeAim, ctl.getAngle)

function AimDial({ ctl, color, disabled }: { ctl: MatchController; color: string; disabled: boolean }) {
  const angle = useAngle(ctl)
  return (
    <>
      <AngleDial angle={angle} color={color} disabled={disabled} onChange={(a) => ctl.setAim(a, ctl.power)} />
      <div className="inst-col">
        <div className="angle-readout">
          <span className="lbl">Angle</span>
          <span className="angle-val num" data-testid="angle">
            {angle}°
          </span>
        </div>
        <div className="turn-pair">
          <Repeat label="Increase angle" title="Increase angle" disabled={disabled} onStep={() => ctl.setAim(ctl.angle + 1, ctl.power)}>
            <Icon name="turnLeft" size={22} />
          </Repeat>
          <Repeat label="Decrease angle" title="Decrease angle" disabled={disabled} onStep={() => ctl.setAim(ctl.angle - 1, ctl.power)}>
            <Icon name="turnRight" size={22} />
          </Repeat>
        </div>
      </div>
    </>
  )
}

function AimPower({ ctl, disabled }: { ctl: MatchController; disabled: boolean }) {
  const power = useSyncExternalStore(ctl.subscribeAim, ctl.getPower)
  return <PowerControl power={power} disabled={disabled} onStep={(d) => ctl.setAim(ctl.angle, ctl.power + d)} onChange={(p) => ctl.setAim(ctl.angle, p)} />
}

function AimPortrait({ ctl, i, right, rest }: { ctl: MatchController; i: number; right: boolean; rest: number | null }) {
  const angle = useSyncExternalStore(ctl.subscribeAim, () => rest ?? ctl.angle)
  return <TankPortrait i={i} right={right} width={112} angle={angle} />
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
  const renderer = useRef<Renderer | null>(null)
  const [dragging] = useState(() => new Drag())
  const [picker, setPicker] = useState(false)
  const [menu, setMenu] = useState(false)
  const [portrait, setPortrait] = useState(false)
  const [overview, setOverview] = useState(false)
  const [finale, setFinale] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const callouts = useRef<CalloutHost>(null)
  const director = useRef<Director | null>(null)

  useEffect(() => {
    const cv = canvas.current!
    const r = new Renderer(cv)
    renderer.current = r
    const layer = (name: string) => stage.current!.querySelector<HTMLElement>(`.stage-${name}`)!
    const dir = new Director(ctl, r, { cam: layer('cam'), rays: layer('rays'), glow: layer('glow'), hurt: layer('hurt') }, (c) => callouts.current?.say(c), setFinale)
    director.current = dir
    // A shot settles inside the tick that produced its last events, so those play first.
    const settled = ctl.onSettled
    let ticking = false
    let pending: (() => void) | null = null
    ctl.onSettled = (res, skipped) => {
      if (ticking) pending = () => settled?.(res, skipped)
      else settled?.(res, skipped)
    }
    let stale = false
    const fit = () => {
      const v = viewport()
      const top = hud.current ? hud.current.getBoundingClientRect().bottom : 0
      if (r.resize(cv.clientWidth, cv.clientHeight, top, 0, v.left, v.right)) {
        stale = true
        repaint()
      }
      setPortrait(r.portrait)
    }
    let raf = 0
    let last = performance.now()
    let acc = 0
    let errors = 0
    const guard = (fn: () => void) => {
      try {
        fn()
      } catch (err) {
        if (errors++ < 5) console.error(err)
      }
    }
    const aim = { angle: 0, power: 0 }
    const view: View = { state: ctl.state, sim: null, aim, showArc: false }
    // A resized canvas is blank, and a paused or held match would not draw it again.
    const repaint = () => {
      if (!stale || !r.drawn || !(isPaused() || ctl.held)) return
      stale = false
      view.state = ctl.state
      view.sim = ctl.sim
      guard(() => r.frame(view, 0))
      guard(() => dir.refit())
    }
    const ro = new ResizeObserver(fit)
    ro.observe(cv)
    if (hud.current) ro.observe(hud.current)
    const unfollow = onViewport(fit)
    fit()
    const pacer = platform.adaptive ? new Pacer() : null
    let drawn = -Infinity
    let owed = 0
    const loop = (now: number) => {
      // Queue the next frame first so one failed frame cannot freeze the match.
      raf = requestAnimationFrame(loop)
      const step = 1000 / 60
      if (isPaused() || ctl.held) {
        last = now
        repaint()
        return
      }
      stale = false
      if (pacer) {
        // Effects advance once per frame, so faster displays are held to 60 fps.
        if (now - drawn < step - 3) return
        drawn = now - drawn > step * 2 ? now : drawn + step
        if (pacer.frame(now - last, !!ctl.sim || dragging.active, platform.tablet ? r.density : undefined)) fit()
      }
      const dt = now > last ? Math.min(now - last, 100) : 0
      last = now
      guard(() => r.prepare(ctl.state))
      let scale = 1
      guard(() => (scale = dir.frame(dt)))
      acc = Math.min(acc + dt * scale, 100)
      while (acc >= step) {
        acc -= step
        ticking = true
        const sim = ctl.tick()
        ticking = false
        if (sim && sim.events.length) {
          const evs = sim.events.splice(0)
          guard(() => {
            r.prepare(ctl.state)
            r.handle(evs)
          })
          guard(() => dir.handle(evs))
          if (evs.some((e) => e.type === 'score')) ctl.changed()
        }
        if (pending) {
          guard(pending)
          pending = null
        }
      }
      aim.angle = ctl.angle
      aim.power = ctl.power
      view.state = ctl.state
      view.sim = ctl.sim
      view.showArc = ctl.canAct || dragging.active
      view.weapon = ctl.weapon
      // Effects step once per drawn frame, so slow motion draws fewer of them.
      owed = Math.min(owed + scale, 2)
      if (scale === 1 || owed >= 1) {
        owed = Math.max(0, owed - 1)
        guard(() => r.frame(view, (dt * scale) / step))
      }
      guard(() => dir.after())
    }
    raf = requestAnimationFrame(loop)
    ctl.resume()
    const prevent = (e: Event) => e.preventDefault()
    cv.addEventListener('touchmove', prevent, { passive: false })
    cv.addEventListener('gesturestart', prevent)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      unfollow()
      dir.dispose()
      ctl.held = false
      ctl.dispose()
      r.dispose()
      cv.removeEventListener('touchmove', prevent)
      cv.removeEventListener('gesturestart', prevent)
    }
  }, [ctl])

  useEffect(() => {
    if (renderer.current) renderer.current.overview = overview
  }, [overview])

  useEffect(() => {
    ctl.held = menu && !ctl.link
    if (ctl.held) director.current?.pause()
    audio.muffle(menu)
  }, [menu, ctl])

  const over = ctl.state.over && !ctl.sim && !finale
  useEffect(() => {
    if (!over) return
    for (let i = 0; i < 12; i++) audio.play('count', { delay: 0.25 + (i / 12) ** 1.5, rate: 1 + i * 0.05 })
  }, [over])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Command and Control chords belong to the system.
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (document.querySelector('.modal-shade')) {
        if (e.key === 'Escape') setPicker(false)
        else if ((e.key === 'w' || e.key === 'W') && !e.repeat && document.querySelector('.picker')) setPicker(false)
        return
      }
      if (ctl.held) {
        if (e.key === 'Escape' || ((e.key === 'p' || e.key === 'P') && !e.repeat)) setMenu(false)
        return
      }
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
        case 'w':
        case 'W':
          if (!ctl.canAct || !ctl.weapon || e.repeat) return
          audio.play('open')
          setPicker(true)
          break
        case 'i':
        case 'I':
          if (e.repeat) return
          wrap.current?.querySelector<HTMLElement>('[data-winfo]')?.click()
          break
        case 'm':
        case 'M':
          if (!e.repeat) audio.setMuted(!settings().muted)
          break
        case 'o':
        case 'O':
          if (!renderer.current?.portrait || e.repeat) return
          setOverview((o) => !o)
          break
        case 'p':
        case 'P':
        case 'Escape':
          if (e.repeat || e.defaultPrevented || (ctl.state.over && !ctl.sim)) return
          setPicker(false)
          audio.play('open')
          setMenu(true)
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
    const cv = e.currentTarget
    const rect = cv.getBoundingClientRect()
    const k = rect.width / (cv.clientWidth || 1) || 1
    const w = r.toWorld((e.clientX - rect.left) / k, (e.clientY - rect.top) / k)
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
  setTeamPair(teamPairFor(s.seed, s.options))
  const left = sidesSwapped(s.seed, s.options) ? 1 : 0
  const team = TEAM[s.turn]
  const me = ctl.link ? ctl.link.seat : ctl.cpuLevel !== null ? 0 : null
  const lost = win !== null && me !== null && win !== me
  const last = !s.practice && !s.over && volley === VOLLEYS

  const corner = (i: number) => {
    const t = s.tanks[i]
    const on = s.turn === i && !s.over
    return (
      <div className={`corner ${i !== left ? 'right' : ''} ${on ? 'on' : ''}`} style={{ ['--c' as string]: TEAM[i] }}>
        <div className="corner-score num" data-testid={`score-${i}`}>
          {t.score !== 0 && <i key={t.score} className="score-flash" />}
          <Counter value={t.score} />
        </div>
        <div className="min-w-0">
          <div className="corner-name head">{t.name}</div>
          {!s.practice && (
            <div className="ammo" aria-label={`${t.weapons.length} weapons left`}>
              {Array.from({ length: VOLLEYS }, (_, k) => (
                <i key={k} className={k < t.weapons.length ? 'on' : ''} />
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }

  const side = (i: number) => {
    const t = s.tanks[i]
    const on = s.turn === i && !s.over
    return (
      <div className={`side ${i !== left ? 'right' : ''} ${on ? 'on' : ''}`} style={{ ['--c' as string]: TEAM[i], gridArea: i !== left ? 'p2' : 'p1' }} aria-hidden>
        <AimPortrait ctl={ctl} i={i} right={i !== left} rest={on ? null : t.angle} />
        <div className="side-name head">{t.name}</div>
      </div>
    )
  }

  return (
    <div ref={wrap} className="battle relative flex h-full flex-col overflow-hidden bg-ink" data-testid="battle" style={{ ['--c' as string]: team }}>
      <div className="field-view">
        <div ref={stage} className="stage">
          <div className="stage-cam">
            <canvas
              ref={canvas}
              className="absolute inset-0 h-full w-full touch-none"
              style={{ cursor: can ? 'crosshair' : 'default' }}
              onPointerDown={(e) => {
                if (!ctl.canAct || !dragging.start(e)) return
                e.currentTarget.setPointerCapture(e.pointerId)
                aimAt(e)
              }}
              onPointerMove={(e) => dragging.owns(e) && aimAt(e)}
              onPointerUp={(e) => dragging.end(e)}
              onPointerCancel={(e) => dragging.end(e)}
              onLostPointerCapture={(e) => dragging.end(e)}
            />
            <div className="stage-rays" aria-hidden />
            <div className="stage-glow" aria-hidden />
          </div>
          <div className="scene-vignette" aria-hidden />
          <div className="stage-hurt" aria-hidden />
          <div className="stage-curtain" aria-hidden />
        </div>
        <div className={`letterbox ${finale ? 'on' : ''}`} aria-hidden />
        <Callouts ref={callouts} />
        {finale && <button className="finale-skip" aria-label="Show results" onClick={() => setFinale(false)} />}

        <div ref={hud} className={`hud ${finale ? 'away' : ''}`}>
          <div className="hud-row">
            {corner(left)}
            <div className={`roundel ${last ? 'last' : ''}`}>
              <div className="roundel-main">
                {s.practice ? (
                  <span className="head">Practice</span>
                ) : (
                  <>
                    <span className="roundel-k">Volley</span>
                    <span key={volley} className="roundel-n num">{volley}</span>
                    <span className="roundel-l">of {VOLLEYS}</span>
                  </>
                )}
              </div>
              <div className="roundel-sub">
                <span key={s.turn} className="turn-tag" style={{ color: team }}>
                  {active.name}
                </span>
                <WindMeter wind={s.wind} on={s.options.wind} />
              </div>
            </div>
            {corner(1 - left)}
          </div>
          <span className="sr-only" data-testid="turn">
            {s.practice ? 'Target Practice' : `${active.name}'s turn`}
          </span>
        </div>
        <div className="toasts">
          {status && (
            <span className="toast warn">
              <span className="pulse-dot h-2 w-2 rounded-full bg-amber-400" /> {status}
            </span>
          )}
          {ctl.notice && <span className="toast bad pop">{ctl.notice}</span>}
          {buried && (
            <span className="toast warn">
              <Icon name="alert" size={14} /> Buried! Dig out or blast free
            </span>
          )}
        </div>
        <div className="field-tools">
          {onReset && (
            <button className="btn btn-ghost btn-sm" onClick={onReset}>
              <Icon name="refresh" size={14} /> Reset Terrain
            </button>
          )}
          {portrait && (
            <button className="icon-btn" aria-label={overview ? 'Follow camera' : 'Overview camera'} onClick={() => setOverview(!overview)}>
              <Icon name={overview ? 'zoom' : 'expand'} size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="console">
        <div className="console-grid">
          {side(0)}

          <div className={`inst inst-angle ${can ? '' : 'off'}`} style={{ gridArea: 'angle' }} role="group" aria-label="Angle">
            <AimDial ctl={ctl} color={team} disabled={!can} />
          </div>

          <AimPower ctl={ctl} disabled={!can} />

          <div className="fire-bay" style={{ gridArea: 'fire' }}>
            <button className={`fire ${can ? 'ready' : ''} ${firing ? 'firing' : ''}`} disabled={!can} onClick={() => ctl.fire()} data-testid="fire">
              <span>{firing ? 'FIRING' : can ? 'FIRE' : ctl.isCpuTurn ? 'CPU' : s.over ? 'OVER' : 'WAIT'}</span>
            </button>
          </div>

          <div className="inst inst-move" style={{ gridArea: 'move' }} role="group" aria-label="Move tank">
            <button className="move-step" aria-label="Move left" title="Move tank left" disabled={!can || active.moves === 0} onClick={() => ctl.move(-1)}>
              <Icon name="left" size={10} />
            </button>
            <div className="moves" role="img" aria-label={s.practice ? 'Unlimited moves' : `${active.moves} moves left`}>
              <span className="move-label">
                <Icon name="tank" size={14} stroke={2} />
                <span>
                  Move · <span className="num">{s.practice ? '∞' : active.moves}</span>
                </span>
              </span>
              {!s.practice && (
                <span className="pips" aria-hidden>
                  {Array.from({ length: MAX_MOVES }, (_, i) => (
                    <i key={i} className={i < active.moves ? 'on' : ''} />
                  ))}
                </span>
              )}
            </div>
            <button className="move-step" aria-label="Move right" title="Move tank right" disabled={!can || active.moves === 0} onClick={() => ctl.move(1)}>
              <Icon name="right" size={10} />
            </button>
          </div>

          <div className="inst inst-weapon" style={{ gridArea: 'weapon' }}>
            <div className="weapon-row">
              <button className="step" aria-label="Previous weapon" disabled={!can || !cur} onClick={() => ctl.cycleWeapon(-1)}>
                <Icon name="back" size={13} stroke={3} />
              </button>
              <button className="weapon-btn" aria-disabled={!can || !cur || undefined} onClick={() => can && cur && (audio.play('open'), setPicker(true))} data-testid="weapon-button" aria-expanded={picker} {...weaponCard(cur?.id, true)}>
                {cur && <WeaponIcon key={cur.id} id={cur.id} size={34} />}
                <span className="min-w-0 flex-1">
                  <span key={cur?.id} className="weapon-name">
                    {cur?.name ?? '—'}
                  </span>
                  <span className="weapon-sub">{s.practice ? 'Browse arsenal' : `${active.weapons.length} left`}</span>
                </span>
                <Icon name={s.practice ? 'list' : 'up'} size={14} className="shrink-0 text-slate-400" />
              </button>
              {cur && <WeaponInfoButton id={cur.id} />}
              <button className="step" aria-label="Next weapon" disabled={!can || !cur} onClick={() => ctl.cycleWeapon(1)}>
                <Icon name="next" size={13} stroke={3} />
              </button>
            </div>
            {!s.practice && (
              <div className="rack">
                {active.weapons.map((id) => (
                  <button key={id} className={id === ctl.weapon ? 'on' : ''} style={{ ['--w' as string]: iconColor(id) }} aria-label={weapon(id).name} aria-disabled={!can || undefined} onClick={() => can && ctl.selectWeapon(id)} {...weaponCard(id, true)}>
                    <WeaponIcon id={id} size={22} />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="sys" style={{ gridArea: 'sys' }}>
            <button className="icon-btn" aria-label="Menu" onClick={() => (audio.play('open'), setMenu(true))}>
              <Icon name="menu" size={16} />
            </button>
            <MuteButton />
          </div>

          {side(1)}
        </div>
        <div className={`finale-dim ${finale ? 'on' : ''}`} aria-hidden />
      </div>

      {picker && can && s.practice && (
        <ArsenalBrowser
          ids={active.weapons}
          current={ctl.weapon}
          title="Choose weapon"
          onClose={() => setPicker(false)}
          onSelect={(id) => {
            ctl.selectWeapon(id)
            setPicker(false)
          }}
        />
      )}

      {picker && can && !s.practice && <LoadoutPicker ctl={ctl} onClose={() => setPicker(false)} />}

      {menu && (
        <div className="battle-modal pause-modal fade absolute inset-0 z-40 flex items-center justify-center bg-black/50 p-4" onClick={() => setMenu(false)}>
          <div className="glass glass-strong pop pause-card scroll-thin w-full max-w-xs space-y-2 p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Match menu">
            <div className="mb-3 text-center">
              <h2 className="head text-xl">Paused</h2>
              {!s.practice && (
                <p className="num mt-1 text-sm text-slate-400">
                  Volley {volley} of {VOLLEYS} · <b style={{ color: TEAM[left] }}>{s.tanks[left].score}</b> – <b style={{ color: TEAM[1 - left] }}>{s.tanks[1 - left].score}</b>
                </p>
              )}
            </div>
            <div className="well mb-4 p-3.5">
              <SettingsControls />
            </div>
            <button className="btn btn-primary w-full" data-quiet onClick={() => (audio.play('close'), setMenu(false))}>
              <Icon name="play" size={15} /> Resume
            </button>
            <button className="btn btn-ghost w-full" onClick={onExit}>
              <Icon name="home" size={16} /> Leave match
            </button>
            <p className="keys-help hidden pt-2 text-center text-[11px] leading-relaxed text-slate-500 sm:block">←/→ angle · ↑/↓ power · ,/. move · A/Z weapon · Space fire
              <br />W loadout · I details · M mute · Esc menu</p>
          </div>
        </div>
      )}

      {over && (
        <div className="battle-modal over-modal fade absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-black/55 p-4 backdrop-blur-sm" data-testid="game-over">
          <div className={`results glass glass-strong my-auto w-full max-w-md overflow-hidden ${lost ? 'lost' : ''}`} style={{ ['--k' as string]: win === null ? '#ffffff' : TEAM[win] }}>
            <div className="results-head px-6 pt-6 pb-5 text-center">
              <div className="results-hero">
                {win === null ? <Icon name="trophy" size={48} /> : <TankPortrait i={win} width={150} angle={90} />}
              </div>
              <div className="eyebrow">{win === null || me === null ? 'Match complete' : lost ? `${s.tanks[win].name} wins` : 'Match complete'}</div>
              <h2 className="head results-title mt-1 text-3xl">{win === null ? "It's a tie!" : me === null ? `${s.tanks[win].name} wins!` : lost ? 'Defeat' : 'Victory!'}</h2>
            </div>
            <div className="results-body space-y-4 px-6 pb-6">
              <div className="grid grid-cols-2 gap-2">
                {[left, 1 - left].map((i) => (
                  <div key={i} className={`well results-score p-3 text-center ${win === i ? 'won' : ''}`}>
                    <div className="truncate text-xs font-medium text-slate-400">{s.tanks[i].name}</div>
                    <div className="num text-3xl font-bold" style={{ color: TEAM[i] }}>
                      <Counter value={s.tanks[i].score} from={0} ms={1100} delay={250} />
                    </div>
                  </div>
                ))}
              </div>
              {ctl.stats.log && <ScoreChart log={ctl.stats.log} />}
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
                      <span style={{ color: TEAM[left] }}>{v[left]}</span>
                      <span style={{ color: TEAM[1 - left] }}>{v[1 - left]}</span>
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

function LoadoutPicker({ ctl, onClose }: { ctl: MatchController; onClose: () => void }) {
  const list = ctl.state.tanks[ctl.state.turn].weapons
  const touch = useTouch()
  const [focus, setFocus] = useState(ctl.weapon && list.includes(ctl.weapon) ? ctl.weapon : list[0])
  const rows = useRef<HTMLDivElement>(null)
  useEffect(() => {
    rows.current?.querySelector('.wrow.on')?.scrollIntoView({ block: 'nearest' })
  }, [])
  const equip = (id: string) => {
    ctl.selectWeapon(id)
    onClose()
  }
  return (
    <div className={`modal-shade bottom fade ${touch ? 'with-card' : ''}`} onClick={onClose}>
      <div className="panel picker sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Choose weapon">
        <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
          <h2 className="head text-base">Loadout</h2>
          <span className="mr-auto pl-2 text-[11px] text-slate-400">{touch ? 'Tap to view · Equip to load' : `${list.length} left · one shot each`}</span>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={15} />
          </button>
        </div>
        <div ref={rows} className="picker-list scroll-thin">
          {list.map((id) => (
            <WeaponRow
              key={id}
              id={id}
              hint={!touch}
              equipped={touch && id === ctl.weapon}
              selected={id === (touch ? focus : ctl.weapon)}
              onFocus={touch ? undefined : () => setFocus(id)}
              onClick={() => (touch && id !== focus ? setFocus(id) : equip(id))}
            />
          ))}
        </div>
        {focus && !touch && (
          <div className="picker-foot">
            <WeaponDetail id={focus} compact />
          </div>
        )}
      </div>
      {touch && focus && (
        <div className="card-side" onClick={(e) => e.stopPropagation()}>
          <EquipCard id={focus} equipped={focus === ctl.weapon} onEquip={() => equip(focus)} />
        </div>
      )}
    </div>
  )
}
