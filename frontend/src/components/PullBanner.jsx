import { useCallback, useEffect, useRef, useState } from 'react';
import { api, copyText, timeAgo } from '../api.js';
import { useProjectEvents } from '../stream.js';
import ChangeList from './ChangeList.jsx';

const BASE_TITLE = 'Cairn';

function who(people) {
  const part = (p) => `${p.login} (${p.commits} ${p.commits === 1 ? 'commit' : 'commits'})`;
  if (people.length === 1) return people[0].login;
  if (people.length <= 3) return people.map(part).join(', ');
  return `${people.slice(0, 3).map(part).join(', ')} and ${people.length - 3} more`;
}

// Tells you when a teammate has pushed since you last pulled.
export default function PullBanner({ projectId }) {
  const [status, setStatus] = useState(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showChanges, setShowChanges] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setStatus(await api(`/projects/${projectId}/pull-status`));
      setError('');
    } catch {
      /* the banner is a convenience; stay quiet if the server is briefly unreachable */
    }
  }, [projectId]);
  const loadRef = useRef(load);
  loadRef.current = load;

  const timer = useRef(null);
  useProjectEvents(projectId, (type) => {
    if (type !== 'change' && type !== 'reconnect') return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => loadRef.current(), 300);
  });

  useEffect(() => {
    load();
    const onVisible = () => document.visibilityState === 'visible' && loadRef.current();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    const poll = setInterval(onVisible, 60000);
    return () => {
      clearTimeout(timer.current);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [load]);

  // A mark in the browser tab, so you notice it from another tab or window.
  const needs = !!(status && status.needsPull);
  useEffect(() => {
    document.title = needs ? `⬇ Pull needed · ${BASE_TITLE}` : BASE_TITLE;
    return () => {
      document.title = BASE_TITLE;
    };
  }, [needs]);

  if (!needs) return error ? <div className="notice warn">{error}</div> : null;

  const command = `git pull origin ${status.branch}`;

  async function copy() {
    if (await copyText(command)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }

  async function pulled() {
    setBusy(true);
    try {
      await api(`/projects/${projectId}/seen`, { method: 'POST', body: { upTo: status.latestEventId } });
      await load();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <div className="pull-banner" role="status">
      <div className="pull-text">
        <strong>Time to pull.</strong>{' '}
        {who(status.people)} pushed {status.commits === 1 ? '1 commit' : `${status.commits} commits`} to{' '}
        <code>{status.branch}</code> <span className="muted">· {timeAgo(status.latestAt)}</span>
        <div className="pull-cmd">
          <code>{command}</code>
          <button type="button" className="btn small secondary" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
        </div>
      </div>
      <button type="button" className="btn" onClick={pulled} disabled={busy}>I have pulled</button>
      <div className="pull-changes">
        <button type="button" className="link-btn" onClick={() => setShowChanges((v) => !v)} aria-expanded={showChanges}>
          {showChanges ? 'Hide what changed' : 'See what changed'}
        </button>
        {showChanges && <ChangeList path={`/projects/${projectId}/changes/pending?v=${status.latestEventId}`} />}
      </div>
    </div>
  );
}
