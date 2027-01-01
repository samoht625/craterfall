/**
 * Notes which kind of input is in use, so hover styles follow a trackpad or a
 * hovering pencil and focus rings and shortcut hints follow a hardware keyboard.
 */
export function watchInput(attached: boolean) {
  const root = document.documentElement
  let hardware = attached
  const keys = (on: boolean) => root.toggleAttribute('data-keys', on)
  keys(hardware)

  const typing = (t: EventTarget | null) => t instanceof HTMLInputElement && t.type === 'text'
  window.addEventListener(
    'keydown',
    (e) => {
      // The on-screen keyboard only types into fields.
      if (!typing(e.target) || e.key === 'Tab' || e.key === 'Escape') keys(true)
    },
    true,
  )
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') {
        root.removeAttribute('data-pointer')
        if (!hardware) keys(false)
      } else if (e.pointerType === 'mouse') root.setAttribute('data-pointer', '')
    },
    true,
  )
  window.addEventListener(
    'pointermove',
    (e) => {
      if ((e.pointerType === 'mouse' || e.pointerType === 'pen') && !e.buttons && !root.hasAttribute('data-pointer')) root.setAttribute('data-pointer', '')
    },
    { capture: true, passive: true },
  )
  window.addEventListener(
    'pointerout',
    (e) => {
      if (e.pointerType === 'pen' && !e.relatedTarget) root.removeAttribute('data-pointer')
    },
    true,
  )
  return (on: boolean) => {
    hardware = on
    keys(on)
  }
}
