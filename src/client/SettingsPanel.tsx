import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { audio } from './audio'
import { Icon } from './icons'
import { Slider, Toggle } from './Options'
import { platform, type SitePage } from './platform'
import { updateSettings, useSettings, type HapticLevel } from './settings'

const LEVELS: [HapticLevel, string][] = [
  ['off', 'Off'],
  ['light', 'Light'],
  ['full', 'Full'],
]

const PAGES: [SitePage, string][] = [
  ['privacy', 'Privacy Policy'],
  ['support', 'Support'],
]

/** Sound, touch and motion preferences. */
export function SettingsControls() {
  const s = useSettings()
  return (
    <div className="prefs space-y-3.5" data-quiet>
      <Toggle label="Sound" icon={s.muted ? 'mute' : 'sound'} checked={!s.muted} onChange={(on) => (audio.setMuted(!on), audio.play('toggle'))} />
      <div className={`space-y-3 transition-opacity ${s.muted ? 'opacity-40' : ''}`}>
        <Slider label="Effects" icon="fire" value={s.sfx} min={0} max={100} suffix="%" disabled={s.muted} onChange={(sfx) => (updateSettings({ sfx }), audio.play('click'))} />
        <Slider label="Music" icon="music" value={s.music} min={0} max={100} suffix="%" disabled={s.muted} onChange={(music) => updateSettings({ music })} />
      </div>
      {platform.native && platform.haptics && (
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-[13px] text-slate-300">
            <Icon name="haptic" size={15} className="text-slate-400" /> Haptics
          </div>
          <div className="seg" role="group" aria-label="Haptics" data-testid="haptics">
            {LEVELS.map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={s.haptics === v}
                onClick={() => {
                  updateSettings({ haptics: v })
                  audio.play('toggle')
                  platform.haptic('hit', 0.6)
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      <Toggle label="Camera shake & motion" icon="kick" checked={s.motion} onChange={(motion) => (updateSettings({ motion }), audio.play('toggle'))} />
    </div>
  )
}

export function SettingsButton() {
  const [open, setOpen] = useState(false)
  const close = () => {
    audio.play('close')
    setOpen(false)
  }
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open])
  return (
    <>
      <button type="button" className="icon-btn" aria-label="Settings" title="Settings" data-quiet onClick={() => (audio.play('open'), setOpen(true))}>
        <Icon name="sliders" />
      </button>
      {open && createPortal(
        <div className="modal-shade prefs-modal fade" onClick={close}>
          <div className="glass glass-strong pop prefs-card w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Settings">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="head text-xl">Settings</h2>
              <nav className="mr-2 ml-auto flex gap-1" aria-label="About Craterfall">
                {PAGES.map(([page, label]) => (
                  <button key={page} type="button" className="min-h-10 px-1.5 text-[12.5px] whitespace-nowrap text-slate-400 underline underline-offset-4" onClick={() => platform.openPage(page)}>
                    {label}
                  </button>
                ))}
              </nav>
              <button className="icon-btn" aria-label="Close" data-quiet onClick={close}>
                <Icon name="close" size={15} />
              </button>
            </div>
            <SettingsControls />
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

/** Gives every ordinary control a sound. Controls marked `data-quiet` voice themselves. */
export function voiceControls() {
  document.addEventListener(
    'click',
    (e) => {
      const b = e.target instanceof Element ? e.target.closest('button') : null
      if (!b || b.disabled || b.closest('[data-quiet], .console, .picker-list, .rack')) return
      if (b.matches('.toggle, .pack-toggle')) audio.play('toggle')
      else if (b.matches('[aria-label="Back"], [aria-label="Menu"]')) audio.play('back')
      else if (b.matches('.setting-row')) audio.play(b.getAttribute('aria-expanded') === 'true' ? 'close' : 'open')
      else if (b.matches('.seg button, .chip, .rail-item, .wrow')) audio.play('select')
      else if (b.matches('.icon-btn, .btn, .brand-tag')) audio.play('click')
    },
    true,
  )
}
