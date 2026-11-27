import { BrowserRouter, Link, Routes, Route } from 'react-router-dom'
import Avatar from './components/Avatar'
import { AuthProvider, useAuth } from './lib/auth'
import HomePage from './pages/HomePage'
import CreateRoomPage from './pages/CreateRoomPage'
import JoinRoomPage from './pages/JoinRoomPage'
import LobbyPage from './pages/LobbyPage'
import GamePage from './pages/GamePage'
import LeaderboardPage from './pages/LeaderboardPage'
import ProfilePage from './pages/ProfilePage'
import './pages/account.css'

function Header() {
  const auth = useAuth()
  return (
    <header className="app-header">
      <Link to="/" style={{ color: 'inherit' }}>
        4<span>chits</span>
      </Link>
      {auth.configured && (
        <nav className="header-nav" aria-label="Account">
          <Link to="/leaderboard">Leaderboard</Link>
          {auth.profile ? (
            <Link to="/profile" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Avatar url={auth.profile.avatar_url} name={auth.profile.display_name} size={28} />
              Profile
            </Link>
          ) : (
            <Link to="/profile">Sign in</Link>
          )}
        </nav>
      )}
    </header>
  )
}

// basename="/play" because the whole app is served at 4chits.com/play
// (see game/DECISIONS.md — "Build Phase 1 kickoff" section).
export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter basename="/play">
        <Header />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/create" element={<CreateRoomPage />} />
          <Route path="/join" element={<JoinRoomPage />} />
          <Route path="/lobby/:roomCode" element={<LobbyPage />} />
          <Route path="/game/:roomCode" element={<GamePage />} />
          <Route path="/leaderboard" element={<LeaderboardPage />} />
          <Route path="/profile" element={<ProfilePage />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
