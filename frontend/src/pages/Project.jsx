import { useCallback, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useParams } from 'react-router-dom';
import { api } from '../api.js';
import PullBanner from '../components/PullBanner.jsx';
import { ConflictBanner } from '../components/Conflicts.jsx';
import Icon from '../components/Icon.jsx';

// Shared frame for every page of one project: title, repository line, "time to pull" banner.
export default function Project({ user }) {
  const { id } = useParams();
  const location = useLocation();
  const [project, setProject] = useState(null);
  const [error, setError] = useState('');
  // Message from creating the project or pressing "Create webhook" (shown until dismissed).
  const [webhookNote, setWebhookNote] = useState(location.state?.webhook || null);

  const load = useCallback(async () => {
    try {
      setProject(await api(`/projects/${id}`));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [id]);

  useEffect(() => {
    setProject(null);
    load();
  }, [load]);

  if (error) {
    return (
      <div className="panel narrow">
        <p className="error">{error}</p>
        <Link to="/" className="btn secondary">Back to projects</Link>
      </div>
    );
  }
  if (!project) return <p className="muted">Loading…</p>;

  const hookActive = project.webhook.status === 'active';

  return (
    <>
      <p className="eyebrow">Project</p>
      <h1 className="page-title">{project.name}</h1>
      <p className="repo-line">
        {project.repoFullName ? (
          <>
            <a href={project.repoUrl} target="_blank" rel="noreferrer">{project.repoFullName}</a>
            {project.defaultBranch && <span className="branch">{project.defaultBranch}</span>}
          </>
        ) : (
          <span className="muted" style={{ margin: 0 }}>No repository connected</span>
        )}
        {project.isPrivate && <span className="badge"><Icon name="lock" size={12} /> Private</span>}
        <span className={`badge ${hookActive ? 'ok' : 'warn'}`}>
          {hookActive ? 'Webhook connected' : 'Webhook not connected'}
        </span>
      </p>

      {webhookNote && (
        <div className={`notice ${webhookNote.status === 'active' ? 'ok' : 'warn'}`}>
          {webhookNote.message}
        </div>
      )}

      {!project.repoFullName && (
        <div className="notice warn">
          This project has no GitHub repository.{' '}
          {project.role === 'owner' ? (
            <>Add one under <Link to="settings">Settings</Link>.</>
          ) : (
            'Ask the owner to add one.'
          )}
        </div>
      )}

      {project.repoFullName && <PullBanner projectId={project.id} />}
      {project.repoFullName && <ConflictBanner projectId={project.id} />}

      <Outlet context={{ project, user, reload: load, setWebhookNote }} />
    </>
  );
}
