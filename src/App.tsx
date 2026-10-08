import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom'
import ComponentGallery from './components/ComponentGallery'
import DashboardPage from './features/dashboard/DashboardPage'
import ExplorerPage from './features/explorer/ExplorerPage'
import GamesPage from './features/games/GamesPage'
import HomePage from './features/home/HomePage'
import PracticePage from './features/practice/PracticePage'
import SongListPage from './features/practice/SongListPage'

export default function App() {
  return (
    <BrowserRouter>
      <header className="app-header">
        <NavLink to="/" className="brand">
          🎻 Violin Buddy
        </NavLink>
        <nav>
          <NavLink to="/explore">Explore</NavLink>
          <NavLink to="/games">Games</NavLink>
          <NavLink to="/songs">Songs</NavLink>
          <NavLink to="/parent" className="parent-link">
            Grown-ups
          </NavLink>
        </nav>
      </header>
      <main className="app-main">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/explore" element={<ExplorerPage />} />
          <Route path="/games/*" element={<GamesPage />} />
          <Route path="/songs" element={<SongListPage />} />
          <Route path="/songs/:songId" element={<PracticePage />} />
          <Route path="/parent/*" element={<DashboardPage />} />
          {import.meta.env.DEV && <Route path="/dev" element={<ComponentGallery />} />}
        </Routes>
      </main>
    </BrowserRouter>
  )
}
