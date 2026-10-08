import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { importLocalSongs, type LocalSongFile } from './store/localSongs'
import { loadProfile } from './store/profile'

await loadProfile()
await importLocalSongs(
  Object.values(import.meta.glob<LocalSongFile>('/local-songs/*.json', { eager: true, import: 'default' })),
)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
