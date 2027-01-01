import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKey, type MouseEvent } from 'react'
import { weaponInfo } from '../shared/weaponinfo'
import { PACKS, weapon } from '../shared/weapons'
import { CATEGORIES, categoryColor, categoryOf, iconColor, matches, packOf, type Category } from './armory'
import { Icon } from './icons'
import { platform } from './platform'
import { WeaponDetail } from './ui'
import { useDocked } from './viewport'
import { useTouch, WeaponCard, weaponCard } from './WeaponCard'
import { WeaponIcon } from './WeaponIcon'

/** One compact, scannable line for a weapon, with its category and pack beneath the name. */
export function WeaponRow({ id, selected, disabled, onClick, onFocus, testId, showPack = true, showDesc = false, hint = false, equipped = false }: { id: string; equipped?: boolean; selected?: boolean; disabled?: boolean; onClick?: (e: MouseEvent<HTMLButtonElement>) => void; onFocus?: () => void; testId?: string; showPack?: boolean; showDesc?: boolean; hint?: boolean }) {
  const w = weapon(id)
  const cat = categoryOf(w)
  const pack = packOf(id)
  return (
    <button
      type="button"
      className={`wrow ${selected ? 'on' : ''} ${showDesc ? 'tall' : ''}`}
      data-testid={testId}
      {...weaponCard(id)}
      aria-disabled={disabled || undefined}
      aria-pressed={selected || undefined}
      style={{ ['--c' as string]: iconColor(id) }}
      onClick={(e) => !disabled && onClick?.(e)}
      onMouseEnter={onFocus}
      onFocus={onFocus}
    >
      <WeaponIcon id={id} size={showDesc ? 38 : 28} />
      <span className="min-w-0 flex-1">
        <span className="wrow-name">{w.name}</span>
        <span className="wrow-meta">
          <span className="wrow-cat" style={{ ['--cat' as string]: categoryColor(id) }} aria-hidden />
          <span className="wrow-pack" style={{ ['--pack' as string]: showPack ? pack.color : categoryColor(id) }}>
            {!showPack ? cat : pack.name}
          </span>
          {(showDesc || hint) && <span className={`wrow-desc ${hint ? 'hint' : ''}`}>{weaponInfo(w).about}</span>}
        </span>
      </span>
      {equipped && <span className="wrow-eq">Loaded</span>}
    </button>
  )
}

/**
 * Browser for large weapon sets: a pack rail, search, and a single list.
 * Without `onSelect` it is a read-only catalog.
 */
export function ArsenalBrowser({ ids, current, onSelect, onClose, title = 'Arsenal' }: { ids: readonly string[]; current?: string; onSelect?: (id: string) => void; onClose: () => void; title?: string }) {
  const defs = useMemo(() => ids.map(weapon), [ids])
  const packs = useMemo(() => {
    const n = new Map<string, number>()
    for (const d of defs) n.set(d.pack, (n.get(d.pack) ?? 0) + 1)
    return PACKS.filter((p) => n.has(p.id)).map((p) => ({ ...p, n: n.get(p.id)! }))
  }, [defs])
  const [pack, setPack] = useState(() => (current && ids.includes(current) ? weapon(current).pack : (packs[0]?.id ?? '')))
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<Category | null>(null)
  const [focus, setFocus] = useState(current && ids.includes(current) ? current : '')
  const listRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)

  const searching = q.trim().length > 0 || cat !== null
  const list = useMemo(() => {
    if (!searching) return defs.filter((d) => d.pack === pack)
    return defs.filter((d) => (!cat || categoryOf(d) === cat) && matches(d, q.trim()))
  }, [defs, pack, q, cat, searching])
  const shown = list.slice(0, 120)
  const detail = focus || shown[0]?.id
  const packIdx = packs.findIndex((p) => p.id === pack)

  useEffect(() => {
    listRef.current?.scrollTo(0, 0)
  }, [pack, q, cat])
  useEffect(() => {
    railRef.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [pack])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === '/' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault()
        search.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const touch = useTouch()
  const [peeking, setPeek] = useState(!!onSelect)
  // iPad layouts keep the card docked beside the list.
  const docked = useDocked()
  const peek = peeking || docked
  const choose = (id: string) => {
    if (touch) {
      if (onSelect && peek && (focus === id || (docked && detail === id))) return onSelect(id)
      setFocus(id)
      setPeek(true)
    } else if (onSelect) onSelect(id)
    else setFocus(id)
  }

  return (
    <div className={`modal-shade fade ${touch && peek && detail ? 'with-card' : ''}`} onClick={onClose}>
      <div className="panel arsenal pop" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()} data-testid="arsenal">
        <div className="arsenal-head">
          <div className="min-w-0">
            <h2 className="head text-lg">{title}</h2>
            <div className="text-[11px] text-slate-400">
              {ids.length} weapons · {packs.length} packs
            </div>
          </div>
          <label className="search">
            <Icon name="search" size={15} />
            <input
              ref={search}
              type="text"
              placeholder="Search weapons"
              aria-label="Search weapons"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              {...(platform.native ? { autoComplete: 'off', autoCorrect: 'off', enterKeyHint: 'search' as const, onKeyDown: (e: ReactKey<HTMLInputElement>) => e.key === 'Enter' && e.currentTarget.blur() } : {})}
            />
            {q && (
              <button type="button" aria-label="Clear search" onClick={() => setQ('')}>
                <Icon name="close" size={13} />
              </button>
            )}
          </label>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="cat-strip scroll-none">
          <button type="button" className="chip" aria-pressed={cat === null} onClick={() => setCat(null)}>
            All types
          </button>
          {(Object.keys(CATEGORIES) as Category[]).map((c) => (
            <button key={c} type="button" className="chip" aria-pressed={cat === c} style={{ ['--c' as string]: CATEGORIES[c] }} onClick={() => setCat(cat === c ? null : c)}>
              <span className="dot" />
              {c}
            </button>
          ))}
        </div>
        <div className="arsenal-body">
          <nav ref={railRef} className={`pack-rail scroll-thin ${searching ? 'dim' : ''}`} aria-label="Weapon packs">
            {packs.map((p, k) => (
              <div key={p.id} className="contents">
                {(k === 0 || packs[k - 1].era !== p.era) && <div className="rail-label">{p.era === 'classic' ? 'Main' : 'Bonus'}</div>}
                <button
                  type="button"
                  className="rail-item"
                  aria-pressed={!searching && pack === p.id}
                  style={{ ['--c' as string]: p.color }}
                  onClick={() => {
                    setPack(p.id)
                    setQ('')
                    setCat(null)
                    setFocus('')
                  }}
                >
                  <span className="dot" />
                  <span className="truncate">{p.name}</span>
                  <span className="num ml-auto text-[10px] opacity-60">{p.n}</span>
                </button>
              </div>
            ))}
          </nav>
          <div className="arsenal-main">
            <div className="arsenal-sub">
              {searching ? (
                <span>
                  {list.length} match{list.length === 1 ? '' : 'es'}
                  {list.length > shown.length ? ` · showing ${shown.length}` : ''}
                </span>
              ) : (
                <>
                  <button type="button" className="mini" aria-label="Previous pack" onClick={() => (setPack(packs[(packIdx - 1 + packs.length) % packs.length].id), setFocus(''))}>
                    <Icon name="back" size={13} />
                  </button>
                  <span className="head text-slate-100" style={{ color: packs[packIdx]?.color }}>
                    {`${packs[packIdx]?.name} Pack`}
                  </span>
                  <button type="button" className="mini" aria-label="Next pack" onClick={() => (setPack(packs[(packIdx + 1) % packs.length].id), setFocus(''))}>
                    <Icon name="next" size={13} />
                  </button>
                </>
              )}
            </div>
            <div ref={listRef} className="arsenal-list scroll-thin">
              {shown.map((d) => (
                <WeaponRow key={d.id} id={d.id} showDesc showPack={searching} equipped={touch && !!onSelect && d.id === current} selected={touch ? peek && d.id === detail : onSelect ? d.id === current : d.id === detail} onClick={() => choose(d.id)} onFocus={touch ? undefined : () => setFocus(d.id)} />
              ))}
              {!shown.length && <p className="p-6 text-center text-sm text-slate-400">No weapons match that search.</p>}
            </div>
          </div>
        </div>
        {detail && !touch && (
          <div className="arsenal-foot">
            <WeaponDetail id={detail} />
          </div>
        )}
      </div>
      {touch && peek && detail && (
        <div className="card-side" onClick={(e) => e.stopPropagation()}>
          {onSelect ? (
            <EquipCard id={detail} equipped={detail === current} onEquip={() => onSelect(detail)} />
          ) : (
            <WeaponCard id={detail} docked onClose={docked ? undefined : () => setPeek(false)} />
          )}
        </div>
      )}
    </div>
  )
}

/** Weapon card with an Equip action for battle pickers. */
export function EquipCard({ id, equipped, onEquip }: { id: string; equipped: boolean; onEquip: () => void }) {
  return (
    <WeaponCard
      id={id}
      action={
        <>
          <button type="button" className="btn btn-primary wcard-go" data-testid="equip-weapon" onClick={onEquip}>
            <Icon name="check" size={15} /> {equipped ? 'Keep' : 'Equip'}
          </button>
          <span className="wcard-tip">{equipped ? 'Currently equipped' : 'or tap it again'}</span>
        </>
      }
    />
  )
}
