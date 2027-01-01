import { useEffect, useMemo, useReducer, useState, type ComponentType, type KeyboardEvent as ReactKey } from 'react'
import { aiDraftPick } from '../shared/ai'
import { DEFAULT_OPTIONS, VOLLEYS, createDraft, createGame, draftDone, draftPick, draftRandom, freshSeed, restore, sanitizeOptions, snapshot, type Draft, type MatchOptions, type Snapshot } from '../shared/game'
import { Rng } from '../shared/math'
import { localNames } from '../shared/protocol'
import { WEAPONS } from '../shared/weapons'
import { ArsenalBrowser } from './Arsenal'
import { audio } from './audio'
import { Backdrop } from './Backdrop'
import { Battle } from './Battle'
import { MatchController, type MatchStats } from './controller'
import { DraftScreen } from './DraftScreen'
import { setTeamPair } from './gfx/biome'
import { Icon, type IconName } from './icons'
import { Logo } from './Logo'
import { MatchSettings } from './MatchSettings'
import type { OnlineSession } from './online'
import { Slider } from './Options'
import { isPaused, platform } from './platform'
import { TEAM } from './renderer'
import { SettingsButton } from './SettingsPanel'
import { TankPortrait } from './ui'

type Mode = 'cpu' | 'local' | 'practice'
type Choice = Mode | 'online'
type Screen =
  | { kind: 'menu' }
  | LocalScreen
  | { kind: 'online'; session: OnlineSession }
type LocalScreen = { kind: 'local'; mode: Mode; options: MatchOptions; level: number; quick: boolean; seed: number; avoid?: string[]; saved?: SavedMatch }

interface SavedMatch {
  screen: Omit<LocalScreen, 'saved'>
  draft: Draft
  state?: Snapshot
  stats?: MatchStats
  aim?: { angle: number; power: number; weapon: string }
}

/** Online play, supplied only by the web build. */
export interface OnlineMode {
  entry: Omit<ModeEntry, 'id'>
  Setup: ComponentType<{ name: string; saveName: (n: string) => void; options: MatchOptions; setOptions: (o: MatchOptions) => void; onCreate: () => void; onJoin: (code: string) => void }>
  Screen: ComponentType<{ session: OnlineSession; onExit: () => void }>
  open(name: string, target: { create: MatchOptions } | { code: string }): OnlineSession
  resume(): OnlineSession | null
}

const ALL_IDS = WEAPONS.map((w) => w.id)

const store = platform.store

function savedPacks(): MatchOptions {
  try {
    if (platform.rememberSetup) {
      const all = store.get('craterfall-options')
      if (all) return sanitizeOptions(JSON.parse(all))
    }
    const packs = sanitizeOptions({ packs: JSON.parse(store.get('craterfall-packs') ?? 'null') }).packs
    return packs ? { ...DEFAULT_OPTIONS, packs } : DEFAULT_OPTIONS
  } catch {
    return DEFAULT_OPTIONS
  }
}

function savedLevel() {
  const n = platform.rememberSetup ? Number(store.get('craterfall-level')) : 0
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : 5
}

function savedMatch(): LocalScreen | null {
  try {
    const raw = platform.loadMatch()
    if (!raw) return null
    const saved = JSON.parse(raw) as SavedMatch
    if (saved.screen?.kind !== 'local' || !saved.draft) return null
    return { ...saved.screen, options: sanitizeOptions(saved.screen.options), saved }
  } catch {
    return null
  }
}

const newSeed = () => (Math.random() * 2 ** 31) >>> 0 || 1
let lastSeed: number | undefined
const matchSeed = (o: MatchOptions) => (lastSeed = freshSeed(o, newSeed, lastSeed))

const track = platform.track

interface ModeEntry {
  id: Choice
  title: string
  desc: string
  icon: IconName
  color: string
}

const MODES: ModeEntry[] = [
  { id: 'cpu', title: 'vs CPU', desc: 'Ten levels of challenge', icon: 'cpu', color: '#ff7a45' },
  { id: 'local', title: 'Pass & Play', desc: 'Two players, one device', icon: 'duo', color: '#f5c451' },
  { id: 'practice', title: 'Target Practice', desc: `Test all ${WEAPONS.length} weapons`, icon: 'target', color: '#7fd18b' },
]

const RANKS = ['Recruit', 'Private', 'Corporal', 'Sergeant', 'Lieutenant', 'Captain', 'Major', 'Colonel', 'General', 'Legend']

const OFFLINE_MODES = MODES.filter((m) => m.id !== 'practice')

function webModes(online: OnlineMode): ModeEntry[] {
  const [cpu, ...rest] = MODES
  return [cpu, { id: 'online', ...online.entry }, ...rest]
}

export function App({ online }: { online?: OnlineMode }) {
  const modes = useMemo(() => (online ? webModes(online) : OFFLINE_MODES), [online])
  const [name, setName] = useState(() => store.get('craterfall-name') ?? '')
  const [name2, setName2] = useState(() => store.get('craterfall-name-2') ?? '')
  const [options, setOptionsState] = useState<MatchOptions>(savedPacks)
  const setOptions = (o: MatchOptions) => {
    setOptionsState(o)
    store.set('craterfall-packs', JSON.stringify(o.packs ?? null))
    if (platform.rememberSetup) store.set('craterfall-options', JSON.stringify(o))
  }
  const [catalog, setCatalog] = useState(false)
  const [level, setLevelState] = useState(savedLevel)
  const setLevel = (n: number) => {
    setLevelState(n)
    if (platform.rememberSetup) store.set('craterfall-level', String(n))
  }
  const [mode, setModeState] = useState<Choice>(() => (platform.rememberSetup && store.get('craterfall-mode') === 'local' ? 'local' : 'cpu'))
  const setMode = (m: Choice) => {
    setModeState(m)
    if (platform.rememberSetup) store.set('craterfall-mode', m)
  }
  const [screen, setScreen] = useState<Screen>(() => {
    const session = online?.resume()
    if (session) return { kind: 'online', session }
    return savedMatch() ?? { kind: 'menu' }
  })

  useEffect(() => {
    platform.inMatch(screen.kind !== 'menu')
    if (screen.kind === 'menu') {
      platform.saveMatch(null)
      audio.scene('menu')
    }
  }, [screen.kind])

  useEffect(() => {
    const unlock = () => audio.unlock()
    // iOS only lets audio start on the end of a touch.
    const events = platform.native ? ['pointerdown', 'pointerup', 'touchend', 'click'] : ['pointerdown']
    for (const e of events) window.addEventListener(e, unlock, true)
    // The iOS shell allows playback at once, so the theme starts with the menu.
    if (platform.native) unlock()
    window.addEventListener('keydown', unlock)
    return () => {
      for (const e of events) window.removeEventListener(e, unlock, true)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  // Hardware keyboard shortcuts on the title screen.
  useEffect(() => {
    if (!platform.native || screen.kind !== 'menu') return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.defaultPrevented) return
      if (e.target instanceof HTMLInputElement || document.querySelector('.modal-shade')) return
      const menu = document.querySelector('.menu-screen')
      const press = (sel: string) => {
        e.preventDefault()
        menu?.querySelector<HTMLElement>(sel)?.click()
      }
      const key = e.key.toLowerCase()
      if (key === '1' || key === '2') press(`.mode-item:nth-child(${key})`)
      else if (key === 'q') press('.start-actions .btn-ghost')
      else if (key === 'b') press('.top-tools .icon-btn')
      else if (key === 's') press('.top-tools .icon-btn:last-of-type')
      else if (key === 'enter' && !(e.target instanceof HTMLButtonElement)) press('.start-actions .btn-primary')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [screen.kind])

  const saveName = (n: string) => {
    setName(n)
    store.set('craterfall-name', n)
  }
  const saveName2 = (n: string) => {
    setName2(n)
    store.set('craterfall-name-2', n)
  }

  const home = () => {
    if (screen.kind === 'online') screen.session.leave()
    if (online) history.replaceState(null, '', location.pathname)
    setScreen({ kind: 'menu' })
  }

  const startLocal = (m: Mode, quick: boolean) => {
    audio.play('deploy')
    track('new-game', { mode: m, quick })
    setScreen({ kind: 'local', mode: m, options, level, quick, seed: matchSeed(options) })
  }

  switch (screen.kind) {
    case 'menu': {
      const cur = modes.find((m) => m.id === mode)!
      setTeamPair(0)
      return (
        <div className="menu-screen relative h-full overflow-hidden">
          <Backdrop hero />
          <div className="title-shade pointer-events-none fixed inset-0" />
          <div className="safe scroll-thin relative h-full overflow-y-auto">
            <div className="title-layout">
              <div className="top-tools absolute z-10 flex gap-2">
                <button className="icon-btn" aria-label="Browse arsenal" title="Browse arsenal" onClick={() => setCatalog(true)}>
                  <Icon name="book" />
                </button>
                <SettingsButton />
              </div>
              <div className="title-brand rise" data-testid="title">
                <Logo />
                <button className="brand-tag" onClick={() => setCatalog(true)}>
                  <span><b className="num">{WEAPONS.length}</b> weapons</span> <i>·</i> <span><b className="num">{VOLLEYS}</b> volleys</span> <i>·</i> <span>Highest score wins</span>
                </button>
              </div>

              <nav className="mode-rail rise" style={{ animationDelay: '60ms' }} aria-label="Game mode">
                {modes.map((m) => (
                  <button
                    key={m.id}
                    className="mode-item"
                    aria-pressed={mode === m.id}
                    style={{ ['--c' as string]: m.color }}
                    onClick={() => {
                      audio.play('select')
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
                  {mode === 'online' && online ? (
                    <online.Setup
                      name={name}
                      saveName={saveName}
                      options={options}
                      setOptions={setOptions}
                      onCreate={() => {
                        track('online-created')
                        setScreen({ kind: 'online', session: online.open(name, { create: options }) })
                      }}
                      onJoin={(code) => setScreen({ kind: 'online', session: online.open(name, { code }) })}
                    />
                  ) : mode === 'online' ? null : (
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
                            <input
                              type="text"
                              className="callsign"
                              placeholder="Player 1"
                              aria-label="Nickname"
                              maxLength={16}
                              value={name}
                              onChange={(e) => saveName(e.target.value)}
                              {...(platform.native ? { autoComplete: 'off', autoCapitalize: 'words', enterKeyHint: 'done' as const, onKeyDown: (e: ReactKey<HTMLInputElement>) => e.key === 'Enter' && e.currentTarget.blur() } : {})}
                            />
                          </div>
                          <span className="vs head">VS</span>
                          <div className="fighter" style={{ ['--c' as string]: TEAM[1] }}>
                            <TankPortrait i={1} width={96} />
                            <span className="callsign fixed-name">{`CPU ${level}`}</span>
                          </div>
                        </div>
                      )}
                      {mode === 'cpu' && <Slider label={`CPU difficulty · ${RANKS[level - 1]}`} value={level} min={1} max={10} onChange={setLevel} />}
                      <MatchSettings options={options} setOptions={setOptions} />
                      {mode === 'practice' ? (
                        <button className="btn btn-primary btn-lg w-full" data-quiet onClick={() => startLocal(mode, true)}>
                          <Icon name="target" size={18} /> Start Practice
                        </button>
                      ) : (
                        <div className="start-actions grid gap-2" data-quiet>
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
          onRematch={(avoid) => setScreen({ ...screen, seed: matchSeed(screen.options), quick: true, avoid, saved: undefined })}
          onNewDraft={() => setScreen({ ...screen, seed: matchSeed(screen.options), quick: false, avoid: undefined, saved: undefined })}
        />
      )
    case 'online':
      return online ? <online.Screen session={screen.session} onExit={home} /> : null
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

function LocalMatch({ mode, options, level, quick, seed, names, avoid, saved, onExit, onRematch, onNewDraft }: LocalScreen & { names: [string, string]; onExit: () => void; onRematch: (avoid: string[]) => void; onNewDraft: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => {
    if (saved) return saved.draft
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
      if (isPaused()) return bump()
      draftPick(draft, aiDraftPick(draft, level, rng))
      audio.play('equip', { vol: 0.6, pan: 0.4, rate: 0.85 })
      bump()
    }, 450)
    return () => clearTimeout(t)
  })

  const ctl = useMemo(() => {
    if (!done) return null
    const state = saved?.state ? restore(saved.state) : createGame(seed, options, names, draft.picks, mode === 'practice')
    const c = new MatchController(state, mode === 'cpu' ? level : null)
    if (mode === 'practice') c.weapon = new Rng(seed).pick(state.tanks[0].weapons)
    if (saved?.stats) c.stats = saved.stats
    if (saved?.aim) {
      c.angle = saved.aim.angle
      c.power = saved.aim.power
      if (state.tanks[state.turn].weapons.includes(saved.aim.weapon)) c.weapon = saved.aim.weapon
    }
    return c
  }, [done])

  useEffect(() => {
    if (!platform.native) return
    const screen = { kind: 'local' as const, mode, options, level, quick, seed }
    if (!ctl) return platform.saveMatch(JSON.stringify({ screen, draft } satisfies SavedMatch))
    let last = ''
    const save = () => {
      // A shot in flight is saved once it lands.
      if (ctl.sim) return
      const key = `${ctl.state.shots}:${ctl.state.turn}:${ctl.state.tanks[0].moves}:${ctl.state.tanks[1].moves}:${ctl.state.over}`
      if (key === last) return
      last = key
      const data: SavedMatch = { screen, draft, state: snapshot(ctl.state), stats: ctl.stats, aim: { angle: ctl.angle, power: ctl.power, weapon: ctl.weapon } }
      platform.saveMatch(JSON.stringify(data))
    }
    save()
    const off = ctl.subscribe(save)
    return () => void off()
  })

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
