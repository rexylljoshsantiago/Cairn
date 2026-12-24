const { httpError } = require('./errors');
const { decrypt } = require('./crypto');

const EVENTS = ['push', 'pull_request'];

// A broader scope also satisfies a narrower one.
const REQUIRED_SCOPES = {
  public_repo: ['public_repo', 'repo'],
  'write:repo_hook': ['write:repo_hook', 'admin:repo_hook'],
};

class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const apiBase = () => process.env.GITHUB_API_URL || 'https://api.github.com';

// "owner/repo" -> "owner/repo" with each part URL-safe.
const repoPath = (fullName) => fullName.split('/').map(encodeURIComponent).join('/');

async function gh(token, path, { method = 'GET', body } = {}) {
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'cairn-app',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* no JSON body */
  }
  if (!res.ok) {
    throw new GitHubError(res.status, (data && data.message) || `GitHub returned ${res.status}`);
  }
  return data;
}

// ---------- Tokens and permissions ----------

function tokenOf(user) {
  return user && user.github_token_enc ? decrypt(user.github_token_enc) : null;
}

function hasGithubAccess(user) {
  if (!user || !tokenOf(user) || !user.github_scopes) return false;
  const granted = user.github_scopes.split(',').map((s) => s.trim());
  return Object.values(REQUIRED_SCOPES).every((accepted) => accepted.some((s) => granted.includes(s)));
}

// Private repositories need GitHub's "repo" scope. It is all-or-nothing (it reaches every private
// repository the person can see), so it is only requested when they ask for it.
function hasPrivateAccess(user) {
  if (!user || !tokenOf(user) || !user.github_scopes) return false;
  return user.github_scopes.split(',').map((s) => s.trim()).includes('repo');
}

// Returns the person's GitHub token, or tells them to sign in again.
function requireToken(user) {
  if (!hasGithubAccess(user)) {
    throw httpError(409, 'Sign in with GitHub again to allow repository access.', 'reauth');
  }
  return tokenOf(user);
}

// Turns a GitHub failure into a message we can show.
function translateError(err) {
  if (!(err instanceof GitHubError)) return err;
  if (err.status === 401) {
    return httpError(409, 'GitHub no longer accepts your login. Sign in with GitHub again.', 'reauth');
  }
  if (err.status === 404) {
    return httpError(
      404,
      'Repository not found. Check the name. If it is private, allow private repositories first.',
      'repo_not_found'
    );
  }
  if (err.status === 403) {
    return httpError(403, `GitHub refused the request: ${err.message}`, 'github_forbidden');
  }
  return httpError(502, `GitHub error: ${err.message}`, 'github_error');
}

// ---------- Repositories ----------

const getRepo = (token, fullName) => gh(token, `/repos/${repoPath(fullName)}`);

// Repositories to pick from. Private ones are only listed when the person allowed them.
async function listRepos(token, { includePrivate = false } = {}) {
  const visibility = includePrivate ? 'all' : 'public';
  const data = await gh(
    token,
    `/user/repos?visibility=${visibility}&affiliation=owner,collaborator,organization_member&sort=pushed&per_page=100`
  );
  return data.map((r) => ({
    fullName: r.full_name,
    canAdmin: !!(r.permissions && r.permissions.admin),
    isPrivate: !!r.private,
  }));
}

// Does this GitHub user have access to the repository? (Asked with the owner's token.)
async function isCollaborator(token, fullName, username) {
  try {
    await gh(token, `/repos/${repoPath(fullName)}/collaborators/${encodeURIComponent(username)}`);
    return true; // 204
  } catch (err) {
    if (err instanceof GitHubError && err.status === 404) return false;
    throw err;
  }
}

// Only works for people with push access to the repo (a GitHub rule).
async function listCollaborators(token, fullName) {
  const out = [];
  for (let page = 1; page <= 5; page++) {
    const data = await gh(token, `/repos/${repoPath(fullName)}/collaborators?per_page=100&page=${page}`);
    for (const c of data) {
      out.push({
        login: c.login,
        avatarUrl: c.avatar_url,
        role: c.role_name || (c.permissions && c.permissions.admin ? 'admin' : c.permissions && c.permissions.push ? 'write' : 'read'),
      });
    }
    if (data.length < 100) break;
  }
  return out;
}

// ---------- History (used to fill the dashboard with past activity) ----------

// Commits on the default branch since a date, newest first. Raw GitHub objects.
async function listCommits(token, fullName, sinceIso, maxPages = 5) {
  const out = [];
  try {
    for (let page = 1; page <= maxPages; page++) {
      const data = await gh(
        token,
        `/repos/${repoPath(fullName)}/commits?per_page=100&page=${page}&since=${encodeURIComponent(sinceIso)}`
      );
      out.push(...data);
      if (data.length < 100) break;
    }
  } catch (err) {
    if (err instanceof GitHubError && err.status === 409) return []; // empty repository
    throw err;
  }
  return out;
}

// The most recently updated pull requests, open or not. Raw GitHub objects.
async function listPullRequests(token, fullName, maxPages = 3) {
  const out = [];
  for (let page = 1; page <= maxPages; page++) {
    const data = await gh(
      token,
      `/repos/${repoPath(fullName)}/pulls?state=all&sort=updated&direction=desc&per_page=100&page=${page}`
    );
    out.push(...data);
    if (data.length < 100) break;
  }
  return out;
}

// ---------- Webhooks ----------

// Creates the hook, or updates it if one with the same URL already exists.
// Needs admin access to the repo. Returns GitHub's hook id.
// ---------- Looking at changes and files ----------

// The changed files (with line counts and the changed lines) between two commits.
const compareCommits = (token, fullName, base, head) =>
  gh(token, `/repos/${repoPath(fullName)}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?per_page=100`);

// One commit with its files (used when there is no "before", e.g. the first push to a branch).
const getCommit = (token, fullName, sha) => gh(token, `/repos/${repoPath(fullName)}/commits/${encodeURIComponent(sha)}`);

// Every file and folder on a branch.
const getTree = (token, fullName, ref) =>
  gh(token, `/repos/${repoPath(fullName)}/git/trees/${encodeURIComponent(ref)}?recursive=1`);

async function ensureWebhook(token, fullName, url, secret) {
  const config = { url, content_type: 'json', secret, insecure_ssl: '0' };
  const hooks = await gh(token, `/repos/${repoPath(fullName)}/hooks?per_page=100`);
  const existing = hooks.find((h) => h.config && h.config.url === url);
  if (existing) {
    const updated = await gh(token, `/repos/${repoPath(fullName)}/hooks/${existing.id}`, {
      method: 'PATCH',
      body: { active: true, events: EVENTS, config },
    });
    return updated.id;
  }
  const created = await gh(token, `/repos/${repoPath(fullName)}/hooks`, {
    method: 'POST',
    body: { name: 'web', active: true, events: EVENTS, config },
  });
  return created.id;
}

const deleteWebhook = (token, fullName, hookId) =>
  gh(token, `/repos/${repoPath(fullName)}/hooks/${Number(hookId)}`, { method: 'DELETE' });

module.exports = {
  GitHubError,
  tokenOf,
  hasGithubAccess,
  hasPrivateAccess,
  requireToken,
  translateError,
  getRepo,
  listRepos,
  isCollaborator,
  listCollaborators,
  listCommits,
  listPullRequests,
  compareCommits,
  getCommit,
  getTree,
  ensureWebhook,
  deleteWebhook,
};
