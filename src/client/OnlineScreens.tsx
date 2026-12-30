import { useState, useSyncExternalStore, type ReactNode } from 'react'
import type { MatchOptions } from '../shared/game'
import { cleanCode } from '../shared/protocol'
import type { OnlineMode } from './App'
import { Backdrop } from './Backdrop'
import { Battle } from './Battle'
import { DraftScreen } from './DraftScreen'
import { setTeamPair } from './gfx/biome'
import { Icon } from './icons'
import { MatchSettings } from './MatchSettings'
import { OnlineSession } from './online'
import { OptionsSummary } from './Options'
import { platform } from './platform'
import { TEAM } from './renderer'
import { MuteButton, TankPortrait } from './ui'

function Shell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="relative h-full overflow-hidden">
      <Backdrop biome="twilight" />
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
                <button className="btn btn-ghost px-3!" aria-label="Share invite link" onClick={() => navigator.share({ title: 'Craterfall', url: link }).catch(() => {})}>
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

export const onlineMode: OnlineMode = {
  entry: { title: 'Online Match', desc: 'Invite a friend with a code', icon: 'globe', color: '#3fb8ff' },
  Setup: OnlineSetup,
  Screen: Online,
  open: (name, target) => new OnlineSession(name, target),
  resume: () => {
    const code = cleanCode(new URLSearchParams(location.search).get('room') ?? '')
    return code.length === 4 ? new OnlineSession(platform.store.get('craterfall-name') ?? '', { code }) : null
  },
}
