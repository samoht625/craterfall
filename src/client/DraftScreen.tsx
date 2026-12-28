import { VOLLEYS, type Draft } from '../shared/game'
import { weapon } from '../shared/weapons'
import { audio } from './audio'
import { TEAM } from './renderer'
import { WeaponIcon } from './WeaponIcon'

export function DraftScreen({ draft, names, canPick, onPick, onRandom, onExit }: { draft: Draft; names: [string, string]; canPick: boolean; onPick: (id: string) => void; onRandom: () => void; onExit: () => void }) {
  return (
    <div className="menu-bg safe flex h-full flex-col" data-testid="draft">
      <header className="flex items-center justify-between gap-2 px-4 py-3">
        <button className="btn btn-ghost px-3 py-2 text-sm" onClick={onExit}>
          Menu
        </button>
        <div className="text-center">
          <h1 className="text-lg font-black sm:text-2xl">Weapon Shop</h1>
          <p className="text-sm font-semibold" style={{ color: TEAM[draft.turn] }}>
            {canPick ? `${names[draft.turn]}, pick a weapon` : `Waiting for ${names[draft.turn]}…`}
          </p>
        </div>
        <button
          className="btn btn-primary px-3 py-2 text-sm"
          disabled={!canPick}
          onClick={() => {
            audio.play('click')
            onRandom()
          }}
        >
          Random
        </button>
      </header>
      <div className="grid grid-cols-2 gap-2 px-4 pb-2">
        {[0, 1].map((i) => (
          <div key={i} className="panel min-w-0 p-2" style={{ borderColor: draft.turn === i ? TEAM[i] : undefined }}>
            <div className="mb-1 flex justify-between text-xs font-bold" style={{ color: TEAM[i] }}>
              <span className="truncate">{names[i]}</span>
              <span>
                {draft.picks[i].length}/{VOLLEYS}
              </span>
            </div>
            <div className="flex min-h-7 flex-wrap gap-1">
              {draft.picks[i].map((id) => (
                <span key={id} title={weapon(id).name}>
                  <WeaponIcon id={id} size={16} />
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-2 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {draft.pool.map((id) => {
            const w = weapon(id)
            return (
              <button
                key={id}
                data-testid="draft-weapon"
                title={w.desc}
                disabled={!canPick}
                onClick={() => {
                  audio.play('click')
                  onPick(id)
                }}
                className="panel flex cursor-pointer items-center gap-3 p-2.5 text-left transition hover:border-orange-400 hover:bg-slate-800 active:scale-[0.98] disabled:cursor-default disabled:opacity-60"
              >
                <WeaponIcon id={id} />
                <span className="min-w-0">
                  <span className="block font-bold text-white">{w.name}</span>
                  <span className="block text-xs leading-snug text-slate-400">{w.desc}</span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
