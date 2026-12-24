import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, matchPath } from 'react-router-dom';
import { api } from '../api.js';
import Icon, { BrandMark } from './Icon.jsx';

// Other parts of the app call this after they change a project name, create or delete one.
export const refreshProjects = () => window.dispatchEvent(new Event('tb:projects'));

function useTheme() {
  const read = () => {
    const set = document.documentElement.getAttribute('data-theme');
    if (set) return set;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  };
  const [theme, setTheme] = useState(read);
  function choose(next) {
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('tb_theme', next); } catch { /* private mode: it still works for this visit */ }
    setTheme(next);
  }
  return [theme, choose];
}

export default function Sidebar({ user, onLogout, open, onClose }) {
  const location = useLocation();
  const [projects, setProjects] = useState(null);
  const [theme, chooseTheme] = useTheme();
  const current = matchPath({ path: '/p/:id/*' }, location.pathname);
  const currentId = current ? Number(current.params.id) : null;

  useEffect(() => {
    let alive = true;
    const load = () =>
      api('/projects')
        .then((list) => alive && setProjects(list))
        .catch(() => {});
    load();
    const onVisible = () => document.visibilityState === 'visible' && load();
    window.addEventListener('tb:projects', load);
    window.addEventListener('focus', onVisible);
    const poll = setInterval(onVisible, 60000);
    return () => {
      alive = false;
      window.removeEventListener('tb:projects', load);
      window.removeEventListener('focus', onVisible);
      clearInterval(poll);
    };
  }, [location.pathname]);

  const link = ({ isActive }) => `side-link${isActive ? ' active' : ''}`;

  return (
    <aside className={`side${open ? ' open' : ''}`} aria-label="Main navigation">
      <Link to="/" className="brand" onClick={onClose}>
        <BrandMark size={36} />
        <span>Cairn</span>
      </Link>

      <nav>
        <NavLink to="/" end className={link} onClick={onClose}>
          <Icon name="home" />
          <span className="name">All projects</span>
        </NavLink>
      </nav>

      <div className="side-label">Your projects</div>
      <nav>
        <ul>
          {projects && projects.length === 0 && <li className="side-empty">Nothing here yet.</li>}
          {(projects || []).map((p) => {
            const here = p.id === currentId;
            const base = `/p/${p.id}`;
            return (
              <li key={p.id}>
                <NavLink to={base} end={false} className={() => `side-link${here ? ' active' : ''}`} onClick={onClose}>
                  <span className="name">{p.name}</span>
                  {p.needsPull && <span className="pull-dot" title="Teammates pushed. Time to pull." />}
                </NavLink>
                {here && (
                  <ul className="side-sub">
                    <li><NavLink to={base} end className={link} onClick={onClose}><Icon name="overview" size={16} /><span className="name">Overview</span></NavLink></li>
                    <li><NavLink to={`${base}/board`} className={link} onClick={onClose}><Icon name="board" size={16} /><span className="name">Board</span></NavLink></li>
                    <li><NavLink to={`${base}/files`} className={link} onClick={onClose}><Icon name="folder" size={16} /><span className="name">Files</span></NavLink></li>
                    <li><NavLink to={`${base}/team`} className={link} onClick={onClose}><Icon name="team" size={16} /><span className="name">Team</span></NavLink></li>
                    {p.role === 'owner' && (
                      <li><NavLink to={`${base}/settings`} className={link} onClick={onClose}><Icon name="settings" size={16} /><span className="name">Settings</span></NavLink></li>
                    )}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
        <Link to="/#new" className="side-link side-new" onClick={onClose}>
          <Icon name="plus" size={16} />
          <span className="name">New or join</span>
        </Link>
        <NavLink to="/guide" className={link} onClick={onClose}>
          <Icon name="book" size={16} />
          <span className="name">How it works</span>
        </NavLink>
        <NavLink to="/commands" className={link} onClick={onClose}>
          <Icon name="terminal" size={16} />
          <span className="name">Git commands</span>
        </NavLink>
      </nav>

      <div className="side-spacer" />

      <div className="side-theme">
        <span><Icon name={theme === 'dark' ? 'moon' : 'sun'} size={16} /> Theme</span>
        <div className="theme-toggle" role="group" aria-label="Theme">
          <button type="button" className={theme === 'light' ? 'on' : ''} onClick={() => chooseTheme('light')} aria-label="Light theme"><Icon name="sun" size={14} /></button>
          <button type="button" className={theme === 'dark' ? 'on' : ''} onClick={() => chooseTheme('dark')} aria-label="Dark theme"><Icon name="moon" size={14} /></button>
        </div>
      </div>

      <div className="side-foot">
        <img className="avatar-sm" src={user.avatarUrl} alt="" />
        <div className="who">
          {user.username}
          <small>github</small>
        </div>
        <button className="side-out" onClick={onLogout}>Log out</button>
      </div>
    </aside>
  );
}
