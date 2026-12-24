import { useEffect, useState } from 'react';
import { api } from '../api.js';
import DiffView from './DiffView.jsx';

const LABEL = { A: 'new', M: 'edited', D: 'deleted', R: 'renamed' };

// "What changed" for one push, or for everything pushed since you last pulled.
// `path` is the API address to ask. The data is fetched once, when this is first shown.
export default function ChangeList({ path }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null); // path of the file whose lines are showing

  useEffect(() => {
    let alive = true;
    setData(null);
    setError('');
    api(path)
      .then((d) => alive && setData(d))
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [path]);

  if (error) return <p className="error small-text">{error}</p>;
  if (!data) return <p className="muted small-text">Loading changes…</p>;
  if (data.unavailable) return <p className="muted small-text">{data.message}</p>;
  if (data.none || !data.files.length) return <p className="muted small-text">No file changes to show.</p>;

  const clash = data.files.filter((f) => f.mine).length;
  return (
    <div className="changes">
      <p className="changes-sum">
        {data.totalFiles} {data.totalFiles === 1 ? 'file' : 'files'} changed{' '}
        <span className="plus">+{data.additions}</span> <span className="minus">−{data.deletions}</span>
        {data.totalFiles > data.files.length && <span className="muted"> · showing the first {data.files.length}</span>}
      </p>
      {clash > 0 && (
        <p className="changes-clash">
          {clash === 1 ? '1 of these files is' : `${clash} of these files are`} also in your own unmerged work. Pull carefully.
        </p>
      )}
      {data.commits.length > 0 && (
        <ul className="changes-commits">
          {data.commits.map((c) => (
            <li key={c.sha}>
              <code>{c.sha}</code> {c.message} {c.author && <span className="muted">· {c.author}</span>}
            </li>
          ))}
        </ul>
      )}
      <ul className="changes-files">
        {data.files.map((f) => {
          const isOpen = open === f.path;
          return (
            <li key={f.path}>
              <button type="button" className="file-row" onClick={() => setOpen(isOpen ? null : f.path)} aria-expanded={isOpen}>
                <span className={`st ${f.status}`}>{LABEL[f.status] || f.status}</span>
                <span className="fpath">
                  {f.previousPath ? `${f.previousPath} → ` : ''}
                  {f.path}
                </span>
                {f.mine && <span className="badge warn">you edit this</span>}
                <span className="counts">
                  <span className="plus">+{f.additions}</span> <span className="minus">−{f.deletions}</span>
                </span>
              </button>
              {isOpen &&
                (f.noPreview ? (
                  <p className="muted small-text">
                    No preview for this file (a picture, another kind of file, or a very large change).{' '}
                    {data.repoUrl && (
                      <a href={`${data.repoUrl}/commit/${data.head}`} target="_blank" rel="noreferrer">Open on GitHub</a>
                    )}
                  </p>
                ) : (
                  <DiffView patch={f.patch} cut={f.patchCut} />
                ))}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
