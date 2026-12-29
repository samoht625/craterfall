import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'
import { startViewport } from './viewport'
import { WeaponCardHost } from './WeaponCard'

startViewport()
createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <WeaponCardHost />
  </>,
)
