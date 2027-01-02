import { NavLink, Route, Routes } from 'react-router-dom'
import OverviewPage from './OverviewPage'
import PinGate from './PinGate'
import SettingsPage from './SettingsPage'
import SongAnalysisPage from './SongAnalysisPage'
import SongEditorPage from './SongEditorPage'
import SongsPage from './SongsPage'
import './dashboard.css'

export default function DashboardPage() {
  return (
    <PinGate>
      <div className="parent">
        <nav className="parent-nav" aria-label="Parent">
          <NavLink to="/parent" end>
            Overview
          </NavLink>
          <NavLink to="/parent/songs">Songs</NavLink>
          <NavLink to="/parent/settings">Settings</NavLink>
        </nav>
        <Routes>
          <Route index element={<OverviewPage />} />
          <Route path="songs" element={<SongsPage />} />
          <Route path="songs/new" element={<SongEditorPage />} />
          <Route path="songs/:id/edit" element={<SongEditorPage />} />
          <Route path="songs/:id/analysis" element={<SongAnalysisPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Routes>
      </div>
    </PinGate>
  )
}
