/** Messages between the game and the native iOS shell. */
export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
  /** Center and width of the hinge when the system reports one. */
  fold?: { x: number; y: number; size: number }
}

interface Boot {
  store: Record<string, string>
  match: string | null
  insets: Insets
}

export interface Shell {
  pause(on: boolean): void
  insets(i: Insets): void
  keyboard(height: number): void
}

type Message =
  | { t: 'ready' }
  | { t: 'store'; key: string; value: string }
  | { t: 'haptic'; kind: string; strength: number }
  | { t: 'texture'; kind: string; level: number }
  | { t: 'hapticLevel'; level: number }
  | { t: 'match'; on: boolean }
  | { t: 'save'; data: string | null }
  | { t: 'reload' }
  | { t: 'log'; text: string }

declare global {
  interface Window {
    __craterfallBoot?: Boot
    __craterfallShell?: Shell
    webkit?: { messageHandlers?: { craterfall?: { postMessage(m: Message): void } } }
  }
}

export const boot: Boot = window.__craterfallBoot ?? { store: {}, match: null, insets: { top: 0, right: 0, bottom: 0, left: 0 } }

export function send(m: Message) {
  window.webkit?.messageHandlers?.craterfall?.postMessage(m)
}
