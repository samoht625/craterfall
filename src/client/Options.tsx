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

export function OptionsPanel({ value, onChange, disabled, compact }: { value: MatchOptions; onChange: (o: MatchOptions) => void; disabled?: boolean; compact?: boolean }) {
  const set = (p: Partial<MatchOptions>) => onChange({ ...value, ...p })
  const [more, setMore] = useState(false)
  const theme = value.theme ?? 'auto'
  const advanced = !compact || more
  return (
    <div className="space-y-3.5">
      <div>
        <div className="eyebrow mb-2 flex items-center gap-1.5">
          <Icon name="mountain" size={13} /> Terrain
        </div>
        <div className="seg">
          {TERRAIN_PRESETS.map((t) => (
            <button key={t} type="button" disabled={disabled} aria-pressed={value.terrain === t} onClick={() => set({ terrain: t })}>
              {t}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="eyebrow mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Icon name="sun" size={13} /> Theme
          </span>
          <span className="tracking-normal text-slate-200 normal-case">{themeName(theme)}</span>
        </div>
        <div className="grid grid-cols-5 gap-2">
          {THEMES.map((t) => (
            <button
              key={t}
              type="button"
              className="swatch"
              title={themeName(t)}
              aria-label={themeName(t)}
              aria-pressed={theme === t}
              disabled={disabled}
              style={{ background: t === 'auto' ? 'conic-gradient(from 45deg,#3f8ad8,#f08a5c,#6a4e98,#b8d6d6,#3f8ad8)' : BIOMES[t].swatch }}
              onClick={() => set({ theme: t })}
            >
              {t === 'auto' && (
                <span className="absolute inset-0 grid place-items-center text-white drop-shadow">
                  <Icon name="dice" size={16} />
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      <Toggle label="Wind" icon="wind" checked={value.wind} disabled={disabled} onChange={(wind) => set({ wind })} />
      {value.wind && (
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
        <Icon name="mountain" size={13} /> {value.terrain}
      </span>
      <span className="chip">
        <Icon name="sun" size={13} /> {themeName(value.theme)}
      </span>
      <span className="chip">
        <Icon name="wind" size={13} /> {value.wind ? `Wind ${value.windSpeed}` : 'No wind'}
      </span>
      <span className="chip">
        <Icon name="kick" size={13} /> Kick {value.kick}%
      </span>
      <span className="chip">
        <Icon name="crate" size={13} /> {packsLabel(value.packs)} · {arsenalSize(value.packs)}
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
            {p.name}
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
        {arsenalSize(value.packs)} weapons in rotation. Each draft deals 20 from across the chosen packs.
      </p>
    </div>
  )
}
