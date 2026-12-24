import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, loginUrl, privateLoginUrl } from '../api.js';
import Icon from '../components/Icon.jsx';
import InstallCard from '../components/InstallCard.jsx';
import { useRepoSuggestions } from '../useRepos.js';
import { refreshProjects } from '../components/Sidebar.jsx';

// The Cairn otter, waving, on a soft round backdrop so the outline reads in light and dark mode.
function Cairn() {
  return (
    <div className="hero-art" aria-hidden="true">
      <img src="/mascot.png" alt="" />
    </div>
  );
}

export default function Projects({ user }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [projects, setProjects] = useState(null);
  const [loadError, setLoadError] = useState('');
  const repos = useRepoSuggestions(user.hasGithubAccess);

  const [name, setName] = useState('');
  const [repo, setRepo] = useState('');
  const [createError, setCreateError] = useState(null);
  const [creating, setCreating] = useState(false);

  const [invite, setInvite] = useState('');
  const [joinError, setJoinError] = useState('');

  useEffect(() => {
    api('/projects')
      .then(setProjects)
      .catch((err) => setLoadError(err.message));
  }, []);

  // The sidebar's "New or join" link points at #new.
  useEffect(() => {
    if (location.hash === '#new') {
      document.getElementById('new')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash, projects]);

  async function createProject(e) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const { id, webhook } = await api('/projects', {
        method: 'POST',
        body: { name, repoFullName: repo },
      });
      refreshProjects();
      navigate(`/p/${id}`, { state: { webhook } });
    } catch (err) {
      setCreateError({ message: err.message, code: err.code });
      setCreating(false);
    }
  }

  // Accepts a full invite link or just the code.
  function joinProject(e) {
    e.preventDefault();
    const code = invite.trim().split('/').filter(Boolean).pop();
    if (!code) return setJoinError('Paste an invite link or code first');
    navigate(`/join/${encodeURIComponent(code)}`);
  }

  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const needs = (projects || []).filter((p) => p.needsPull);
  const focus = needs[0] || (projects || [])[0] || null;

  return (
    <>
      <p className="today">{today}</p>
      <h1 className="hello">{greeting}, <strong>{user.username}</strong>!</h1>

      {loadError && <p className="error">{loadError}</p>}
      {!projects && !loadError && <p className="muted">Loading…</p>}

      {projects && (
        <div className="hero-grid">
          <section className="hero">
            <div className="hero-text">
              <p className="hero-eyebrow">
                {!focus ? 'Get started' : needs.length ? 'Time to pull' : 'Continue where you left off'}
              </p>
              <h2>{focus ? focus.name : 'Start your first project'}</h2>
              <p className="hero-sub">
                {!focus && 'Connect a GitHub repository and invite your group.'}
                {focus && needs.length > 0 && `Teammates pushed to ${focus.repoFullName || 'the repository'}. Pull before you keep working.`}
                {focus && !needs.length && `${focus.repoFullName || 'No repository yet'} · ${focus.memberCount} ${focus.memberCount === 1 ? 'member' : 'members'}`}
              </p>
              {focus ? (
                <Link to={`/p/${focus.id}`} className="btn hero-btn">Open project <Icon name="arrow" size={16} /></Link>
              ) : (
                <a href="#new" className="btn hero-btn">Create a project <Icon name="arrow" size={16} /></a>
              )}
            </div>
            <Cairn />
            {needs.length > 1 && <p className="hero-foot">{needs.length - 1} more {needs.length === 2 ? 'project needs' : 'projects need'} a pull</p>}
          </section>

          <aside className="side-card">
            <div className="side-card-head">
              <Icon name="terminal" size={18} />
              <div>
                <span className="mono-eyebrow">Handy command</span>
                <h3>Pull the latest</h3>
              </div>
            </div>
            <div className="mini-cmd"><code>git pull origin main</code></div>
            <p className="muted small-text">Run it before you start working, and whenever Cairn says it is time.</p>
            <Link to="/commands" className="btn side-card-btn">Open Git commands</Link>
          </aside>
        </div>
      )}

      {projects && projects.length === 0 && (
        <div className="empty-state">
          <strong>No projects yet</strong>
          Create one below, or join a teammate's with their invite link. New here? Read <Link to="/guide">how Cairn works</Link>.
        </div>
      )}

      {projects && projects.length > 0 && <h2 className="section-title">Your projects <span>Each one follows one GitHub repository</span></h2>}

      {projects && projects.length > 0 && (
        <div className="proj-grid">
          {projects.map((p) => (
            <Link key={p.id} to={`/p/${p.id}`} className="proj-card">
              {p.needsPull && <span className="badge warn pull-flag">Pull needed</span>}
              <h3>{p.name}</h3>
              <span className="repo">{p.isPrivate && <Icon name="lock" size={13} />} {p.repoFullName || 'No repository connected'}</span>
              <div className="foot-row">
                <span className={`badge ${p.role}`}>{p.role}</span>
                <span>{p.memberCount} {p.memberCount === 1 ? 'member' : 'members'}</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <div className="grid-2" id="new">
        <form className="panel" onSubmit={createProject}>
          <h2>Create a project</h2>
          <label>
            Project name
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
          </label>
          <label>
            GitHub repository
            <input
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder="owner/repo or paste the GitHub link"
              list="repo-suggestions"
              required
            />
            <datalist id="repo-suggestions">
              {repos.map((r) => (
                <option key={r.fullName} value={r.fullName} label={r.isPrivate ? 'private' : undefined} />
              ))}
            </datalist>
          </label>
          <p className="muted small-text">
            The repository must already exist on GitHub. The app checks it before creating the project. Private repositories need an extra permission, which you will be asked for if you pick one.
          </p>
          {createError && (
            <p className="error">
              {createError.message}{' '}
              {createError.code === 'reauth' && <a href={loginUrl}>Sign in again</a>}
              {createError.code === 'private_needs_access' && (
                <a href={privateLoginUrl('/#new')}>Allow private repositories</a>
              )}
            </p>
          )}
          <button className="btn" disabled={creating}>
            {creating ? 'Checking repository…' : 'Create project'}
          </button>
        </form>

        <form className="panel" onSubmit={joinProject}>
          <h2>Join a project</h2>
          <label>
            Invite link or code
            <input
              value={invite}
              onChange={(e) => setInvite(e.target.value)}
              placeholder="Paste the link your teammate sent"
            />
          </label>
          {joinError && <p className="error">{joinError}</p>}
          <button className="btn secondary">Continue</button>
        </form>
      </div>
      <InstallCard />
    </>
  );
}
