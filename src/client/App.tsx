import { useEffect, useMemo, useReducer, useState, useSyncExternalStore, type ReactNode } from 'react'
import { aiDraftPick } from '../shared/ai'
import { DEFAULT_OPTIONS, VOLLEYS, createDraft, createGame, draftDone, draftPick, draftRandom, freshSeed, sanitizeOptions, type Draft, type MatchOptions } from '../shared/game'
import { Rng } from '../shared/math'
import { cleanCode, localNames } from '../shared/protocol'
import { WEAPONS } from '../shared/weapons'
import { ArsenalBrowser } from './Arsenal'
import { arsenalSize, packsLabel } from './armory'
import { audio } from './audio'
import { Backdrop } from './Backdrop'
import { Battle } from './Battle'
import { MatchController } from './controller'
import { DraftScreen } from './DraftScreen'
import { setTeamPair } from './gfx/biome'
import { Icon, type IconName } from './icons'
import { OnlineSession } from './online'
import { FieldPicker, OptionsPanel, OptionsSummary, PackPicker, RandomPick, Slider, windName } from './Options'
import { TEAM } from './renderer'
import { MuteButton, TankPortrait } from './ui'

type Mode = 'cpu' | 'local' | 'practice'
type Choice = Mode | 'online'
type Screen =
  | { kind: 'menu' }
  | { kind: 'local'; mode: Mode; options: MatchOptions; level: number; quick: boolean; seed: number; avoid?: string[] }
  | { kind: 'online'; session: OnlineSession }

const ALL_IDS = WEAPONS.map((w) => w.id)

function savedPacks(): MatchOptions {
  try {
    const packs = sanitizeOptions({ packs: JSON.parse(localStorage.getItem('pt-packs') ?? 'null') }).packs
    return packs ? { ...DEFAULT_OPTIONS, packs } : DEFAULT_OPTIONS
  } catch {
    return DEFAULT_OPTIONS
  }
}

const newSeed = () => (Math.random() * 2 ** 31) >>> 0 || 1
let lastSeed: number | undefined
const matchSeed = (o: MatchOptions) => (lastSeed = freshSeed(o, newSeed, lastSeed))

function track(event: string, data?: Record<string, string | number | boolean>) {
  try {
    ;(window as Window & { umami?: { track: (e: string, d?: object) => void } }).umami?.track(event, data)
  } catch {
    // analytics is optional
  }
}

const MODES: { id: Choice; title: string; desc: string; icon: IconName; color: string }[] = [
  { id: 'cpu', title: 'vs CPU', desc: 'Ten levels of challenge', icon: 'cpu', color: '#ff7a45' },
  { id: 'online', title: 'Online Match', desc: 'Invite a friend with a code', icon: 'globe', color: '#3fb8ff' },
  { id: 'local', title: 'Pass & Play', desc: 'Two players, one device', icon: 'duo', color: '#f5c451' },
  { id: 'practice', title: 'Target Practice', desc: `Test all ${WEAPONS.length} weapons`, icon: 'target', color: '#7fd18b' },
]

export function App() {
  const [name, setName] = useState(() => localStorage.getItem('pt-name') ?? '')
  const [name2, setName2] = useState(() => localStorage.getItem('pt-name-2') ?? '')
  const [options, setOptionsState] = useState<MatchOptions>(savedPacks)
  const setOptions = (o: MatchOptions) => {
    setOptionsState(o)
    localStorage.setItem('pt-packs', JSON.stringify(o.packs ?? null))
  }
  const [catalog, setCatalog] = useState(false)
  const [level, setLevel] = useState(5)
  const [mode, setMode] = useState<Choice>('cpu')
  const [screen, setScreen] = useState<Screen>(() => {
    const code = cleanCode(new URLSearchParams(location.search).get('room') ?? '')
    return code.length === 4 ? { kind: 'online', session: new OnlineSession(localStorage.getItem('pt-name') ?? '', { code }) } : { kind: 'menu' }
  })

  useEffect(() => {
    const unlock = () => audio.unlock()
    window.addEventListener('pointerdown', unlock, true)
    window.addEventListener('keydown', unlock)
    return () => {
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  const saveName = (n: string) => {
    setName(n)
    localStorage.setItem('pt-name', n)
  }
  const saveName2 = (n: string) => {
    setName2(n)
    localStorage.setItem('pt-name-2', n)
  }

  const home = () => {
    if (screen.kind === 'online') screen.session.leave()
    history.replaceState(null, '', location.pathname)
    setScreen({ kind: 'menu' })
  }

  const startLocal = (m: Mode, quick: boolean) => {
    audio.play('click')
    track('new-game', { mode: m, quick })
    setScreen({ kind: 'local', mode: m, options, level, quick, seed: matchSeed(options) })
  }

  switch (screen.kind) {
    case 'menu': {
      const cur = MODES.find((m) => m.id === mode)!
      setTeamPair(0)
      return (
        <div className="relative h-full overflow-hidden">
          <Backdrop theme={options.theme ?? 'auto'} hero />
          <div className="title-shade pointer-events-none fixed inset-0" />
          <div className="safe scroll-thin relative h-full overflow-y-auto">
            <div className="title-layout">
              <div className="top-tools absolute z-10 flex gap-2">
                <button className="icon-btn" aria-label="Browse arsenal" title="Browse arsenal" onClick={() => setCatalog(true)}>
                  <Icon name="book" />
                </button>
                <MuteButton />
              </div>
              <div className="title-brand rise" data-testid="title">
                <h1 className="wordmark">
                  <span>Pocket</span>
                  <em>Tanks</em>
                </h1>
                <button className="brand-tag" onClick={() => setCatalog(true)}>
                  <span><b className="num">{WEAPONS.length}</b> weapons</span> <i>·</i> <span><b className="num">{VOLLEYS}</b> volleys</span> <i>·</i> <span>Highest score wins</span>
                </button>
              </div>

              <nav className="mode-rail rise" style={{ animationDelay: '60ms' }} aria-label="Game mode">
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    className="mode-item"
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
                    <span className="min-w-0 flex-1">
                      <span className="mode-title">{m.title}</span>
                      <span className="mode-desc">{m.desc}</span>
                    </span>
                    <Icon name="next" size={16} className="mode-arrow" />
                  </button>
                ))}
              </nav>

              <section key={mode} className="panel brief slide-in" style={{ ['--c' as string]: cur.color }}>
                <div className="brief-head">
                  <Icon name={cur.icon} size={15} />
                  <span className="head">{mode === 'online' ? 'Lobby setup' : mode === 'practice' ? 'Firing range' : 'Battle setup'}</span>
                </div>
                <div className="brief-body space-y-4 p-4">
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
                      {mode === 'local' && (
                        <div className="versus pass-play">
                          <NameFighter i={0} value={name} onChange={saveName} />
                          <span className="vs head">VS</span>
                          <NameFighter i={1} value={name2} onChange={saveName2} />
                        </div>
                      )}
                      {mode === 'cpu' && (
                        <div className="versus">
                          <div className="fighter" style={{ ['--c' as string]: TEAM[0] }}>
                            <TankPortrait i={0} width={96} />
                            <input type="text" className="callsign" placeholder="Player 1" aria-label="Nickname" maxLength={16} value={name} onChange={(e) => saveName(e.target.value)} />
                          </div>
                          <span className="vs head">VS</span>
                          <div className="fighter" style={{ ['--c' as string]: TEAM[1] }}>
                            <TankPortrait i={1} width={96} />
                            <span className="callsign fixed-name">{`CPU ${level}`}</span>
                          </div>
                        </div>
                      )}
                      {mode === 'cpu' && <Slider label="CPU difficulty" value={level} min={1} max={10} onChange={setLevel} />}
                      <MatchSettings options={options} setOptions={setOptions} />
                      {mode === 'practice' ? (
                        <button className="btn btn-primary btn-lg w-full" onClick={() => startLocal(mode, true)}>
                          <Icon name="target" size={18} /> Start Practice
                        </button>
                      ) : (
                        <div className="start-actions grid gap-2">
                          <button className="btn btn-primary btn-lg w-full" onClick={() => startLocal(mode, false)}>
                            Weapon Shop Draft <Icon name="next" size={18} stroke={2.6} />
                          </button>
                          <button className="btn btn-ghost w-full" title="Start with random weapons" onClick={() => startLocal(mode, true)}>
                            <Icon name="bolt" size={14} /> Quick Start
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </section>
            </div>
          </div>
          {catalog && <ArsenalBrowser ids={ALL_IDS} onClose={() => setCatalog(false)} />}
        </div>
      )
    }
    case 'local':
      return (
        <LocalMatch
          key={screen.seed}
          {...screen}
          names={localNames(screen.mode, name, name2, screen.level)}
          onExit={home}
          // A rematch always starts at once with a fresh loadout.
          onRematch={(avoid) => setScreen({ ...screen, seed: matchSeed(screen.options), quick: true, avoid })}
          onNewDraft={() => setScreen({ ...screen, seed: matchSeed(screen.options), quick: false, avoid: undefined })}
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

/** A Pass & Play tank whose name can be edited. */
function NameFighter({ i, value, onChange }: { i: 0 | 1; value: string; onChange: (n: string) => void }) {
  const label = `Player ${i + 1}`
  return (
    <label className="fighter" style={{ ['--c' as string]: TEAM[i] }}>
      <TankPortrait i={i} width={96} />
      <input
        type="text"
        className="callsign"
        placeholder={label}
        aria-label={`${label} name`}
        maxLength={16}
        autoComplete="off"
        autoCapitalize="words"
        enterKeyHint={i === 0 ? 'next' : 'done'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          e.preventDefault()
          const next = i === 0 ? e.currentTarget.closest('.versus')?.querySelectorAll('input')[1] : undefined
          if (next) next.focus()
          else e.currentTarget.blur()
        }}
      />
    </label>
  )
}

/** Battlefield choices, with collapsible weather and arsenal settings. */
function MatchSettings({ options, setOptions }: { options: MatchOptions; setOptions: (o: MatchOptions) => void }) {
  const [open, setOpen] = useState<'field' | 'packs' | null>(null)
  const packs = packsLabel(options.packs)
  const row = (id: 'field' | 'packs', icon: IconName, label: string, value: ReactNode) => (
    <button type="button" className="setting-row" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
      <Icon name={icon} size={16} className="shrink-0 text-slate-400" />
      <span className="eyebrow text-[10.5px]! text-slate-300!">{label}</span>
      <span className="ml-auto min-w-0 truncate text-[12.5px] font-medium text-white">{value}</span>
      <Icon name={open === id ? 'up' : 'down'} size={14} className="shrink-0 text-slate-400" />
    </button>
  )
  return (
    <div className="well divide-y divide-white/6 overflow-hidden">
      <FieldPicker value={options} onChange={setOptions} />
      {row('field', 'wind', 'Wind & sides', options.randomWind && options.variety ? <RandomPick /> : <>{windName(options)} · {options.variety ? 'Random sides' : 'Fixed sides'}</>)}
      {open === 'field' && (
        <div className="setting-panel fade p-3">
          <OptionsPanel value={options} onChange={setOptions} compact />
        </div>
      )}
      {row('packs', 'crate', 'Weapons', <>{packs === 'Random' ? <RandomPick /> : packs} · <span className="num">{arsenalSize(options.packs)}</span></>)}
      {open === 'packs' && (
        <div className="setting-panel fade p-3">
          <PackPicker value={options} onChange={setOptions} />
        </div>
      )}
    </div>
  )
}

function Shell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="relative h-full overflow-hidden">
      <Backdrop theme="twilight" />
      <div className="pointer-events-none fixed inset-0 bg-[rgba(8,11,18,.55)]" />
      <div className="safe scroll-thin relative h-full overflow-y-auto">
        <div className={`shell mx-auto flex min-h-full flex-col justify-center px-4 py-14 ${wide ? 'shell-wide max-w-3xl' : 'max-w-md'}`}>
          <div className="shell-body">
            <div className="top-tools absolute z-10">
              <MuteButton />
            </div>
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

function LocalMatch({ mode, options, level, quick, seed, names, avoid, onExit, onRematch, onNewDraft }: { mode: Mode; options: MatchOptions; level: number; quick: boolean; seed: number; names: [string, string]; avoid?: string[]; onExit: () => void; onRematch: (avoid: string[]) => void; onNewDraft: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => {
    const d = createDraft(seed, options.packs, avoid)
    if (quick) draftRandom(d)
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
    const c = new MatchController(state, mode === 'cpu' ? level : null)
    if (mode === 'practice') c.weapon = new Rng(seed).pick(state.tanks[0].weapons)
    return c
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
        options={options}
        onRestock={draft.picks[0].length + draft.picks[1].length === 0 ? () => setDraft({ ...createDraft(newSeed(), options.packs), seed }) : undefined}
      />
    )
  return (
    <Battle
      ctl={ctl}
      onExit={onExit}
      onRematch={() => onRematch([...draft.picks[0], ...draft.picks[1]])}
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
      <MatchSettings options={options} setOptions={setOptions} />
      <button className="btn btn-primary btn-lg w-full" onClick={onCreate}>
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
        options={room.options}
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

  setTeamPair(0)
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
      <div className="lobby glass glass-strong rise p-5 sm:p-7">
        <div className="lobby-head mb-5 flex items-center justify-between gap-2">
          <div>
            <div className="eyebrow">Online Match</div>
            <h1 className="display text-2xl font-bold">Lobby</h1>
          </div>
          <span className={`chip ${session.connected ? 'text-emerald-300!' : 'text-amber-300!'}`}>
            <span className={`h-2 w-2 rounded-full ${session.connected ? 'bg-emerald-400' : 'pulse-dot bg-amber-400'}`} />
            {session.connected ? 'Connected' : 'Reconnecting…'}
          </span>
        </div>
        <div className="lobby-body grid gap-5 md:grid-cols-2">
          <div className="lobby-code well flex flex-col items-center p-5 text-center">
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
          <div className="lobby-seats flex flex-col gap-3">
            {[0, 1].map((i) => {
              const seat = room.seats[i]
              return (
                <div key={i} className="well flex items-center gap-3 p-3" style={{ borderColor: seat ? TEAM[i] + '55' : undefined }}>
                  <span className={`shrink-0 ${seat ? '' : 'opacity-30 grayscale'}`}>
                    <TankPortrait i={i} width={60} />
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
              {edit && host ? <MatchSettings options={room.options} setOptions={(options) => session.send({ t: 'options', options })} /> : <OptionsSummary value={room.options} />}
            </div>
          </div>
        </div>
        <div className="lobby-actions mt-5 flex flex-col gap-2 sm:flex-row">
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
        {session.error && <p className="lobby-error mt-3 text-center text-sm text-rose-400">{session.error}</p>}
      </div>
    </Shell>
  )
}
