import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { api, loginUrl } from '../api.js';
import CopyField from '../components/CopyField.jsx';
import { refreshProjects } from '../components/Sidebar.jsx';

export default function Team() {
  const { project, user, reload } = useOutletContext();
  const navigate = useNavigate();
  const [collab, setCollab] = useState(null);
  const [error, setError] = useState('');
  const isOwner = project.role === 'owner';
  const inviteLink = isOwner ? `${window.location.origin}/join/${project.inviteCode}` : '';

  const loadCollaborators = useCallback(async () => {
    try {
      setCollab(await api(`/projects/${project.id}/collaborators`));
    } catch (err) {
      setCollab({ available: false, reason: err.message });
    }
  }, [project.id]);

  useEffect(() => {
    loadCollaborators();
  }, [loadCollaborators]);

  async function regenerateInvite() {
    if (!window.confirm('The old invite link will stop working. Continue?')) return;
    try {
      await api(`/projects/${project.id}/invite/regenerate`, { method: 'POST' });
      await reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeMember(member) {
    const self = member.id === user.id;
    const question = self ? 'Leave this project?' : `Remove ${member.username} from this project?`;
    if (!window.confirm(question)) return;
    try {
      await api(`/projects/${project.id}/members/${member.id}`, { method: 'DELETE' });
      refreshProjects();
      if (self) navigate('/');
      else {
        await reload();
        loadCollaborators();
      }
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      {error && <p className="error">{error}</p>}
      <div className="panel">
        <h2>Board members ({project.members.length})</h2>
        <ul className="list">
          {project.members.map((m) => (
            <li key={m.id} className="member">
              <img className="avatar-sm" src={m.avatarUrl} alt="" />
              <span className="grow">{m.username}</span>
              <span className={`badge ${m.role}`}>{m.role}</span>
              {m.role !== 'owner' && (isOwner || m.id === user.id) && (
                <button className="btn small secondary" onClick={() => removeMember(m)}>
                  {m.id === user.id ? 'Leave' : 'Remove'}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="panel">
        <h2>GitHub collaborators</h2>
        {!collab && <p className="muted">Loading…</p>}
        {collab && !collab.available && (
          <p className="muted">
            {collab.reason}{' '}
            {collab.reason && collab.reason.includes('Sign in') && <a href={loginUrl}>Sign in again</a>}
          </p>
        )}
        {collab && collab.available && (
          <>
            <p className="muted">People who have access to the repository on GitHub.</p>
            <ul className="list">
              {collab.collaborators.map((c) => (
                <li key={c.login} className="member">
                  <img className="avatar-sm" src={c.avatarUrl} alt="" />
                  <span className="grow">{c.login}</span>
                  <span className="badge">{c.role}</span>
                  <span className={`badge ${c.onBoard ? 'ok' : 'warn'}`}>
                    {c.onBoard ? 'On the board' : 'Not on the board yet'}
                  </span>
                </li>
              ))}
            </ul>
            {collab.collaborators.some((c) => !c.onBoard) && isOwner && (
              <p className="muted small-text">
                Send the invite link below to the people who are not on the board yet.
              </p>
            )}
            {collab.membersWithoutAccess.length > 0 && (
              <div className="notice warn">
                {collab.membersWithoutAccess.join(', ')}{' '}
                {collab.membersWithoutAccess.length === 1 ? 'is' : 'are'} on the board but{' '}
                {collab.membersWithoutAccess.length === 1 ? 'is not a collaborator' : 'are not collaborators'} on
                the repository, so they cannot push.
                Add them under the repository's Settings → Collaborators.
              </div>
            )}
          </>
        )}
      </div>


      {isOwner && (
      <div className="panel">
        <h2>Invite teammates</h2>
        <p className="muted">Send this link in your group chat. Anyone who opens it can join.</p>
        <CopyField label="Invite link" value={inviteLink} />
        <button className="btn small secondary" onClick={regenerateInvite}>
          Generate a new link
        </button>
      </div>
      )}
    </>
  );
}
