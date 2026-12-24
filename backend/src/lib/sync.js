const db = require('../db');
const github = require('./github');
const live = require('./live');
const { insertCommits, upsertPullRequests, inTransaction, loginFromEmail } = require('./ingest');

const HISTORY_DAYS = 90;

// Pulls recent history from GitHub so the dashboard is not empty on day one, and so
// activity missed while the server was asleep is filled in. Safe to run repeatedly.
// project: { id, repo_full_name, default_branch }. user: a row with a GitHub token.
async function syncProject(project, user) {
  const token = github.requireToken(user);
  const since = new Date(Date.now() - HISTORY_DAYS * 24 * 3600 * 1000).toISOString();

  let rawCommits;
  let rawPrs;
  try {
    [rawCommits, rawPrs] = await Promise.all([
      github.listCommits(token, project.repo_full_name, since),
      github.listPullRequests(token, project.repo_full_name),
    ]);
  } catch (err) {
    throw github.translateError(err);
  }

  const commits = rawCommits
    .filter((c) => c && c.sha)
    .map((c) => {
      const author = (c.commit && c.commit.author) || {};
      return {
        sha: c.sha,
        login: (c.author && c.author.login) || loginFromEmail(author.email),
        name: author.name,
        email: author.email,
        message: c.commit && c.commit.message,
        url: c.html_url,
        date: author.date,
      };
    });

  const prs = rawPrs
    .filter((p) => p && Number.isInteger(p.number))
    .map((p) => ({
      number: p.number,
      title: p.title,
      login: p.user && p.user.login,
      state: p.state === 'open' ? 'open' : p.merged_at ? 'merged' : 'closed',
      url: p.html_url,
      branch: p.head && p.head.ref,
      createdAt: p.created_at,
      mergedAt: p.merged_at,
      closedAt: p.closed_at,
      updatedAt: p.updated_at || p.created_at,
    }));

  await inTransaction(async (client) => {
    await insertCommits(client, project.id, commits, project.default_branch);
    await upsertPullRequests(client, project.id, prs);
    await client.query('UPDATE projects SET last_synced_at = now() WHERE id = $1', [project.id]);
  });

  live.publish(project.id);
  return { commits: commits.length, pullRequests: prs.length };
}

// For project creation and repo changes: the person should not wait for GitHub.
function syncInBackground(project, user) {
  syncProject(project, user).catch((err) => console.warn('Background sync failed:', err.message));
}

module.exports = { syncProject, syncInBackground };
