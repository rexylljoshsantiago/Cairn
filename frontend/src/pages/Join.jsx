import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';

export default function Join() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    api(`/projects/invite/${encodeURIComponent(code)}`)
      .then((data) => {
        // Already in this project: skip straight to it.
        if (data.alreadyMember) navigate(`/p/${data.id}`, { replace: true });
        else setPreview(data);
      })
      .catch((err) => setError(err.message));
  }, [code, navigate]);

  async function join() {
    setJoining(true);
    try {
      const { id } = await api(`/projects/join/${encodeURIComponent(code)}`, { method: 'POST' });
      navigate(`/p/${id}`, { replace: true });
    } catch (err) {
      setError(err.message);
      setJoining(false);
    }
  }

  return (
    <div className="panel narrow">
      {error && (
        <>
          <h2>Cannot join</h2>
          <p className="error">{error}</p>
          <Link to="/" className="btn secondary">Back to projects</Link>
        </>
      )}
      {!error && !preview && <p className="muted">Checking invite…</p>}
      {preview && (
        <>
          <h2>Join “{preview.name}”?</h2>
          <p className="muted">
            Created by {preview.ownerUsername} · {preview.memberCount}{' '}
            {preview.memberCount === 1 ? 'member' : 'members'}
          </p>
          {preview.isPrivate && (
            <p className="muted small-text">
              This project uses a private repository. GitHub must confirm you already have access to it.
            </p>
          )}
          <button className="btn" onClick={join} disabled={joining}>
            {joining ? 'Joining…' : 'Join project'}
          </button>
        </>
      )}
    </div>
  );
}
