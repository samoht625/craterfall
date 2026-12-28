import type { MatchOptions } from '../shared/game'
import { TERRAIN_PRESETS } from '../shared/terrain'

export function Slider({ label, value, min, max, onChange, disabled, suffix = '' }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; disabled?: boolean; suffix?: string }) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between text-slate-300">
        <span>{label}</span>
        <span className="font-bold text-white">
          {value}
          {suffix}
        </span>
      </span>
      <input className="w-full" type="range" min={min} max={max} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

export function OptionsPanel({ value, onChange, disabled }: { value: MatchOptions; onChange: (o: MatchOptions) => void; disabled?: boolean }) {
  const set = (p: Partial<MatchOptions>) => onChange({ ...value, ...p })
  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1.5 text-sm text-slate-300">Terrain</div>
        <div className="flex flex-wrap gap-1.5">
          {TERRAIN_PRESETS.map((t) => (
            <button
              key={t}
              disabled={disabled}
              onClick={() => set({ terrain: t })}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-semibold capitalize ${value.terrain === t ? 'bg-orange-500 text-white' : 'bg-white/10 text-slate-200'}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <label className="flex cursor-pointer items-center justify-between text-sm text-slate-300">
        <span>Wind</span>
        <input type="checkbox" className="h-5 w-5 accent-orange-500" checked={value.wind} disabled={disabled} onChange={(e) => set({ wind: e.target.checked })} />
      </label>
      {value.wind && (
        <div className="space-y-1 rounded-xl bg-black/20 p-3">
          <Slider label="Wind speed" value={value.windSpeed} min={1} max={10} disabled={disabled} onChange={(windSpeed) => set({ windSpeed })} />
          <Slider label="Variability" value={value.windVariability} min={0} max={10} disabled={disabled} onChange={(windVariability) => set({ windVariability })} />
          <Slider label="Changes every (turns)" value={value.windEvery} min={1} max={10} disabled={disabled} onChange={(windEvery) => set({ windEvery })} />
        </div>
      )}
      <Slider label="Explosion kick" value={value.kick} min={0} max={200} suffix="%" disabled={disabled} onChange={(kick) => set({ kick })} />
    </div>
  )
}
