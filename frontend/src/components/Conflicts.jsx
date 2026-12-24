import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, timeAgo } from '../api.js';
import { useProjectEvents } from '../stream.js';

// Loads the overlapping-work list and keeps it fresh (live event, focus, slow poll).
export function useConflicts(projectId) {
  const [conflicts, setConflicts] = useState(null);
  const load = useCallback(async () => {
    try {
      setConflicts((await api(`/projects/${projectId}/conflicts`)).conflicts);
    } catch {
      /* a convenience; stay quiet if the server is briefly unreachable */
    }
  }, [projectId]);
  const ref = useRef(load);
  ref.current = load;
  const timer = useRef(null);
  useProjectEvents(projectId, (type) => {
    if (type !== 'change' && type !== 'reconnect') return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => ref.current(), 400);
  });
  useEffect(() => {
    load();
    const again = () => document.visibilityState === 'visible' && ref.current();
    window.addEventListener('focus', again);
    const poll = setInterval(again, 60000);
    return () => {
      clearTimeout(timer.current);
      clearInterval(poll);
      window.removeEventListener('focus', again);
    };
  }, [load]);
  return conflicts;
}

function fileList(files, max = 3) {
  const shown = files.slice(0, max).map((f) => <code key={f}>{f}</code>);
  const out = [];
  shown.forEach((el, i) => out.push(i ? ', ' : '', el));
  if (files.length > max) out.push(` and ${files.length - max} more`);
  return out;
}

function otherOf(c) {
  return c.people.length ? c.people : [];
}

// Shown on every page of the project when YOUR branch overlaps with someone else's.
export function ConflictBanner({ projectId }) {
  const conflicts = useConflicts(projectId);
  const mine = (conflicts || []).filter((c) => c.involvesMe);
  if (!mine.length) return null;
  const c = mine[0];
  const [a, b] = otherOf(c);
  return (
    <div className="conflict-banner" role="status">
      <div>
        <strong>Heads up, overlapping work.</strong> {a.login} (<code>{a.branch}</code>) and {b.login} (
        <code>{b.branch}</code>) both changed {fileList(c.files)}.
        <div className="muted small-text" style={{ margin: '4px 0 0' }}>
          Talk to each other before merging, so one of you does not have to redo work.
          {mine.length > 1 && ` ${mine.length - 1} more overlap${mine.length > 2 ? 's' : ''} on the Overview page.`}
        </div>
      </div>
      <Link to={`/p/${projectId}`} className="btn small secondary">See all</Link>
    </div>
  );
}

// The full list, on the Overview page. Quiet when there is nothing to show.
export function ConflictsPanel({ projectId }) {
  const conflicts = useConflicts(projectId);
  if (!conflicts || !conflicts.length) return null;
  return (
    <div className="panel conflicts-panel">
      <h2>Overlapping work</h2>
      <p className="muted small-text">
        Two people changed the same file on different branches that are not merged yet.
      </p>
      <ul className="conflict-list">
        {conflicts.map((c, i) => {
          const [a, b] = otherOf(c);
          return (
            <li key={i} className={c.involvesMe ? 'mine' : ''}>
              <div>
                <strong>{a.login}</strong> <code>{a.branch}</code> <span className="muted">and</span>{' '}
                <strong>{b.login}</strong> <code>{b.branch}</code>
              </div>
              <div className="small-text">{fileList(c.files, 6)}</div>
              <div className="muted small-text">last change {timeAgo(c.lastAt)}</div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
