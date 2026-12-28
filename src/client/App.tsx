import { useEffect, useMemo, useReducer, useState, useSyncExternalStore, type ReactNode } from 'react'
import { aiDraftPick } from '../shared/ai'
import { DEFAULT_OPTIONS, createDraft, createGame, draftDone, draftPick, draftRandom, type Draft, type MatchOptions } from '../shared/game'
import { Rng } from '../shared/math'
import { cleanCode, cleanName } from '../shared/protocol'
import { audio } from './audio'
import { Backdrop } from './Backdrop'
import { Battle } from './Battle'
import { MatchController } from './controller'
import { DraftScreen } from './DraftScreen'
import { Icon, type IconName } from './icons'
import { OnlineSession } from './online'
import { OptionsPanel, OptionsSummary, Slider } from './Options'
import { TEAM } from './renderer'
import { MuteButton } from './ui'

type Mode = 'cpu' | 'local' | 'practice'
type Choice = Mode | 'online'
type Screen =
  | { kind: 'menu' }
  | { kind: 'local'; mode: Mode; options: MatchOptions; level: number; quick: boolean; seed: number; loadouts?: [string[], string[]] }
  | { kind: 'online'; session: OnlineSession }

const newSeed = () => (Math.random() * 2 ** 31) >>> 0 || 1

function track(event: string, data?: Record<string, string | number | boolean>) {
  try {
    ;(window as Window & { umami?: { track: (e: string, d?: object) => void } }).umami?.track(event, data)
  } catch {
    // analytics is optional
  }
}

const MODES: { id: Choice; title: string; desc: string; icon: IconName; color: string }[] = [
  { id: 'online', title: 'Online Match', desc: 'Invite a friend with a code', icon: 'globe', color: '#3fb8ff' },
  { id: 'cpu', title: 'vs CPU', desc: 'Ten levels of challenge', icon: 'cpu', color: '#ff7a45' },
  { id: 'local', title: 'Pass & Play', desc: 'Two players, one device', icon: 'duo', color: '#f5c451' },
  { id: 'practice', title: 'Target Practice', desc: 'All 30 weapons unlocked', icon: 'target', color: '#7fd18b' },
]

export function App() {
  const [name, setName] = useState(() => localStorage.getItem('pt-name') ?? '')
  const [options, setOptions] = useState<MatchOptions>(DEFAULT_OPTIONS)
  const [level, setLevel] = useState(5)
  const [mode, setMode] = useState<Choice>('cpu')
  const [screen, setScreen] = useState<Screen>(() => {
    const code = cleanCode(new URLSearchParams(location.search).get('room') ?? '')
    return code.length === 4 ? { kind: 'online', session: new OnlineSession(localStorage.getItem('pt-name') ?? '', { code }) } : { kind: 'menu' }
  })

  useEffect(() => {
    const unlock = () => audio.unlock()
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  const saveName = (n: string) => {
    setName(n)
    localStorage.setItem('pt-name', n)
  }

  const home = () => {
    if (screen.kind === 'online') screen.session.leave()
    history.replaceState(null, '', location.pathname)
    setScreen({ kind: 'menu' })
  }

  const startLocal = (m: Mode, quick: boolean) => {
    audio.play('click')
    track('new-game', { mode: m, quick })
    setScreen({ kind: 'local', mode: m, options, level, quick, seed: newSeed() })
  }

  switch (screen.kind) {
    case 'menu':
      return (
        <div className="relative h-full overflow-hidden">
          <Backdrop theme={options.theme ?? 'auto'} />
          <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(8,11,18,.5),rgba(8,11,18,.05)_70%)]" />
          <div className="safe scroll-thin relative h-full overflow-y-auto">
            <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3 z-10 sm:right-5">
              <MuteButton />
            </div>
            <div className="mx-auto flex min-h-full max-w-xl flex-col justify-center gap-4 px-4 py-5 sm:gap-5">
              <div className="rise text-center" data-testid="title">
                <h1 className="wordmark text-[46px] sm:text-[68px]">
                  Pocket <em>Tanks</em>
                </h1>
                <p className="mx-auto mt-2 max-w-md text-[13px] text-white/85 [text-shadow:0_1px_8px_rgba(0,0,0,.5)] sm:text-[15px]">Classic artillery reimagined. 30 weapons, 10 volleys, highest score wins.</p>
              </div>

              <div className="glass rise mx-auto w-full p-4 sm:p-5" style={{ animationDelay: '80ms' }}>
                <div className="grid grid-cols-2 gap-2">
                  {MODES.map((m) => (
                    <button
                      key={m.id}
                      className="mode-card"
                      aria-pressed={mode === m.id}
                      style={{ ['--c' as string]: m.color }}
                      onClick={() => {
                        audio.play('click')
                        setMode(m.id)
                      }}
                    >
                      <span className="mode-icon">
                        <Icon name={m.icon} size={20} />
                      </span>
                      <span className="min-w-0">
                        <span className="display block text-[15px] leading-tight font-semibold">{m.title}</span>
                        <span className="mt-0.5 hidden text-xs text-slate-400 sm:block">{m.desc}</span>
                      </span>
                    </button>
                  ))}
                </div>

                <div key={mode} className="fade mt-4 space-y-4 border-t border-white/8 pt-4">
                  {mode === 'online' ? (
                    <OnlineSetup
                      name={name}
                      saveName={saveName}
                      options={options}
                      setOptions={setOptions}
                      onCreate={() => {
                        track('online-created')
                        setScreen({ kind: 'online', session: new OnlineSession(name, { create: options }) })
                      }}
                      onJoin={(code) => setScreen({ kind: 'online', session: new OnlineSession(name, { code }) })}
                    />
                  ) : (
                    <>
                      {mode !== 'practice' && (
                        <div className={`grid items-end gap-3 ${mode === 'cpu' ? 'grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)]' : ''}`}>
                          <label className="relative block">
                            <Icon name="user" size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-500" />
                            <input type="text" className="field py-2! pl-9!" placeholder="Nickname" aria-label="Nickname" maxLength={16} value={name} onChange={(e) => saveName(e.target.value)} />
                          </label>
                          {mode === 'cpu' && <Slider label="CPU difficulty" value={level} min={1} max={10} onChange={setLevel} />}
                        </div>
                      )}
                      <OptionsPanel value={options} onChange={setOptions} compact />
                      {mode === 'practice' ? (
                        <button className="btn btn-primary w-full py-3.5!" onClick={() => startLocal(mode, true)}>
                          <Icon name="target" size={17} /> Start Practice
                        </button>
                      ) : (
                        <div className="grid grid-cols-[1fr_auto] gap-2">
                          <button className="btn btn-primary py-3.5!" onClick={() => startLocal(mode, false)}>
                            <Icon name="grid" size={17} /> Weapon Shop Draft
                          </button>
                          <button className="btn btn-ghost" title="Start with random weapons" onClick={() => startLocal(mode, true)}>
                            <Icon name="bolt" size={15} /> Quick Start
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )
    case 'local':
      return (
        <LocalMatch
          key={screen.seed}
          {...screen}
          name={cleanName(name, 'Player 1')}
          onExit={home}
          onRematch={(loadouts) => setScreen({ ...screen, seed: newSeed(), loadouts })}
          onNewDraft={() => setScreen({ ...screen, seed: newSeed(), quick: false, loadouts: undefined })}
        />
      )
    case 'online':
      return <Online session={screen.session} onExit={home} />
    default: {
      const never: never = screen
      return never
    }
  }
}

function Shell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="relative h-full overflow-hidden">
      <Backdrop theme="twilight" />
      <div className="pointer-events-none fixed inset-0 bg-[rgba(8,11,18,.55)]" />
      <div className="safe scroll-thin relative h-full overflow-y-auto">
        <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3 z-10 sm:right-5">
          <MuteButton />
        </div>
        <div className={`mx-auto flex min-h-full flex-col justify-center px-4 py-14 ${wide ? 'max-w-3xl' : 'max-w-md'}`}>{children}</div>
      </div>
    </div>
  )
}

function LocalMatch({ mode, options, level, quick, seed, name, loadouts, onExit, onRematch, onNewDraft }: { mode: Mode; options: MatchOptions; level: number; quick: boolean; seed: number; name: string; loadouts?: [string[], string[]]; onExit: () => void; onRematch: (l: [string[], string[]]) => void; onNewDraft: () => void }) {
  const names: [string, string] = [name, mode === 'cpu' ? `CPU ${level}` : mode === 'practice' ? 'Target' : 'Player 2']
  const [draft] = useState<Draft>(() => {
    const d = createDraft(seed)
    if (loadouts) {
      d.pool = []
      d.picks = [loadouts[0].slice(), loadouts[1].slice()]
    } else if (quick) draftRandom(d)
    return d
  })
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const rng = useMemo(() => new Rng(seed + 1), [seed])
  const done = mode === 'practice' || draftDone(draft)

  useEffect(() => {
    if (done || mode !== 'cpu' || draft.turn !== 1) return
    const t = setTimeout(() => {
      draftPick(draft, aiDraftPick(draft, level, rng))
      bump()
    }, 450)
    return () => clearTimeout(t)
  })

  const ctl = useMemo(() => {
    if (!done) return null
    const state = createGame(seed, options, names, draft.picks, mode === 'practice')
    return new MatchController(state, mode === 'cpu' ? level : null)
  }, [done])

  if (!ctl)
    return (
      <DraftScreen
        draft={draft}
        names={names}
        canPick={mode !== 'cpu' || draft.turn === 0}
        onPick={(id) => {
          draftPick(draft, id)
          bump()
        }}
        onRandom={() => {
          draftRandom(draft)
          bump()
        }}
        onExit={onExit}
      />
    )
  return (
    <Battle
      ctl={ctl}
      onExit={onExit}
      onRematch={() => onRematch(draft.picks)}
      onNewDraft={onNewDraft}
      onReset={
        mode === 'practice'
          ? () => {
              const next = createGame(seed, options, names, [[], []], true)
              next.tanks[0].angle = ctl.angle
              next.tanks[0].power = ctl.power
              ctl.replace(next)
            }
          : undefined
      }
    />
  )
}

function OnlineSetup({ name, saveName, options, setOptions, onCreate, onJoin }: { name: string; saveName: (n: string) => void; options: MatchOptions; setOptions: (o: MatchOptions) => void; onCreate: () => void; onJoin: (code: string) => void }) {
  const [code, setCode] = useState('')
  return (
    <>
      <div className="relative">
        <Icon name="user" size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-500" />
        <input type="text" className="field pl-10!" placeholder="Nickname (optional)" aria-label="Nickname" maxLength={16} value={name} onChange={(e) => saveName(e.target.value)} />
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (code.length === 4) onJoin(code)
        }}
      >
        <input type="text" className="field num min-w-0 flex-1 text-center tracking-[0.5em] uppercase placeholder:tracking-[0.3em]" placeholder="CODE" aria-label="Room code" value={code} onChange={(e) => setCode(cleanCode(e.target.value))} />
        <button className="btn btn-ghost" disabled={code.length !== 4}>
          Join <Icon name="next" size={15} />
        </button>
      </form>
      <div className="flex items-center gap-3 text-[11px] font-semibold tracking-[0.14em] text-slate-500 uppercase">
        <span className="h-px flex-1 bg-white/8" /> or host a room <span className="h-px flex-1 bg-white/8" />
      </div>
      <OptionsPanel value={options} onChange={setOptions} compact />
      <button className="btn btn-primary w-full py-3.5!" onClick={onCreate}>
        <Icon name="globe" size={17} /> Create Room
      </button>
    </>
  )
}

function Online({ session, onExit }: { session: OnlineSession; onExit: () => void }) {
  useSyncExternalStore(session.subscribe, session.getVersion)
  const [copied, setCopied] = useState(false)
  const [edit, setEdit] = useState(false)
  const room = session.room

  if (session.fatal)
    return (
      <Shell>
        <div className="glass glass-strong pop p-7 text-center">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-rose-500/15 text-rose-300">
            <Icon name="alert" size={22} />
          </div>
          <p className="display mb-5 text-lg font-semibold">{session.error}</p>
          <button className="btn btn-primary" onClick={onExit}>
            Back to menu
          </button>
        </div>
      </Shell>
    )
  if (!room)
    return (
      <Shell>
        <div className="glass glass-strong pop flex items-center justify-center gap-3 p-6">
          <span className="spinner" />
          <p className="display text-lg font-semibold">{session.code ? `Joining ${session.code}…` : 'Creating room…'}</p>
        </div>
      </Shell>
    )

  const names: [string, string] = [room.seats[0]?.name ?? 'Player 1', room.seats[1]?.name ?? 'Player 2']
  const other = room.seats[1 - session.seat]
  const status = !session.connected ? 'Reconnecting…' : other && !other.connected ? `${other.name} disconnected` : undefined

  if (room.phase === 'draft' && room.draft)
    return (
      <DraftScreen
        draft={room.draft}
        names={names}
        status={status}
        canPick={room.draft.turn === session.seat}
        onPick={(weapon) => session.send({ t: 'pick', weapon })}
        onRandom={() => session.send({ t: 'random' })}
        onExit={onExit}
      />
    )

  if (session.match) {
    const mine = room.seats[session.seat]?.rematch
    return (
      <Battle
        ctl={session.match}
        onExit={onExit}
        status={status}
        onRematch={() => session.send({ t: 'rematch' })}
        onNewDraft={() => session.send({ t: 'rematch', draft: true })}
        rematchDisabled={mine}
        rematchLabel={mine ? 'Waiting…' : other?.rematch ? 'Accept Rematch' : 'Rematch'}
      />
    )
  }

  const link = `${location.origin}/?room=${room.code}`
  const host = session.seat === 0
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = link
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }
  return (
    <Shell wide>
      <div className="glass glass-strong rise p-5 sm:p-7">
        <div className="mb-5 flex items-center justify-between gap-2">
          <div>
            <div className="eyebrow">Online Match</div>
            <h1 className="display text-2xl font-bold">Lobby</h1>
          </div>
          <span className={`chip ${session.connected ? 'text-emerald-300!' : 'text-amber-300!'}`}>
            <span className={`h-2 w-2 rounded-full ${session.connected ? 'bg-emerald-400' : 'pulse-dot bg-amber-400'}`} />
            {session.connected ? 'Connected' : 'Reconnecting…'}
          </span>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="well flex flex-col items-center p-5 text-center">
            <div className="eyebrow mb-3">Room code</div>
            <div className="flex gap-2" data-testid="room-code">
              {room.code.split('').map((ch, i) => (
                <span key={i} className="code-tile">
                  {ch}
                </span>
              ))}
            </div>
            <div className="mt-4 flex w-full gap-2">
              <button className={`btn flex-1 ${copied ? 'btn-ghost text-emerald-300!' : 'btn-ghost'}`} onClick={copy}>
                <Icon name={copied ? 'check' : 'link'} size={16} /> {copied ? 'Copied' : 'Copy Link'}
              </button>
              {'share' in navigator && (
                <button className="btn btn-ghost px-3!" aria-label="Share invite link" onClick={() => navigator.share({ title: 'Pocket Tanks', url: link }).catch(() => {})}>
                  <Icon name="share" size={16} />
                </button>
              )}
            </div>
            <p className="mt-3 text-xs break-all text-slate-500 select-all">{link}</p>
          </div>
          <div className="flex flex-col gap-3">
            {[0, 1].map((i) => {
              const seat = room.seats[i]
              return (
                <div key={i} className="well flex items-center gap-3 p-3" style={{ borderColor: seat ? TEAM[i] + '55' : undefined }}>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl font-bold text-white" style={{ background: seat ? `linear-gradient(180deg, ${TEAM[i]}, color-mix(in srgb, ${TEAM[i]} 50%, #000))` : 'rgba(255,255,255,.06)', color: seat ? '#fff' : '#6f7b90' }}>
                    {seat ? `P${i + 1}` : <Icon name="user" size={18} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="eyebrow">Player {i + 1}{i === session.seat ? ' · You' : ''}</div>
                    <div className="display truncate font-semibold">{seat ? seat.name : 'Waiting for opponent…'}</div>
                  </div>
                  {seat ? (
                    <span className={`chip ${seat.connected ? 'text-emerald-300!' : 'text-amber-300!'}`}>
                      {seat.connected ? <Icon name="check" size={12} stroke={3} /> : <span className="pulse-dot h-2 w-2 rounded-full bg-amber-400" />}
                      {seat.connected ? 'Ready' : 'Away'}
                    </span>
                  ) : (
                    <span className="spinner h-4! w-4!" />
                  )}
                </div>
              )
            })}
            <div className="well p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="eyebrow">Match settings</span>
                {host && (
                  <button className="text-xs font-medium text-slate-300 hover:text-white" onClick={() => setEdit(!edit)}>
                    {edit ? 'Done' : 'Edit'}
                  </button>
                )}
              </div>
              {edit && host ? <OptionsPanel value={room.options} onChange={(options) => session.send({ t: 'options', options })} /> : <OptionsSummary value={room.options} />}
            </div>
          </div>
        </div>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          {host ? (
            <>
              <button className="btn btn-primary flex-1 py-3.5!" disabled={!room.seats[1]} onClick={() => session.send({ t: 'start', quick: false })}>
                <Icon name="grid" size={17} /> Start Weapon Shop
              </button>
              <button className="btn btn-ghost" disabled={!room.seats[1]} onClick={() => session.send({ t: 'start', quick: true })}>
                <Icon name="bolt" size={15} /> Quick Start
              </button>
            </>
          ) : (
            <p className="flex flex-1 items-center justify-center gap-2 py-3 text-sm text-slate-300">
              <span className="spinner h-4! w-4!" /> Waiting for {names[0]} to start…
            </p>
          )}
          <button className="btn btn-ghost" onClick={onExit}>
            Leave room
          </button>
        </div>
        {session.error && <p className="mt-3 text-center text-sm text-rose-400">{session.error}</p>}
      </div>
    </Shell>
  )
}
