import { useState, type ReactNode } from 'react'
import type { MatchOptions } from '../shared/game'
import { arsenalSize, packsLabel } from './armory'
import { Icon, type IconName } from './icons'
import { FieldPicker, OptionsPanel, PackPicker, RandomPick, windName } from './Options'

/** Battlefield choices, with collapsible weather and arsenal settings. */
export function MatchSettings({ options, setOptions }: { options: MatchOptions; setOptions: (o: MatchOptions) => void }) {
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
