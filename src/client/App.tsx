import { useEffect, useMemo, useReducer, useState, useSyncExternalStore, type ReactNode } from 'react'
import { aiDraftPick } from '../shared/ai'
import { DEFAULT_OPTIONS, createDraft, createGame, draftDone, draftPick, draftRandom, type Draft, type MatchOptions } from '../shared/game'
import { Rng } from '../shared/math'
import { cleanCode, cleanName } from '../shared/protocol'
import { audio } from './audio'
import { Battle, MuteButton } from './Battle'
import { MatchController } from './controller'
import { DraftScreen } from './DraftScreen'
import { OnlineSession } from './online'
import { OptionsPanel, Slider } from './Options'
import { TEAM } from './renderer'

type Mode = 'cpu' | 'local' | 'practice'
type Screen =
  | { kind: 'menu' }
  | { kind: 'setup'; mode: Mode | 'online' }
  | { kind: 'local'; mode: Mode; options: MatchOptions; level: number; quick: boolean; seed: number }
  | { kind: 'online'; session: OnlineSession }

const newSeed = () => (Math.random() * 2 ** 31) >>> 0 || 1

function track(event: string, data?: Record<string, string | number | boolean>) {
  try {
    ;(window as Window & { umami?: { track: (e: string, d?: object) => void } }).umami?.track(event, data)
  } catch {
    // analytics is optional
  }
}

export function App() {
  const [name, setName] = useState(() => localStorage.getItem('pt-name') ?? '')
  const [options, setOptions] = useState<MatchOptions>(DEFAULT_OPTIONS)
  const [level, setLevel] = useState(5)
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

  const startLocal = (mode: Mode, quick: boolean) => {
    audio.play('click')
    track('new-game', { mode, quick })
    setScreen({ kind: 'local', mode, options, level, quick, seed: newSeed() })
  }

  switch (screen.kind) {
    case 'menu':
      return (
        <Shell>
          <div className="text-center" data-testid="title">
            <img src="/icon.svg" alt="" className="mx-auto h-20 w-20 drop-shadow-xl" />
            <h1 className="mt-3 text-5xl font-black tracking-tight text-white sm:text-6xl">
              Pocket <span className="text-orange-400">Tanks</span>
            </h1>
            <p className="mt-2 text-slate-300">Classic artillery. 30 weapons. 10 volleys. Most points wins.</p>
          </div>
          <div className="panel mt-6 space-y-2 p-4">
            <input
              type="text"
              className="w-full rounded-xl bg-black/30 px-3 py-2.5 outline-none ring-orange-400 focus:ring-2"
              placeholder="Nickname (optional)"
              maxLength={16}
              value={name}
              onChange={(e) => saveName(e.target.value)}
            />
            <button className="btn btn-primary w-full py-3 text-lg" onClick={() => setScreen({ kind: 'setup', mode: 'online' })}>
              Play Online
            </button>
            <button className="btn btn-ghost w-full py-3" onClick={() => setScreen({ kind: 'setup', mode: 'cpu' })}>
              1 Player vs CPU
            </button>
            <button className="btn btn-ghost w-full py-3" onClick={() => setScreen({ kind: 'setup', mode: 'local' })}>
              2 Player Pass &amp; Play
            </button>
            <button className="btn btn-ghost w-full py-3" onClick={() => setScreen({ kind: 'setup', mode: 'practice' })}>
              Target Practice
            </button>
            <button className="w-full cursor-pointer pt-1 text-sm font-semibold text-orange-300 hover:underline" onClick={() => startLocal('cpu', true)}>
              Quick start vs CPU →
            </button>
          </div>
          <p className="mt-4 hidden text-center text-xs text-slate-500 sm:block">←/→ angle · ↑/↓ power · ,/. move · A/Z weapon · Space fire</p>
        </Shell>
      )
    case 'setup':
      if (screen.mode === 'online')
        return (
          <OnlineSetup
            options={options}
            setOptions={setOptions}
            onBack={home}
            onCreate={() => {
              track('online-created')
              setScreen({ kind: 'online', session: new OnlineSession(name, { create: options }) })
            }}
            onJoin={(code) => setScreen({ kind: 'online', session: new OnlineSession(name, { code }) })}
          />
        )
      {
        const mode = screen.mode
        const title = mode === 'cpu' ? '1 Player vs CPU' : mode === 'local' ? 'Pass & Play' : 'Target Practice'
        return (
          <Shell>
            <h1 className="mb-4 text-center text-3xl font-black">{title}</h1>
            <div className="panel space-y-4 p-4">
              {mode === 'cpu' && <Slider label="CPU difficulty" value={level} min={1} max={10} onChange={setLevel} />}
              <OptionsPanel value={options} onChange={setOptions} />
              {mode === 'practice' ? (
                <button className="btn btn-primary w-full py-3" onClick={() => startLocal(mode, true)}>
                  Start Practice
                </button>
              ) : (
                <>
                  <button className="btn btn-primary w-full py-3" onClick={() => startLocal(mode, false)}>
                    Weapon Shop Draft
                  </button>
                  <button className="btn btn-ghost w-full" onClick={() => startLocal(mode, true)}>
                    Quick Start (random weapons)
                  </button>
                </>
              )}
              <button className="w-full cursor-pointer text-sm text-slate-400" onClick={home}>
                Back
              </button>
            </div>
          </Shell>
        )
      }
    case 'local':
      return (
        <LocalMatch
          key={screen.seed}
          {...screen}
          name={cleanName(name, 'Player 1')}
          onExit={home}
          onRematch={() => setScreen({ ...screen, seed: newSeed() })}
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

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="menu-bg safe relative h-full overflow-y-auto">
      <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3">
        <MuteButton />
      </div>
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-center px-4 py-8">{children}</div>
    </div>
  )
}

function LocalMatch({ mode, options, level, quick, seed, name, onExit, onRematch }: { mode: Mode; options: MatchOptions; level: number; quick: boolean; seed: number; name: string; onExit: () => void; onRematch: () => void }) {
  const names: [string, string] = [name, mode === 'cpu' ? `CPU ${level}` : mode === 'practice' ? 'Target' : 'Player 2']
  const [draft] = useState<Draft>(() => {
    const d = createDraft(seed)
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
    }, 350)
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
      onRematch={onRematch}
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

function OnlineSetup({ options, setOptions, onBack, onCreate, onJoin }: { options: MatchOptions; setOptions: (o: MatchOptions) => void; onBack: () => void; onCreate: () => void; onJoin: (code: string) => void }) {
  const [code, setCode] = useState('')
  return (
    <Shell>
      <h1 className="mb-4 text-center text-3xl font-black">Play Online</h1>
      <div className="panel space-y-4 p-4">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (code.length === 4) onJoin(code)
          }}
        >
          <input
            type="text"
            className="min-w-0 flex-1 rounded-xl bg-black/30 px-3 py-2.5 text-center font-mono tracking-[0.4em] uppercase outline-none ring-orange-400 focus:ring-2"
            placeholder="CODE"
            aria-label="Room code"
            value={code}
            onChange={(e) => setCode(cleanCode(e.target.value))}
          />
          <button className="btn btn-ghost" disabled={code.length !== 4}>
            Join
          </button>
        </form>
        <div className="border-t border-white/10 pt-4">
          <OptionsPanel value={options} onChange={setOptions} />
        </div>
        <button className="btn btn-primary w-full py-3" onClick={onCreate}>
          Create Room
        </button>
        <button className="w-full cursor-pointer text-sm text-slate-400" onClick={onBack}>
          Back
        </button>
      </div>
    </Shell>
  )
}

function Online({ session, onExit }: { session: OnlineSession; onExit: () => void }) {
  useSyncExternalStore(session.subscribe, session.getVersion)
  const [copied, setCopied] = useState(false)
  const room = session.room

  if (session.fatal)
    return (
      <Shell>
        <div className="panel p-6 text-center">
          <p className="mb-4 text-lg font-bold">{session.error}</p>
          <button className="btn btn-primary" onClick={onExit}>
            Back to menu
          </button>
        </div>
      </Shell>
    )
  if (!room)
    return (
      <Shell>
        <p className="text-center text-lg font-bold">Connecting…</p>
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
        rematchDisabled={mine}
        rematchLabel={mine ? 'Waiting…' : other?.rematch ? 'Accept Rematch' : 'Rematch'}
      />
    )
  }

  const link = `${location.origin}/?room=${room.code}`
  const host = session.seat === 0
  return (
    <Shell>
      <h1 className="mb-4 text-center text-3xl font-black">Room {room.code}</h1>
      <div className="panel space-y-4 p-4">
        <div className="text-center">
          <div className="font-mono text-5xl font-black tracking-[0.3em] text-orange-400" data-testid="room-code">
            {room.code}
          </div>
          <button
            className="btn btn-ghost mt-3 text-sm"
            onClick={async () => {
              try {
                if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Pocket Tanks', url: link })
                else await navigator.clipboard.writeText(link)
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              } catch {
                // cancelled
              }
            }}
          >
            {copied ? 'Copied!' : 'Share invite link'}
          </button>
          <p className="mt-2 text-xs break-all text-slate-400 select-all">{link}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-center text-sm font-bold">
          {[0, 1].map((i) => (
            <div key={i} className="rounded-xl bg-black/25 p-2" style={{ color: TEAM[i] }}>
              {room.seats[i] ? room.seats[i]!.name + (room.seats[i]!.connected ? '' : ' (away)') : <span className="text-slate-500">Waiting…</span>}
            </div>
          ))}
        </div>
        <OptionsPanel value={room.options} disabled={!host} onChange={(options) => session.send({ t: 'options', options })} />
        {host ? (
          <>
            <button className="btn btn-primary w-full py-3" disabled={!room.seats[1]} onClick={() => session.send({ t: 'start', quick: false })}>
              Start Weapon Shop
            </button>
            <button className="btn btn-ghost w-full" disabled={!room.seats[1]} onClick={() => session.send({ t: 'start', quick: true })}>
              Quick Start (random weapons)
            </button>
          </>
        ) : (
          <p className="text-center text-slate-300">Waiting for {names[0]} to start…</p>
        )}
        {session.error && <p className="text-center text-sm text-rose-400">{session.error}</p>}
        <button className="w-full cursor-pointer text-sm text-slate-400" onClick={onExit}>
          Leave room
        </button>
      </div>
    </Shell>
  )
}
