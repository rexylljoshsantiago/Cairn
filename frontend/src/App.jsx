import { useEffect, useState } from 'react';
import { Routes, Route, Navigate, Link, useNavigate, useLocation } from 'react-router-dom';
import Sidebar from './components/Sidebar.jsx';
import Icon, { BrandMark } from './components/Icon.jsx';
import { api, loginUrl } from './api.js';
import Login from './pages/Login.jsx';
import Landing from './pages/Landing.jsx';
import Projects from './pages/Projects.jsx';
import Project from './pages/Project.jsx';
import Overview from './pages/ProjectOverview.jsx';
import BoardPage from './pages/ProjectBoard.jsx';
import Team from './pages/ProjectTeam.jsx';
import Settings from './pages/ProjectSettings.jsx';
import BottomNav from './components/BottomNav.jsx';
import Commands from './pages/Commands.jsx';
import Guide from './pages/Guide.jsx';
import Files from './pages/ProjectFiles.jsx';
import Join from './pages/Join.jsx';

const AFTER_LOGIN_KEY = 'tb_after_login';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const [navOpen, setNavOpen] = useState(false);

  // While the phone menu is open, stop the page behind it from scrolling.
  useEffect(() => {
    document.documentElement.classList.toggle('nav-open', navOpen);
    return () => document.documentElement.classList.remove('nav-open');
  }, [navOpen]);

  useEffect(() => {
    api('/auth/me')
      .then(setUser)
      .catch((err) => {
        // 401 just means "not logged in yet", which is normal.
        if (err.status !== 401) setError('Cannot reach the server. Is the backend running?');
      })
      .finally(() => setLoading(false));
  }, []);

  // After signing in, go back to the page the person was trying to open (e.g. an invite link).
  useEffect(() => {
    if (!user) return;
    let saved = null;
    try {
      saved = sessionStorage.getItem(AFTER_LOGIN_KEY);
      sessionStorage.removeItem(AFTER_LOGIN_KEY);
    } catch {
      /* storage unavailable: just stay on the home page */
    }
    if (saved && saved !== location.pathname) navigate(saved, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    setUser(null);
    navigate('/');
  }

  if (loading) return <main className="center"><p className="muted">Loading…</p></main>;

  if (!user) {
    // The public home page. Every other address (an invite link, a project) goes straight to sign-in
    // and returns to that page afterwards.
    if (location.pathname === '/' && !error) return <Landing />;
    return <Login error={error} returnTo={location.pathname} afterLoginKey={AFTER_LOGIN_KEY} />;
  }

  return (
    <div className="shell">
      <Sidebar user={user} onLogout={logout} open={navOpen} onClose={() => setNavOpen(false)} />
      <div className={`scrim${navOpen ? ' show' : ''}`} onClick={() => setNavOpen(false)} />

      <div className="main">
        <div className="mobilebar">
          <Link to="/" className="brand"><BrandMark size={30} /><span>Cairn</span></Link>
        </div>

        {!user.hasGithubAccess && (
          <div className="banner">
            <span>
              Sign in with GitHub once more to let the app read your public repositories and add
              webhooks.
            </span>
            <a className="btn small" href={loginUrl}>Sign in again</a>
          </div>
        )}

        <main className="page">
          <Routes>
            <Route path="/" element={<Projects user={user} />} />
            <Route path="/p/:id" element={<Project user={user} />}>
              <Route index element={<Overview />} />
              <Route path="board" element={<BoardPage />} />
              <Route path="files" element={<Files />} />
              <Route path="team" element={<Team />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<Navigate to=".." replace />} />
            </Route>
            <Route path="/guide" element={<Guide />} />
            <Route path="/commands" element={<Commands />} />
            <Route path="/join/:code" element={<Join />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      <BottomNav onMenu={() => setNavOpen(true)} />
    </div>
  );
}
