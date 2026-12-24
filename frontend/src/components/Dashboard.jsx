import { useCallback, useEffect, useRef, useState } from 'react';
import { api, timeAgo } from '../api.js';
import { useProjectEvents } from '../stream.js';
import ActivityGrid from './ActivityGrid.jsx';
import Feed from './Feed.jsx';

const WINDOWS = [7, 30, 90];

// Send the browser's time zone so "today" and each day's squares match the viewer's calendar.
const TIME_ZONE = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
})();

function savedDays() {
  try {
    const v = Number(localStorage.getItem('tb_days'));
    return WINDOWS.includes(v) ? v : 30;
  } catch {
    return 30;
  }
}

function Stat({ label, value, hint }) {
  return (
    <div className="stat" title={hint}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

export default function Dashboard({ projectId }) {
  const [days, setDays] = useState(savedDays);
  const [data, setData] = useState(null);
  const [events, setEvents] = useState({ list: [], hasMore: false });
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    try {
      const [d, e] = await Promise.all([
        api(`/projects/${projectId}/dashboard?days=${days}&tz=${encodeURIComponent(TIME_ZONE)}`),
        api(`/projects/${projectId}/events?limit=20`),
      ]);
      setData(d);
      setEvents({ list: e.events, hasMore: e.hasMore });
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [projectId, days]);

  useEffect(() => {
    load();
  }, [load]);

  // Live updates: the server says "change", we refetch. The connection retries by itself,
  // and a slow poll covers anything missed while the free server was asleep.
  const loadRef = useRef(load);
  loadRef.current = load;
  const timer = useRef(null);
  const live = useProjectEvents(projectId, (type) => {
    if (type !== 'change' && type !== 'reconnect') return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => loadRef.current(), 400);
  });
  useEffect(() => {
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') loadRef.current();
    }, 60000);
    return () => {
      clearInterval(poll);
      clearTimeout(timer.current);
    };
  }, []);

  function chooseDays(value) {
    setDays(value);
    try {
      localStorage.setItem('tb_days', String(value));
    } catch {
      /* remembering the choice is optional */
    }
  }

  async function sync() {
    setSyncing(true);
    setSyncMsg('');
    try {
      const r = await api(`/projects/${projectId}/sync`, { method: 'POST' });
      setSyncMsg(`Loaded ${r.commits} commits and ${r.pullRequests} pull requests from GitHub.`);
      await load();
    } catch (err) {
      setSyncMsg(err.message);
    }
    setSyncing(false);
  }

  async function showMore() {
    const last = events.list[events.list.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const e = await api(`/projects/${projectId}/events?limit=20&before=${last.id}`);
      setEvents((prev) => ({ list: [...prev.list, ...e.events], hasMore: e.hasMore }));
    } catch (err) {
      setError(err.message);
    }
    setLoadingMore(false);
  }

  const t = data && data.totals;
  const empty = t && !t.commits && !t.pushes && !t.prsOpened && !t.prsMerged && !t.openPrs && !events.list.length;

  return (
    <>
      <div className="panel">
        <div className="dash-head">
          <h2>Activity</h2>
          <div className="dash-tools">
            <span className={`live ${live ? 'on' : ''}`} title={live ? 'Updating live' : 'Reconnecting…'}>
              <span className="live-dot" /> {live ? 'Live' : 'Offline'}
            </span>
            <div className="seg" role="group" aria-label="Time range">
              {WINDOWS.map((w) => (
                <button key={w} className={w === days ? 'on' : ''} onClick={() => chooseDays(w)}>
                  {w} days
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && <p className="error">{error}</p>}
        {!data && !error && <p className="muted">Loading…</p>}

        {data && (
          <>
            <div className="stats">
              <Stat label="Commits" value={t.commits} />
              <Stat label="Pushes" value={t.pushes} hint="Counted from the moment the webhook was connected" />
              <Stat label="PRs opened" value={t.prsOpened} />
              <Stat label="PRs merged" value={t.prsMerged} />
              <Stat label="PRs open now" value={t.openPrs} />
            </div>
            <p className="muted small-text foot">
              Last {days} days. Commits and pull requests include history loaded from GitHub (default
              branch, up to 90 days). Pushes are counted from when the webhook was connected.
            </p>
            <div className="row sync-row">
              <button className="btn small secondary" onClick={sync} disabled={syncing}>
                {syncing ? 'Syncing…' : 'Sync from GitHub'}
              </button>
              <span className="muted small-text">
                {syncMsg ||
                  (data.lastSyncedAt ? `Last synced ${timeAgo(data.lastSyncedAt)}.` : 'Not synced yet.')}
              </span>
            </div>
            {empty && (
              <div className="notice warn">
                No activity yet. Press <strong>Sync from GitHub</strong> to load recent history, or push a
                commit to the repository.
              </div>
            )}
          </>
        )}
      </div>

      {data && (
        <div className="panel">
          <h2>Who is active</h2>
          <p className="muted">
            The last {data.gridDays / 7} weeks, one square per day. The numbers under each name use the range
            chosen above.
          </p>
          <ActivityGrid
            people={data.people}
            dayLabels={data.dayLabels}
            teamDaily={data.teamDaily}
            unmatched={data.unmatched}
          />
        </div>
      )}

      <div className="panel">
        <h2>Recent activity</h2>
        <Feed projectId={projectId} events={events.list} hasMore={events.hasMore} onMore={showMore} loadingMore={loadingMore} />
      </div>
    </>
  );
}
