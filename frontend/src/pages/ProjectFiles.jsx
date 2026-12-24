import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api, timeAgo } from '../api.js';
import ChangeList from '../components/ChangeList.jsx';
import Icon from '../components/Icon.jsx';
import { useProjectEvents } from '../stream.js';

const LABEL = { A: 'new', M: 'edited', R: 'renamed' };

// Turns the flat list of paths into folders inside folders.
function build(entries) {
  const root = { name: '', path: '', dirs: new Map(), files: [] };
  const dir = (path) => {
    let node = root;
    let at = '';
    for (const part of path.split('/').filter(Boolean)) {
      at = at ? `${at}/${part}` : part;
      if (!node.dirs.has(part)) node.dirs.set(part, { name: part, path: at, dirs: new Map(), files: [] });
      node = node.dirs.get(part);
    }
    return node;
  };
  for (const e of entries) {
    if (e.type === 'dir') dir(e.path);
    else {
      const i = e.path.lastIndexOf('/');
      dir(i < 0 ? '' : e.path.slice(0, i)).files.push({ name: e.path.slice(i + 1), path: e.path, size: e.size });
    }
  }
  return root;
}

const blobUrl = (repoUrl, branch, path) =>
  `${repoUrl}/blob/${encodeURIComponent(branch)}/${path.split('/').map(encodeURIComponent).join('/')}`;

const size = (n) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export default function Files() {
  const { project } = useOutletContext();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [onlyRecent, setOnlyRecent] = useState(false);
  const [open, setOpen] = useState(null); // Set of open folder paths (null until the first load)
  const [peek, setPeek] = useState(null); // file whose latest change is showing

  const load = useCallback(async () => {
    try {
      const d = await api(`/projects/${project.id}/tree`);
      setData(d);
      setError('');
      // First time: open the folders that hold recent changes.
      setOpen((cur) => {
        if (cur) return cur;
        const s = new Set();
        for (const p of Object.keys(d.recent)) {
          const parts = p.split('/');
          for (let i = 1; i < parts.length; i++) s.add(parts.slice(0, i).join('/'));
        }
        return s;
      });
    } catch (err) {
      setError(err.message);
    }
  }, [project.id]);
  const ref = useRef(load);
  ref.current = load;
  const timer = useRef(null);
  useProjectEvents(project.id, (type) => {
    if (type !== 'change' && type !== 'reconnect') return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => ref.current(), 600);
  });
  useEffect(() => {
    load();
    return () => clearTimeout(timer.current);
  }, [load]);

  const tree = useMemo(() => (data ? build(data.entries) : null), [data]);
  const mine = useMemo(() => new Set(data ? data.mine : []), [data]);
  const recent = data ? data.recent : {};

  if (!project.repoFullName) return <p className="muted">Connect a repository first.</p>;
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Loading files…</p>;
  if (data.empty) return <div className="empty-state"><strong>No files yet</strong>Push a first commit to {project.repoFullName} and the folders will show up here.</div>;

  const toggle = (path) =>
    setOpen((cur) => {
      const s = new Set(cur);
      s.has(path) ? s.delete(path) : s.add(path);
      return s;
    });

  // How many recently changed files sit inside a folder.
  const changedIn = (node) => {
    let n = node.files.filter((f) => recent[f.path]).length;
    for (const d of node.dirs.values()) n += changedIn(d);
    return n;
  };

  function FileRow({ f, depth, showPath }) {
    const r = recent[f.path];
    return (
      <li>
        <div className="tree-row" style={{ paddingLeft: 10 + depth * 18 }}>
          <span className="tree-twisty" />
          <Icon name="file" size={16} />
          <a className="tree-name" href={blobUrl(data.repoUrl, data.branch, f.path)} target="_blank" rel="noreferrer">
            {showPath ? f.path : f.name}
          </a>
          {mine.has(f.path) && <span className="badge warn">you are editing</span>}
          {r && (
            <button type="button" className={`chip ${r.status}`} onClick={() => setPeek(peek === f.path ? null : f.path)} aria-expanded={peek === f.path}>
              {LABEL[r.status] || 'edited'} by {r.login || 'someone'} · {timeAgo(r.at)}
            </button>
          )}
          <span className="tree-size">{size(f.size)}</span>
        </div>
        {peek === f.path && r && (
          <div className="tree-peek" style={{ marginLeft: 10 + depth * 18 }}>
            <ChangeList path={`/projects/${project.id}/events/${r.eventId}/changes`} />
          </div>
        )}
      </li>
    );
  }

  function Dir({ node, depth }) {
    const dirs = [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name));
    const files = [...node.files].sort((a, b) => a.name.localeCompare(b.name));
    return (
      <>
        {dirs.map((d) => {
          const n = changedIn(d);
          if (onlyRecent && !n) return null;
          const isOpen = open.has(d.path) || (onlyRecent && n > 0);
          return (
            <li key={d.path}>
              <button type="button" className="tree-row dir" style={{ paddingLeft: 10 + depth * 18 }} onClick={() => toggle(d.path)} aria-expanded={isOpen}>
                <span className={`tree-twisty${isOpen ? ' open' : ''}`}><Icon name="chevron" size={14} /></span>
                <Icon name="folder" size={16} />
                <span className="tree-name">{d.name}</span>
                {n > 0 && <span className="badge ok">{n} changed</span>}
              </button>
              {isOpen && <ul className="tree"><Dir node={d} depth={depth + 1} /></ul>}
            </li>
          );
        })}
        {files.filter((f) => !onlyRecent || recent[f.path]).map((f) => <FileRow key={f.path} f={f} depth={depth} />)}
      </>
    );
  }

  const q = query.trim().toLowerCase();
  const found = q ? data.entries.filter((e) => e.type === 'file' && e.path.toLowerCase().includes(q) && (!onlyRecent || recent[e.path])).slice(0, 200) : null;
  const recentCount = Object.keys(recent).length;

  return (
    <>
      <p className="eyebrow" style={{ marginTop: 28 }}>Files</p>
      <h1 className="page-title">Project files</h1>
      <p className="page-lead">
        The folders on <code>{data.branch}</code>. Files changed in the last 14 days are marked, and tapping the mark shows what changed.
      </p>
      <div className="tree-tools">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a file, e.g. login" aria-label="Find a file" />
        <label className="switch tree-switch">
          <input type="checkbox" checked={onlyRecent} onChange={(e) => setOnlyRecent(e.target.checked)} />
          <span>Only recent changes{recentCount ? ` (${recentCount})` : ''}</span>
        </label>
      </div>
      <div className="panel tree-panel">
        {data.truncated && <p className="muted small-text">This repository is very large, so only the first files are listed.</p>}
        <ul className="tree root">
          {found ? (
            found.length ? found.map((e) => <FileRow key={e.path} f={{ name: e.path, path: e.path, size: e.size }} depth={0} showPath />) : <li className="muted">No file matches “{query}”.</li>
          ) : (
            <Dir node={tree} depth={0} />
          )}
        </ul>
        {!found && onlyRecent && recentCount === 0 && <p className="muted">Nothing changed on {data.branch} in the last 14 days.</p>}
      </div>
    </>
  );
}
