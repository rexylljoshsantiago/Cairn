import { useState } from 'react';
import { timeAgo } from '../api.js';
import ChangeList from './ChangeList.jsx';

// Links come from GitHub payloads, so only follow ones that really point at github.com.
export const safeGithubUrl = (url) => (typeof url === 'string' && url.startsWith('https://github.com/') ? url : null);

function describe(e) {
  switch (e.type) {
    case 'push':
      return (
        <>
          pushed {e.commitCount} {e.commitCount === 1 ? 'commit' : 'commits'} to <code>{e.branch}</code>
        </>
      );
    case 'pr_opened':
      return <>opened pull request <strong>#{e.number}</strong></>;
    case 'pr_merged':
      return <>merged pull request <strong>#{e.number}</strong></>;
    case 'pr_closed':
      return <>closed pull request <strong>#{e.number}</strong></>;
    default:
      return e.type;
  }
}

function ShowChanges({ projectId, eventId }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="feed-changes">
      <button type="button" className="link-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? 'Hide changes' : 'See what changed'}
      </button>
      {open && <ChangeList path={`/projects/${projectId}/events/${eventId}/changes`} />}
    </div>
  );
}

export default function Feed({ projectId, events, hasMore, onMore, loadingMore }) {
  if (!events.length) {
    return (
      <p className="muted">
        Nothing yet. Push a commit or open a pull request on GitHub and it will appear here within a few
        seconds.
      </p>
    );
  }
  return (
    <>
      <ul className="feed">
        {events.map((e) => {
          const link = safeGithubUrl(e.url);
          return (
            <li key={e.id} className="feed-item">
              <span className={`feed-dot ${e.type}`} />
              <div className="grow">
                <div>
                  <strong>{e.actor || 'Someone'}</strong> {describe(e)}{' '}
                  <span className="muted">· {timeAgo(e.createdAt)}</span>
                </div>
                {e.title && (
                  <div className="feed-title">
                    {link ? (
                      <a href={link} target="_blank" rel="noreferrer">{e.title}</a>
                    ) : (
                      e.title
                    )}
                  </div>
                )}
                {e.type === 'push' && projectId && <ShowChanges projectId={projectId} eventId={e.id} />}
                {e.type === 'push' && e.commits.length > 1 && (
                  <ul className="feed-commits muted">
                    {e.commits.map((c) => (
                      <li key={c.sha}>
                        <code>{c.sha}</code> {c.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {hasMore && (
        <button className="btn small secondary" onClick={onMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Show older activity'}
        </button>
      )}
    </>
  );
}
