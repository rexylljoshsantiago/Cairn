import { useEffect, useState } from 'react';
import { Link, NavLink, matchPath, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import Icon from './Icon.jsx';

// The phone's bottom bar. Inside a project: Overview, Board, Files, Team. Elsewhere: Projects, Guide, New (middle), Commands.
// "Menu" opens the side drawer (settings, theme, log out).
export default function BottomNav({ onMenu }) {
  const location = useLocation();
  const current = matchPath({ path: '/p/:id/*' }, location.pathname);
  const id = current ? Number(current.params.id) : null;
  const [pull, setPull] = useState(false); // does any project (or this one) need a pull?

  useEffect(() => {
    let alive = true;
    const load = () =>
      api('/projects')
        .then((list) => alive && setPull(list.some((p) => p.needsPull && (!id || p.id === id))))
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
  }, [id, location.pathname]);

  const tab = ({ isActive }) => `tab${isActive ? ' active' : ''}`;
  const base = id ? `/p/${id}` : null;

  return (
    <nav className="bottomnav" aria-label="Main">
      {base ? (
        <>
          <NavLink to={base} end className={tab}><span className="ico"><Icon name="overview" size={22} />{pull && <i className="pip" />}</span>Overview</NavLink>
          <NavLink to={`${base}/board`} className={tab}><span className="ico"><Icon name="board" size={22} /></span>Board</NavLink>
          <NavLink to={`${base}/files`} className={tab}><span className="ico"><Icon name="folder" size={22} /></span>Files</NavLink>
          <NavLink to={`${base}/team`} className={tab}><span className="ico"><Icon name="team" size={22} /></span>Team</NavLink>
        </>
      ) : (
        <>
          <NavLink to="/" end className={tab}><span className="ico"><Icon name="home" size={22} />{pull && <i className="pip" />}</span>Projects</NavLink>
          <NavLink to="/guide" className={tab}><span className="ico"><Icon name="book" size={22} /></span>Guide</NavLink>
          <Link to="/#new" className="tab"><span className="ico"><Icon name="plus" size={22} /></span>New</Link>
          <NavLink to="/commands" className={tab}><span className="ico"><Icon name="terminal" size={22} /></span>Commands</NavLink>
        </>
      )}
      <button type="button" className="tab" onClick={onMenu} aria-label="Open menu">
        <span className="ico"><Icon name="menu" size={22} /></span>Menu
      </button>
    </nav>
  );
}
