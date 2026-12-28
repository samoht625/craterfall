import { useState } from 'react'
import { VOLLEYS, type Draft } from '../shared/game'
import { weapon } from '../shared/weapons'
import { CATEGORIES, category, categoryColor, type Category } from './armory'
import { audio } from './audio'
import { Icon } from './icons'
import { TEAM } from './renderer'
import { CategoryPill } from './ui'
import { WeaponIcon } from './WeaponIcon'

function Loadout({ draft, i, name }: { draft: Draft; i: number; name: string }) {
  const picks = draft.picks[i]
  const on = draft.turn === i
  return (
    <div className="glass min-w-0 p-3 transition" style={on ? { borderColor: TEAM[i] + 'aa', boxShadow: `inset 0 1px 0 rgba(255,255,255,.14), 0 0 0 3px ${TEAM[i]}22` } : undefined}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="display flex min-w-0 items-center gap-2 text-sm font-semibold">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: TEAM[i], boxShadow: `0 0 8px ${TEAM[i]}` }} />
          <span className="truncate">{name}</span>
        </span>
        <span className="num text-xs font-bold" style={{ color: TEAM[i] }}>
          {picks.length}/{VOLLEYS}
        </span>
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {Array.from({ length: VOLLEYS }, (_, k) => {
          const id = picks[k]
          return id ? (
            <span key={id} className="slot filled" title={weapon(id).name}>
              <WeaponIcon id={id} size={32} />
            </span>
          ) : (
            <span key={k} className="slot" style={on && k === picks.length ? { borderColor: TEAM[i] + '99' } : undefined} />
          )
        })}
      </div>
      {picks.length > 0 && <div className="mt-2 hidden truncate text-xs text-slate-400 lg:block">Last pick: {weapon(picks[picks.length - 1]).name}</div>}
    </div>
  )
}

export function DraftScreen({ draft, names, canPick, onPick, onRandom, onExit, status }: { draft: Draft; names: [string, string]; canPick: boolean; onPick: (id: string) => void; onRandom: () => void; onExit: () => void; status?: string }) {
  const [filter, setFilter] = useState<Category | null>(null)
  const color = TEAM[draft.turn]
  const round = Math.min(VOLLEYS, Math.floor((draft.picks[0].length + draft.picks[1].length) / 2) + 1)
  const list = filter ? draft.pool.filter((id) => category(id) === filter) : draft.pool
  const shown = list.length ? list : draft.pool
  const pick = (id: string) => {
    audio.play('click')
    onPick(id)
  }
  return (
    <div className="armory-bg safe flex h-full flex-col" data-testid="draft">
      <header className="mx-auto flex w-full max-w-[1400px] items-center gap-2 px-3 pt-3 sm:px-6 sm:pt-5">
        <button className="icon-btn" aria-label="Menu" onClick={onExit}>
          <Icon name="back" />
        </button>
        <div className="min-w-0 flex-1 pl-1">
          <div className="eyebrow truncate">
            <span className="hidden sm:inline">Armory · </span>Round {round}/{VOLLEYS}
          </div>
          <h1 className="display truncate text-lg font-bold sm:text-2xl">Weapon Shop</h1>
        </div>
        <button className="btn btn-ghost btn-sm" disabled={!canPick} onClick={() => pick(draft.pool[Math.floor(Math.random() * draft.pool.length)])}>
          <Icon name="dice" size={15} /> <span className="hidden min-[420px]:inline">Random</span>
          <span className="sr-only min-[420px]:hidden">Random</span>
        </button>
        <button
          className="btn btn-primary btn-sm"
          disabled={!canPick}
          title="Fill the remaining slots at random and start"
          onClick={() => {
            audio.play('click')
            onRandom()
          }}
        >
          <Icon name="bolt" size={14} /> Quick Start
        </button>
      </header>

      <div className="mx-auto w-full max-w-[1400px] px-3 pt-3 sm:px-6">
        <div key={`${draft.turn}-${draft.pool.length}`} className="slide-in flex items-center gap-3 rounded-2xl px-4 py-2.5" style={{ background: `linear-gradient(90deg, ${color}38, ${color}0a 70%)`, border: `1px solid ${color}55` }}>
          <span className={`h-2.5 w-2.5 rounded-full ${canPick ? '' : 'pulse-dot'}`} style={{ background: color, boxShadow: `0 0 10px ${color}` }} />
          <span className="display text-[15px] font-semibold" style={{ color }}>
            {canPick ? `${names[draft.turn]}, pick a weapon` : `Waiting for ${names[draft.turn]}…`}
          </span>
          <span className="ml-auto text-xs text-slate-400">{status ?? `${draft.pool.length} available`}</span>
        </div>
      </div>

      <div className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-3 px-3 pt-3 sm:px-6 lg:grid lg:grid-cols-[220px_1fr_220px] lg:gap-5 lg:pb-5">
        <div className="grid grid-cols-2 gap-2 lg:contents">
          <div className="lg:order-1">
            <Loadout draft={draft} i={0} name={names[0]} />
          </div>
          <div className="lg:order-3">
            <Loadout draft={draft} i={1} name={names[1]} />
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col lg:order-2">
          <div className="scroll-thin mb-2 flex gap-1.5 overflow-x-auto pb-1">
            <button className={`chip shrink-0 ${filter === null ? 'bg-white/15! text-white!' : ''}`} onClick={() => setFilter(null)}>
              All
            </button>
            {(Object.keys(CATEGORIES) as Category[]).map((c) => (
              <button key={c} className="chip shrink-0" style={filter === c ? { borderColor: CATEGORIES[c], color: CATEGORIES[c], background: CATEGORIES[c] + '22' } : undefined} onClick={() => setFilter(filter === c ? null : c)}>
                <span className="h-2 w-2 rounded-full" style={{ background: CATEGORIES[c] }} />
                {c}
              </button>
            ))}
          </div>
          <div className="scroll-thin -mx-1 min-h-0 flex-1 overflow-y-auto px-1 pt-1 pb-4">
            <div className="grid grid-cols-1 gap-2 min-[560px]:grid-cols-2">
              {shown.map((id) => {
                const w = weapon(id)
                return (
                  <button key={id} data-testid="draft-weapon" title={w.desc} disabled={!canPick} onClick={() => pick(id)} className="wcard" style={{ ['--c' as string]: categoryColor(id) }}>
                    <WeaponIcon id={id} size={44} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="display truncate text-[15px] font-semibold text-white">{w.name}</span>
                        <CategoryPill id={id} />
                      </span>
                      <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-400">{w.desc}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
