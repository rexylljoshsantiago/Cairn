import { useCallback, useEffect, useState } from 'react';
import { api, timeAgo } from '../api.js';

const KINDS = [
  ['pushes', 'Pushes to the main branch', 'Tells everyone it is time to pull'],
  ['prs', 'Pull requests', 'Opened and merged'],
  ['tasks', 'Task cards that moved by themselves', 'When a commit or pull request mentions #number'],
  ['conflicts', 'Overlapping work', 'When two people change the same file'],
];

export default function DiscordPanel({ projectId }) {
  const [state, setState] = useState(null);
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState({ text: '', bad: false });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setState(await api(`/projects/${projectId}/discord`));
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    }
  }, [projectId]);
  useEffect(() => {
    load();
  }, [load]);

  const put = (body) => api(`/projects/${projectId}/discord`, { method: 'PUT', body });

  async function connect(e) {
    e.preventDefault();
    setBusy(true);
    setMsg({ text: '', bad: false });
    try {
      setState(await put({ url: url.trim() }));
      setUrl('');
      setMsg({ text: 'Connected. Press “Send test message” to check it.', bad: false });
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    }
    setBusy(false);
  }

  async function toggle(kind) {
    const next = { ...state.events, [kind]: !state.events[kind] };
    setState({ ...state, events: next });
    try {
      setState(await put({ events: next }));
    } catch (err) {
      setMsg({ text: err.message, bad: true });
      load();
    }
  }

  async function test() {
    setBusy(true);
    setMsg({ text: '', bad: false });
    try {
      const r = await api(`/projects/${projectId}/discord/test`, { method: 'POST' });
      setMsg(r.ok ? { text: 'Sent. Look in your Discord channel.', bad: false } : { text: r.error || 'Discord did not accept it.', bad: true });
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    }
    await load();
    setBusy(false);
  }

  async function disconnect() {
    if (!window.confirm('Stop sending messages to Discord?')) return;
    setBusy(true);
    try {
      setState(await put({ url: null }));
      setMsg({ text: '', bad: false });
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    }
    setBusy(false);
  }

  if (!state) return <div className="panel"><h2>Discord</h2><p className="muted">{msg.text || 'Loading…'}</p></div>;

  return (
    <div className="panel">
      <h2>Discord notifications</h2>
      {!state.connected ? (
        <form onSubmit={connect}>
          <p className="muted">
            Post to your group chat when something happens. In Discord: channel settings → Integrations →
            Webhooks → New Webhook → Copy Webhook URL, then paste it here.
          </p>
          <label>
            Webhook URL
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://discord.com/api/webhooks/…"
              autoComplete="off"
              spellCheck="false"
              required
            />
          </label>
          <p className="muted small-text">Anyone with this link can post in your channel, so keep it private.</p>
          <button className="btn" disabled={busy}>Connect</button>
        </form>
      ) : (
        <>
          <p className="muted">
            Connected: <code>{state.maskedUrl}</code>
            {state.lastSentAt && ` · last message ${timeAgo(state.lastSentAt)}`}
          </p>
          {state.lastError && <div className="notice warn">Last problem: {state.lastError}</div>}
          <div className="switches">
            {KINDS.map(([k, label, hint]) => (
              <label key={k} className="switch">
                <input type="checkbox" checked={!!state.events[k]} onChange={() => toggle(k)} />
                <span>
                  {label}
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </div>
          <div className="row">
            <button type="button" className="btn small" onClick={test} disabled={busy}>Send test message</button>
            <button type="button" className="btn small secondary" onClick={disconnect} disabled={busy}>Disconnect</button>
          </div>
        </>
      )}
      {msg.text && <p className={msg.bad ? 'error' : 'muted'}>{msg.text}</p>}
    </div>
  );
}
