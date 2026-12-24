import { useEffect, useRef, useState } from 'react';
import { API_URL } from './api.js';

// One live connection per project, shared by everything on the page (dashboard, board, banner).
// Browsers allow only a handful of open connections per site, so three separate ones per tab
// would soon run out when a few tabs are open.
const shared = new Map(); // projectId -> { source, users, listeners, connected, everConnected }

function open(projectId) {
  let s = shared.get(projectId);
  if (s) {
    s.users += 1;
    return s;
  }
  const source = new EventSource(`${API_URL}/projects/${projectId}/stream`, { withCredentials: true });
  s = { source, users: 1, listeners: new Set(), connected: false, everConnected: false };
  const tell = (type) => s.listeners.forEach((fn) => fn(type));
  source.addEventListener('ready', () => {
    const again = s.everConnected;
    s.everConnected = true;
    s.connected = true;
    tell(again ? 'reconnect' : 'ready'); // "reconnect": we may have missed things, so refetch
  });
  source.addEventListener('change', () => tell('change')); // GitHub activity
  source.addEventListener('tasks', () => tell('tasks')); // task board
  source.onerror = () => {
    s.connected = false;
    tell('offline');
  };
  shared.set(projectId, s);
  return s;
}

function release(projectId) {
  const s = shared.get(projectId);
  if (!s) return;
  s.users -= 1;
  if (s.users <= 0) {
    s.source.close();
    shared.delete(projectId);
  }
}

// onEvent(type) gets 'change', 'tasks' or 'reconnect'. Returns whether the connection is up.
export function useProjectEvents(projectId, onEvent) {
  const ref = useRef(onEvent);
  ref.current = onEvent;
  const [live, setLive] = useState(false);
  useEffect(() => {
    const s = open(projectId);
    setLive(s.connected);
    const fn = (type) => {
      if (type === 'ready' || type === 'reconnect') setLive(true);
      else if (type === 'offline') setLive(false);
      if (type !== 'ready' && type !== 'offline') ref.current(type);
    };
    s.listeners.add(fn);
    return () => {
      s.listeners.delete(fn);
      release(projectId);
    };
  }, [projectId]);
  return live;
}
