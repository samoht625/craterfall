import { useEffect, useMemo, useRef, useState } from 'react'
import { VOLLEYS, teamPairFor, type Draft, type MatchOptions } from '../shared/game'
import { arsenal, weapon } from '../shared/weapons'
import { ArsenalBrowser, WeaponRow } from './Arsenal'
import { CATEGORIES, category, iconColor } from './armory'
import { audio } from './audio'
import { setTeamPair } from './gfx/biome'
import { Icon } from './icons'
import { TEAM } from './renderer'
import { MuteButton, TankPortrait, WeaponDetail } from './ui'
import { useDocked } from './viewport'
import { useTouch, WeaponCard, weaponCard } from './WeaponCard'
import { WeaponIcon } from './WeaponIcon'

const ORDER = Object.keys(CATEGORIES)

function Loadout({ draft, i, name, onFocus }: { draft: Draft; i: number; name: string; onFocus: (id: string, el: Element) => void }) {
  const picks = draft.picks[i]
  const on = draft.turn === i
  return (
    <aside className={`loadout ${i === 1 ? 'right' : ''} ${on ? 'on' : ''}`} style={{ ['--c' as string]: TEAM[i] }}>
      <div className="loadout-head">
        <TankPortrait i={i} width={54} className="loadout-tank" />
        <div className="min-w-0 flex-1">
          <div className="head truncate text-[13px] sm:text-[15px]" style={{ color: TEAM[i] }}>
            {name}
          </div>
          <div className="num text-[11px] text-slate-400">
            {picks.length}/{VOLLEYS}<span className="hidden md:inline"> loaded</span>
          </div>
        </div>
      </div>
      <ol className="loadout-list">
        {Array.from({ length: VOLLEYS }, (_, k) => {
          const id = picks[k]
          const next = on && k === picks.length
          return (
            <li key={k} className={`lslot ${id ? 'filled' : ''} ${next ? 'next' : ''} ${id && k === picks.length - 1 ? 'latest' : ''}`} style={id ? { ['--w' as string]: iconColor(id) } : undefined} onPointerEnter={id ? (e) => e.pointerType === 'mouse' && onFocus(id, e.currentTarget) : undefined} onClick={id ? (e) => onFocus(id, e.currentTarget) : undefined} {...weaponCard(id)}>
              <span className="lslot-n num">{k + 1}</span>
              {id ? (
                <span key={id} className="lslot-in">
                  <WeaponIcon id={id} size={24} />
                  <span className="truncate">{weapon(id).name}</span>
                </span>
              ) : (
                next && <span className="lslot-hint">Next pick</span>
              )}
            </li>
          )
        })}
      </ol>
    </aside>
  )
}

interface Props {
  draft: Draft
  names: [string, string]
  canPick: boolean
  onPick: (id: string) => void
  onRandom: () => void
  onExit: () => void
  status?: string
  options: MatchOptions
  onRestock?: () => void
}

export function DraftScreen({ draft, names, canPick, onPick, onRandom, onExit, status, options, onRestock }: Props) {
  const packs = options.packs
  setTeamPair(teamPairFor(draft.seed, options))

  const [focus, setFocus] = useState('')
  useEffect(() => {
    audio.scene('menu')
    audio.setEnergy(0.55)
  }, [])
  const [catalog, setCatalog] = useState(false)
  const color = TEAM[draft.turn]
  const taken = draft.picks[0].length + draft.picks[1].length
  const round = Math.min(VOLLEYS, Math.floor(taken / 2) + 1)
  const owner = new Map<string, number>()
  draft.picks[0].forEach((id) => owner.set(id, 0))
  draft.picks[1].forEach((id) => owner.set(id, 1))
  // Group by type and keep every slot in place for the whole draft.
  const stock = [...draft.pool, ...draft.picks[0], ...draft.picks[1]].sort((a, b) => ORDER.indexOf(category(a)) - ORDER.indexOf(category(b)) || weapon(a).name.localeCompare(weapon(b).name))
  const detail = focus && stock.includes(focus) ? focus : (stock.find((id) => !owner.has(id)) ?? stock[0])
  const all = useMemo(() => arsenal(packs).map((w) => w.id), [packs])

  const touch = useTouch()
  const [preview, setPreview] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const shown = touch && stock.includes(preview) ? preview : ''
  // iPad layouts keep the card docked, so it rests on the next weapon on offer.
  const docked = useDocked()
  const card = shown || (touch && docked ? (stock.find((id) => !owner.has(id)) ?? '') : '')

  const pick = (id: string) => {
    audio.play('pick', { pan: draft.turn ? 0.4 : -0.4, rate: 1 + taken * 0.01 })
    setFocus(id)
    setPreview('')
    onPick(id)
  }
  const inspect = (id: string, el: Element) => {
    setPreview(id)
    requestAnimationFrame(() => {
      const box = list.current
      if (box && box.contains(el)) el.scrollIntoView({ block: 'nearest' })
    })
  }
  const focusLoadout = (id: string, el: Element) => (touch ? inspect(id, el) : setFocus(id))

  useEffect(() => {
    if (!card || catalog) return
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.modal-shade')) return
      if (e.key === 'Escape') setPreview('')
      else if (e.key === 'Enter' && !e.repeat && canPick && draft.pool.includes(card) && !(e.target instanceof HTMLButtonElement && !e.target.classList.contains('on'))) {
        e.preventDefault()
        pick(card)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className={`shop ${touch ? 'touchy' : ''}`} data-testid="draft" style={{ ['--turn' as string]: color }}>
      <header className="shop-head">
        <button className="icon-btn" aria-label="Menu" onClick={onExit}>
          <Icon name="back" />
        </button>
        <div className="shop-heading min-w-0 flex-1">
          <h1 className="head shop-title">Weapon Shop</h1>
          <div className="shop-meta">
            <span className="num shrink-0 whitespace-nowrap">
              Round {round}/{VOLLEYS}
            </span>
            <span className="pick-track" aria-hidden>
              {Array.from({ length: VOLLEYS * 2 }, (_, k) => (
                <i key={k} className={k < taken ? 'done' : k === taken ? 'now' : ''} style={{ ['--c' as string]: TEAM[k % 2] }} />
              ))}
            </span>
            <span className="hidden truncate sm:inline">{status ?? `Dealt from ${all.length} weapons`}</span>
          </div>
        </div>
        {onRestock && (
          <button className="icon-btn" aria-label="Restock shop" title="Deal a new set of weapons" data-quiet onClick={() => (audio.play('whoosh'), setFocus(''), onRestock())}>
            <Icon name="refresh" />
          </button>
        )}
        <button className="icon-btn" aria-label="Browse arsenal" title="Browse arsenal" onClick={() => setCatalog(true)}>
          <Icon name="book" />
        </button>
        <span className="hidden sm:block">
          <MuteButton />
        </span>
      </header>

      <div className="shop-body">
        <Loadout draft={draft} i={0} name={names[0]} onFocus={focusLoadout} />
        <main className="stock">
          <div key={`${draft.turn}-${taken}`} className={`cue fade ${draft.turn === 1 ? 'flip' : ''} ${canPick ? '' : 'wait'}`}>
            <span className="cue-arrow" aria-hidden />
            <span className="head truncate">{canPick ? `${names[draft.turn]}'s pick` : `${names[draft.turn]} is picking…`}</span>
            <span className="num ml-auto shrink-0 text-[11px] opacity-80">{status ? <span className="sm:hidden">{status}</span> : touch && canPick ? <span className="cue-hint">Tap to view · PICK to draft</span> : `${draft.pool.length} left`}</span>
          </div>
          <div ref={list} className="stock-list scroll-thin" data-quiet>
            {stock.map((id) => {
              const o = owner.get(id)
              if (o !== undefined)
                return (
                  <div key={id} className={`wrow taken ${card === id ? 'peek' : ''}`} style={{ ['--c' as string]: TEAM[o] }} onMouseEnter={() => touch || setFocus(id)} onClick={(e) => (touch ? inspect(id, e.currentTarget) : setFocus(id))} aria-hidden {...weaponCard(id)}>
                    <span className="taken-mark">
                      <Icon name={o === 0 ? 'left' : 'right'} size={10} />
                    </span>
                    <span className="wrow-name truncate">{weapon(id).name}</span>
                  </div>
                )
              if (touch)
                return (
                  <WeaponRow
                    key={id}
                    id={id}
                    testId="draft-weapon"
                    selected={card === id}
                    onClick={(e) => {
                      if (card === id) {
                        if (canPick) pick(id)
                      } else {
                        audio.play('select')
                        inspect(id, e.currentTarget)
                      }
                    }}
                  />
                )
              return <WeaponRow key={id} id={id} testId="draft-weapon" hint disabled={!canPick} selected={detail === id} onClick={() => pick(id)} onFocus={() => setFocus(id)} />
            })}
          </div>
        </main>
        <Loadout draft={draft} i={1} name={names[1]} onFocus={focusLoadout} />
        {touch && (
          <section className={`shop-card ${card ? 'open' : ''}`} data-testid="shop-card">
            {card ? (
              <WeaponCard
                id={card}
                onClose={docked ? undefined : () => setPreview('')}
                action={
                  owner.has(card) ? (
                    <span className="wcard-note">Already drafted by {names[owner.get(card)!]}</span>
                  ) : (
                    <>
                      <button type="button" className="btn btn-primary wcard-go" data-quiet data-testid="pick-weapon" disabled={!canPick} onClick={() => pick(card)}>
                        <Icon name="check" size={15} /> {canPick ? 'Pick' : 'Waiting…'}
                      </button>
                      {canPick && <span className="wcard-tip">or tap it again</span>}
                    </>
                  )
                }
              />
            ) : (
              <div className="shop-card-empty">
                <Icon name="book" size={26} />
                <b className="head">Tap a weapon</b>
                <span>Its full details show up here. Press PICK, or tap the weapon again, to draft it.</span>
              </div>
            )}
          </section>
        )}
      </div>

      <footer className="shop-foot">
        <div className="shop-detail min-w-0 flex-1">{!touch && detail && <WeaponDetail id={detail} />}</div>
        <div className="shop-actions" data-quiet>
          <button className="btn btn-ghost" disabled={!canPick} onClick={() => pick(draft.pool[Math.floor(Math.random() * draft.pool.length)])}>
            <Icon name="dice" size={15} /> Random
          </button>
          <button
            className="btn btn-primary"
            disabled={!canPick}
            title="Fill the remaining slots at random and start"
            onClick={() => {
              audio.play('deploy')
              onRandom()
            }}
          >
            <Icon name="bolt" size={14} /> Quick Start
          </button>
        </div>
      </footer>
      {catalog && <ArsenalBrowser ids={all} onClose={() => setCatalog(false)} />}
    </div>
  )
}
