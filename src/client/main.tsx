import { createRoot } from 'react-dom/client'
import { App } from './App'
import { onlineMode } from './OnlineScreens'
import { platform } from './platform'
import { voiceControls } from './SettingsPanel'
import './styles.css'
import './polish.css'
import { startViewport } from './viewport'
import { WeaponCardHost } from './WeaponCard'

platform.track = (event, data) => {
  try {
    ;(window as Window & { umami?: { track: (e: string, d?: object) => void } }).umami?.track(event, data)
  } catch {
    // analytics is optional
  }
}

startViewport()
voiceControls()
createRoot(document.getElementById('root')!).render(
  <>
    <App online={onlineMode} />
    <WeaponCardHost />
  </>,
)
