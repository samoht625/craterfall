import { useState, type CSSProperties } from 'react'
import { THEMES, type MatchOptions, type ThemeId } from '../shared/game'
import { TERRAIN_PRESETS } from '../shared/terrain'
import { PACKS } from '../shared/weapons'
import { PRESETS, arsenalSize, packsLabel } from './armory'
import { BIOMES } from './gfx/biome'
import { Icon, type IconName } from './icons'

export const rangeStyle = (v: number, min: number, max: number, from?: string, to?: string) =>
  ({ '--fill': `${((v - min) / (max - min)) * 100}%`, ...(from ? { '--from': from, '--to': to } : {}) }) as CSSProperties

export const themeName = (t: ThemeId | undefined) => (!t || t === 'auto' ? 'Random' : BIOMES[t].name)

export function Slider({ label, value, min, max, onChange, disabled, suffix = '', icon }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; disabled?: boolean; suffix?: string; icon?: IconName }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center justify-between text-[13px] text-slate-300">
        <span className="flex items-center gap-2">
          {icon && <Icon name={icon} size={15} className="text-slate-400" />}
          {label}
        </span>
        <span className="num text-[13px] font-bold text-white">
          {value}
          {suffix}
        </span>
      </span>
      <input type="range" min={min} max={max} value={value} disabled={disabled} style={rangeStyle(value, min, max)} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

export function Toggle({ label, checked, onChange, disabled, icon }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; icon?: IconName }) {
  return (
    <div className="flex items-center justify-between text-[13px] text-slate-300">
      <span className="flex items-center gap-2">
        {icon && <Icon name={icon} size={15} className="text-slate-400" />}
        {label}
      </span>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} className="toggle" disabled={disabled} onClick={() => onChange(!checked)} />
    </div>
  )
}

export const windName = (o: MatchOptions) => (o.randomWind ? 'Random' : o.wind ? `Wind ${o.windSpeed}` : 'Off')

export function RandomPick() {
  return (
    <span className="random-pick">
      <Icon name="dice" size={13} /> Random
    </span>
  )
}

/** Terrain and background choices, always on the setup screen. */
export function FieldPicker({ value, onChange }: { value: MatchOptions; onChange: (o: MatchOptions) => void }) {
  const set = (p: Partial<MatchOptions>) => onChange({ ...value, ...p })
  const theme = value.theme ?? 'auto'
  return (
    <div className="field-picker">
      <div>
        <div className="eyebrow field-label">
          <Icon name="mountain" size={13} /> Terrain
        </div>
        <div className="seg terrain-seg" role="group" aria-label="Terrain">
          {TERRAIN_PRESETS.map((t) => (
            <button key={t} type="button" className={t === 'random' ? 'seg-random' : undefined} aria-pressed={value.terrain === t} onClick={() => set({ terrain: t })}>
              {t === 'random' ? <RandomPick /> : t}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="eyebrow field-label">
          <Icon name="sun" size={13} /> Background
          {theme !== 'auto' && <span className="field-value">{themeName(theme)}</span>}
        </div>
        <div className="backdrop-seg" role="group" aria-label="Background">
          {THEMES.map((t) =>
            t === 'auto' ? (
              <button key={t} type="button" className="backdrop-random" aria-pressed={theme === t} onClick={() => set({ theme: t })}>
                <RandomPick />
              </button>
            ) : (
              <button key={t} type="button" className="swatch" title={themeName(t)} aria-label={themeName(t)} aria-pressed={theme === t} style={{ background: BIOMES[t].swatch }} onClick={() => set({ theme: t })} />
            ),
          )}
        </div>
      </div>
    </div>
  )
}

export function OptionsPanel({ value, onChange, disabled, compact }: { value: MatchOptions; onChange: (o: MatchOptions) => void; disabled?: boolean; compact?: boolean }) {
  const set = (p: Partial<MatchOptions>) => onChange({ ...value, ...p })
  const [more, setMore] = useState(false)
  const advanced = !compact || more
  const windMode = value.randomWind ? 'random' : value.wind ? 'on' : 'off'
  return (
    <div className="space-y-3.5">
      <div>
        <div className="eyebrow mb-2 flex items-center gap-1.5">
          <Icon name="wind" size={13} /> Wind
        </div>
        <div className="seg" role="group" aria-label="Wind">
          {(['random', 'off', 'on'] as const).map((m) => (
            <button key={m} type="button" disabled={disabled} className={m === 'random' ? 'seg-random' : undefined} aria-pressed={windMode === m} onClick={() => set({ randomWind: m === 'random', wind: m === 'on' })}>
              {m === 'random' ? <RandomPick /> : m}
            </button>
          ))}
        </div>
      </div>
      {windMode === 'on' && (
        <div className="well rise space-y-2 p-3">
          <Slider label="Wind speed" value={value.windSpeed} min={1} max={10} disabled={disabled} onChange={(windSpeed) => set({ windSpeed })} />
          {advanced && (
            <>
              <Slider label="Variability" value={value.windVariability} min={0} max={10} disabled={disabled} onChange={(windVariability) => set({ windVariability })} />
              <Slider label="Changes every (turns)" value={value.windEvery} min={1} max={10} disabled={disabled} onChange={(windEvery) => set({ windEvery })} />
            </>
          )}
        </div>
      )}
      <Toggle label="Random sides, spacing & colors" icon="dice" checked={value.variety === true} disabled={disabled} onChange={(variety) => set({ variety })} />
      {advanced && <Slider label="Explosion kick" icon="kick" value={value.kick} min={0} max={200} suffix="%" disabled={disabled} onChange={(kick) => set({ kick })} />}
      {compact && (
        <button type="button" className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-200" onClick={() => setMore(!more)}>
          <Icon name="sliders" size={13} /> {more ? 'Fewer options' : 'More options'}
        </button>
      )}
    </div>
  )
}

export function OptionsSummary({ value }: { value: MatchOptions }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <span className="chip capitalize">
        <Icon name="mountain" size={13} /> {value.terrain === 'random' ? 'Random terrain' : value.terrain}
      </span>
      <span className="chip">
        <Icon name="sun" size={13} /> {!value.theme || value.theme === 'auto' ? 'Random background' : themeName(value.theme)}
      </span>
      <span className="chip">
        <Icon name="wind" size={13} /> {value.randomWind ? 'Random wind' : value.wind ? `Wind ${value.windSpeed}` : 'No wind'}
      </span>
      {value.variety && (
        <span className="chip">
          <Icon name="dice" size={13} /> Random sides &amp; colors
        </span>
      )}
      <span className="chip">
        <Icon name="kick" size={13} /> Kick {value.kick}%
      </span>
      <span className="chip">
        <Icon name="crate" size={13} /> {packsLabel(value.packs) === 'Random' ? 'Random weapons' : packsLabel(value.packs)} · {arsenalSize(value.packs)}
      </span>
    </div>
  )
}

/** Choose which weapon packs feed the draft. */
export function PackPicker({ value, onChange }: { value: MatchOptions; onChange: (o: MatchOptions) => void }) {
  const on = new Set(value.packs?.length ? value.packs : PACKS.map((p) => p.id))
  const apply = (ids: string[]) => {
    const next = { ...value }
    if (ids.length === PACKS.length) delete next.packs
    else next.packs = ids
    onChange(next)
  }
  const toggle = (id: string) => {
    if (on.has(id)) {
      if (on.size === 1) return
      on.delete(id)
    } else on.add(id)
    apply(PACKS.map((p) => p.id).filter((i) => on.has(i)))
  }
  const label = packsLabel(value.packs)
  return (
    <div className="space-y-3" data-testid="pack-picker">
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" className="chip" aria-pressed={label === p.name} onClick={() => apply(p.packs)}>
            {p.id === 'all' ? <RandomPick /> : p.name}
          </button>
        ))}
      </div>
      <div className="pack-scroll space-y-3">
        {(['classic', 'mobile'] as const).map((era) => (
          <div key={era}>
            <div className="eyebrow mb-1.5">{era === 'classic' ? 'Classic packs' : 'Mobile expansions'}</div>
            <div className="pack-grid">
              {PACKS.filter((p) => p.era === era).map((p) => (
                <button key={p.id} type="button" className="pack-toggle" aria-pressed={on.has(p.id)} style={{ ['--c' as string]: p.color }} onClick={() => toggle(p.id)}>
                  <span className="dot" />
                  <span className="truncate">{p.name}</span>
                  <span className="num ml-auto text-[10px] opacity-60">{p.size}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-slate-400">
        {arsenalSize(value.packs)} weapons across {on.size} {on.size === 1 ? 'pack' : 'packs'} in rotation. Each match deals a fresh 20 from across the chosen packs.
      </p>
    </div>
  )
}
