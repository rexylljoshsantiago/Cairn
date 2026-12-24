import { useState } from 'react';
import { Navigate, useNavigate, useOutletContext } from 'react-router-dom';
import { api, privateLoginUrl, timeAgo } from '../api.js';
import CopyField from '../components/CopyField.jsx';
import DiscordPanel from '../components/DiscordPanel.jsx';
import { refreshProjects } from '../components/Sidebar.jsx';
import { useRepoSuggestions } from '../useRepos.js';

export default function Settings() {
  const { project, user, reload, setWebhookNote } = useOutletContext();
  const navigate = useNavigate();
  const [name, setName] = useState(project.name);
  const [repo, setRepo] = useState(project.repoFullName || '');
  const [saveMsg, setSaveMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const repoSuggestions = useRepoSuggestions(user.hasGithubAccess && project.role === 'owner');
  const hookActive = project.webhook.status === 'active';

  if (project.role !== 'owner') return <Navigate to="../team" replace />;

  async function saveSettings(e) {
    e.preventDefault();
    setSaveMsg('');
    setBusy(true);
    try {
      const res = await api(`/projects/${project.id}`, {
        method: 'PATCH',
        body: { name, repoFullName: repo },
      });
      if (res.webhook) setWebhookNote(res.webhook);
      await reload();
      refreshProjects();
      setSaveMsg('Saved');
    } catch (err) {
      setSaveMsg(err.message);
    }
    setBusy(false);
  }

  async function createWebhook() {
    setBusy(true);
    try {
      const res = await api(`/projects/${project.id}/webhook`, { method: 'POST' });
      setWebhookNote(res.webhook);
      await reload();
    } catch (err) {
      setWebhookNote({ status: 'manual', message: err.message });
    }
    setBusy(false);
  }

  async function deleteProject() {
    if (!window.confirm(`Delete “${project.name}” and all of its data? This cannot be undone.`)) return;
    try {
      await api(`/projects/${project.id}`, { method: 'DELETE' });
      refreshProjects();
      navigate('/');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      {error && <p className="error">{error}</p>}
    <form className="panel" onSubmit={saveSettings}>
      <h2>Project settings</h2>
      <label>
        Project name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
      </label>
      <label>
        GitHub repository
        <input
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          placeholder="owner/repo"
          list="repo-suggestions"
          required
        />
        <datalist id="repo-suggestions">
          {repoSuggestions.map((r) => (
            <option key={r.fullName} value={r.fullName} />
          ))}
        </datalist>
      </label>
      <p className="muted small-text">
        Changing the repository removes the webhook from the old one and creates it on the new one.
      </p>
      <div className="row">
        <button className="btn" disabled={busy}>Save</button>
        {saveMsg && <span className={saveMsg === 'Saved' ? 'muted' : 'error'}>{saveMsg}</span>}
      </div>
    </form>

    {!user.hasPrivateAccess && (
      <div className="panel">
        <h2>Private repositories</h2>
        <p className="muted">
          To use a private repository, GitHub makes you allow access to <strong>all</strong> your
          private repositories. It has no option for just one. Cairn only reads the repository you
          pick here, but the permission itself is wide, so only turn it on if you need it. You can
          take it back any time in GitHub → Settings → Applications.
        </p>
        <a className="btn small secondary" href={privateLoginUrl(`/p/${project.id}/settings`)}>
          Allow private repositories
        </a>
      </div>
    )}

    <DiscordPanel projectId={project.id} />

    <div className="panel">
      <h2>GitHub webhook</h2>
      {hookActive ? (
        <p className="muted">
          The webhook is set up on {project.repoFullName}.{' '}
          {project.webhook.lastDeliveryAt
            ? `Last message from GitHub: ${timeAgo(project.webhook.lastDeliveryAt)}.`
            : 'No message from GitHub has arrived yet. Refresh this page in a moment.'}
        </p>
      ) : (
        <p className="muted">
          The webhook is how GitHub tells this app about pushes and pull requests.
          {!project.serverIsPublic &&
            ' This server is not on a public address yet, so GitHub cannot reach it. Deploy the app first.'}
        </p>
      )}
      {project.repoFullName && (
        <button
          className={`btn small ${hookActive ? 'secondary' : ''}`}
          onClick={createWebhook}
          disabled={busy}
        >
          {hookActive ? 'Re-create webhook' : 'Create webhook automatically'}
        </button>
      )}

      <details className="manual">
        <summary>Add it by hand instead</summary>
        <p className="muted">
          In your repository go to Settings → Webhooks → Add webhook. Paste these two values, set
          the content type to <code>application/json</code>, and choose the Pushes and Pull
          requests events.
        </p>
        <CopyField
          label="Payload URL"
          value={project.webhookUrl || 'Set PUBLIC_URL on the server first'}
        />
        <CopyField label="Secret" value={project.webhookSecret} secret />
      </details>
    </div>

    <div className="panel danger">
      <h2>Delete project</h2>
      <p className="muted">
        Removes the project, its members, tasks, and GitHub activity, and removes the webhook
        from the repository.
      </p>
      <button className="btn small danger-btn" onClick={deleteProject}>Delete this project</button>
    </div>
    </>
  );
}
