// Tells open browser tabs that something changed, so they can refetch.
// Messages carry no data on purpose: the browser asks the normal (login-protected) API
// for the details, so nothing private travels over this channel.

const listeners = new Map(); // projectId -> Set of open responses

function subscribe(projectId, res) {
  let set = listeners.get(projectId);
  if (!set) {
    set = new Set();
    listeners.set(projectId, set);
  }
  set.add(res);
  return () => {
    set.delete(res);
    if (set.size === 0) listeners.delete(projectId);
  };
}

function publish(projectId, type = 'change') {
  const set = listeners.get(projectId);
  if (!set) return;
  for (const res of set) res.write(`event: ${type}\ndata: {}\n\n`);
}

module.exports = { subscribe, publish };
