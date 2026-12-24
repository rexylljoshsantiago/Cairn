// Small in-memory caches for the "what changed" screens. Nothing here is saved to the database.
const MAX = 200;
const diffs = new Map(); // key -> { at, data }. A push never changes, so its diff can be kept for a while.
const trees = new Map(); // projectId -> { at, data }

function remember(map, key, data) {
  if (map.size >= MAX) map.delete(map.keys().next().value);
  map.set(key, { at: Date.now(), data });
}

const getDiff = (key, ttlMs = 10 * 60 * 1000) => {
  const hit = diffs.get(key);
  return hit && Date.now() - hit.at < ttlMs ? hit.data : null;
};
const putDiff = (key, data) => remember(diffs, key, data);

const getTree = (projectId, ttlMs = 30 * 1000) => {
  const hit = trees.get(projectId);
  return hit && Date.now() - hit.at < ttlMs ? hit.data : null;
};
const putTree = (projectId, data) => remember(trees, projectId, data);
const bustTree = (projectId) => trees.delete(projectId);
const clearProject = (projectId) => {
  trees.delete(projectId);
  for (const k of [...diffs.keys()]) if (k.startsWith(`${projectId}:`)) diffs.delete(k);
};

module.exports = { getDiff, putDiff, getTree, putTree, bustTree, clearProject };
