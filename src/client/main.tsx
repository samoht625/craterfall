import { createRoot } from 'react-dom/client'
import { App } from './App'
import { onlineMode } from './OnlineScreens'
import { voiceControls } from './SettingsPanel'
import './styles.css'
import './polish.css'
import { startViewport } from './viewport'
import { WeaponCardHost } from './WeaponCard'

startViewport()
voiceControls()
createRoot(document.getElementById('root')!).render(
  <>
    <App online={onlineMode} />
    <WeaponCardHost />
  </>,
)
