const db = require('../db');
const live = require('./live');
const tasks = require('./tasks');
const changesCache = require('./changesCache');
const conflicts = require('./conflicts');
const discord = require('./discord');

// Turns GitHub webhook payloads into rows: feed entries, commits, and pull request state.

// "12345+maria@users.noreply.github.com" or "maria@users.noreply.github.com" -> "maria"
const NOREPLY = /^(?:\d+\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/i;

// Postgres text cannot contain NUL characters, and we do not need huge messages.
const clean = (s, max = 2000) => (s == null ? null : String(s).replace(/\u0000/g, '').slice(0, max));
const firstLine = (s) => (clean(s, 5000) || '').split('\n')[0].slice(0, 200);

const loginFromEmail = (email) => {
  const m = NOREPLY.exec(email || '');
  return m ? m[1] : null;
};
// Git labels commits by e-mail, so we only know the GitHub account if GitHub told us
// (username) or the e-mail is the GitHub "noreply" address.
const loginFromAuthor = (a) => (a ? a.username || loginFromEmail(a.email) || null : null);

function toIso(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

// rows: [{ sha, login, name, email, message, url, date }]. Commits we already have are skipped.
async function insertCommits(client, projectId, rows, branch) {
  if (!rows.length) return;
  await client.query(
    `INSERT INTO commits (project_id, sha, author_login, author_name, author_email, message, url, committed_at, branch)
     SELECT $1::int, t.sha, t.login, t.name, t.email, t.message, t.url, t.committed_at, $9::text
       FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::timestamptz[])
            AS t(sha, login, name, email, message, url, committed_at)
     ON CONFLICT (project_id, sha) DO NOTHING`,
    [
      projectId,
      rows.map((r) => r.sha),
      rows.map((r) => clean(r.login, 100)),
      rows.map((r) => clean(r.name, 200)),
      rows.map((r) => clean(r.email, 200)),
      rows.map((r) => clean(r.message)),
      rows.map((r) => clean(r.url, 500)),
      rows.map((r) => toIso(r.date)),
      clean(branch, 200),
    ]
  );
}

// rows: [{ number, title, login, state, url, branch, createdAt, mergedAt, closedAt, updatedAt }]
// An older update never overwrites a newer one, so late or repeated deliveries are harmless.
async function upsertPullRequests(client, projectId, rows) {
  if (!rows.length) return;
  await client.query(
    `INSERT INTO pull_requests (project_id, number, title, author_login, state, url, branch, created_at, merged_at, closed_at, updated_at)
     SELECT $1::int, t.number, t.title, t.login, t.state, t.url, t.branch, t.created_at, t.merged_at, t.closed_at, t.updated_at
       FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
                   $8::timestamptz[], $9::timestamptz[], $10::timestamptz[], $11::timestamptz[])
            AS t(number, title, login, state, url, branch, created_at, merged_at, closed_at, updated_at)
     ON CONFLICT (project_id, number) DO UPDATE
        SET title = EXCLUDED.title, state = EXCLUDED.state, url = EXCLUDED.url, branch = EXCLUDED.branch,
            merged_at = EXCLUDED.merged_at, closed_at = EXCLUDED.closed_at, updated_at = EXCLUDED.updated_at
      WHERE pull_requests.updated_at <= EXCLUDED.updated_at`,
    [
      projectId,
      rows.map((r) => r.number),
      rows.map((r) => clean(r.title, 300)),
      rows.map((r) => clean(r.login, 100)),
      rows.map((r) => r.state),
      rows.map((r) => clean(r.url, 500)),
      rows.map((r) => clean(r.branch, 200)),
      rows.map((r) => toIso(r.createdAt)),
      rows.map((r) => (r.mergedAt ? toIso(r.mergedAt) : null)),
      rows.map((r) => (r.closedAt ? toIso(r.closedAt) : null)),
      rows.map((r) => toIso(r.updatedAt)),
    ]
  );
}

async function inTransaction(fn) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Adds a feed entry. Returns false if this exact delivery was already saved.
async function insertEvent(client, projectId, e, deliveryId) {
  const { rows } = await client.query(
    `INSERT INTO github_events (project_id, type, actor_username, branch, title, url, commit_count, payload_summary, delivery_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (project_id, delivery_id) WHERE delivery_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [
      projectId,
      e.type,
      clean(e.actor, 100),
      clean(e.branch, 200),
      clean(e.title, 300),
      clean(e.url, 500),
      e.commitCount || 0,
      JSON.stringify(e.summary || {}),
      clean(deliveryId, 100),
    ]
  );
  return rows.length > 0;
}

const validSha = (s) => (typeof s === 'string' && /^[0-9a-f]{7,64}$/i.test(s) ? s : null);

// Which files a push touched, from the webhook itself (free: no GitHub request).
// A later commit overrides an earlier one, so a file added and then edited stays "added".
function filesOf(commits) {
  const status = new Map();
  for (const c of commits) {
    for (const f of c.added || []) status.set(f, 'A');
    for (const f of c.modified || []) status.set(f, status.get(f) === 'A' ? 'A' : 'M');
    for (const f of c.removed || []) {
      if (status.get(f) === 'A') status.delete(f); // added then removed within the same push: nothing to show
      else status.set(f, 'D');
    }
  }
  return [...status].slice(0, 300).map(([path, s]) => ({ path: String(path).slice(0, 300), s }));
}

async function handlePush(project, p, deliveryId) {
  const projectId = project.id;
  const ref = String(p.ref || '');
  if (!ref.startsWith('refs/heads/')) return 'ignored'; // tags
  const branch = ref.slice('refs/heads/'.length);
  if (p.deleted) {
    // A deleted branch is finished work (usually merged), so its files stop counting as "in progress".
    await inTransaction((client) => conflicts.closeBranch(client, projectId, branch));
    return 'ignored';
  }

  const commits = (Array.isArray(p.commits) ? p.commits : []).filter((c) => c && c.id);
  if (!commits.length) return 'ignored'; // e.g. a new branch with nothing new on it

  // "distinct: false" marks commits that were already on another branch (merges, fast-forwards).
  const fresh = commits.filter((c) => c.distinct !== false);
  const count = fresh.length || commits.length;
  const head = p.head_commit || commits[commits.length - 1];

  let touched = 0;
  let moved = [];
  let overlaps = [];
  const isDefault = !!project.default_branch && branch === project.default_branch;
  const result = await inTransaction(async (client) => {
    touched = 0;
    moved = [];
    overlaps = [];
    const isNew = await insertEvent(
      client,
      projectId,
      {
        type: 'push',
        actor: (p.sender && p.sender.login) || (p.pusher && p.pusher.name),
        branch,
        title: firstLine(head && head.message),
        url: commits.length > 1 && p.compare ? p.compare : head && head.url,
        commitCount: count,
        summary: {
          forced: !!p.forced,
          before: validSha(p.before),
          after: validSha(p.after) || validSha(head && head.id),
          files: filesOf(commits),
          commits: commits.slice(-5).map((c) => ({
            sha: String(c.id).slice(0, 7),
            message: firstLine(c.message),
            author: loginFromAuthor(c.author) || (c.author && c.author.name) || null,
          })),
        },
      },
      deliveryId
    );
    if (!isNew) return 'duplicate';

    await insertCommits(
      client,
      projectId,
      commits.map((c) => ({
        sha: c.id,
        login: loginFromAuthor(c.author),
        name: c.author && c.author.name,
        email: c.author && c.author.email,
        message: c.message,
        url: c.url,
        date: c.timestamp,
      })),
      branch
    );

    // Which files changed on which branch, so two people editing the same file can be warned.
    overlaps = await conflicts.recordPush(client, projectId, {
      branch,
      isDefault,
      commits,
      fallbackLogin: p.sender && p.sender.login,
      loginOf: loginFromAuthor,
    });

    // "#12" in a commit message links the commit to task 12; a to-do card starts moving.
    for (const c of commits) {
      const numbers = await tasks.commitMentions(client, projectId, c.message);
      touched += await tasks.linkAndMove(client, projectId, numbers, { kind: 'commit', ref: c.id }, {
        to: 'in_progress',
        onlyForward: true,
        note: `Moved to In progress because of commit ${String(c.id).slice(0, 7)}`,
      }, moved);
    }
    return 'saved';
  });
  if (touched) live.publish(projectId, 'tasks');
  if (isDefault) changesCache.bustTree(projectId);

  // Messages to Discord go out after the data is safely saved, and only for new deliveries.
  if (result === 'saved') {
    if (isDefault) {
      discord.pushed(project, {
        actor: (p.sender && p.sender.login) || (p.pusher && p.pusher.name),
        branch,
        count,
        url: commits.length > 1 && p.compare ? p.compare : head && head.url,
        commits: commits.map((c) => ({ sha: c.id, message: firstLine(c.message) })),
      });
    }
    discord.tasksMoved(project, moved);
    for (const o of overlaps) discord.overlap(project, o);
  }
  return result;
}

async function handlePullRequest(project, p, deliveryId) {
  const projectId = project.id;
  const pr = p.pull_request;
  if (!pr || !Number.isInteger(pr.number)) return 'ignored';

  const merged = !!pr.merged || !!pr.merged_at;
  const state = pr.state === 'open' ? 'open' : merged ? 'merged' : 'closed';
  const sender = p.sender && p.sender.login;

  // Only these actions are worth a line in the feed; the rest just keep the state up to date.
  let feedType = null;
  let actor = sender;
  if (p.action === 'opened') {
    feedType = 'pr_opened';
    actor = (pr.user && pr.user.login) || sender;
  } else if (p.action === 'closed') {
    feedType = merged ? 'pr_merged' : 'pr_closed';
    actor = (merged && pr.merged_by && pr.merged_by.login) || sender;
  }

  let touched = 0;
  let moved = [];
  const result = await inTransaction(async (client) => {
    touched = 0;
    moved = [];
    await upsertPullRequests(client, projectId, [
      {
        number: pr.number,
        title: pr.title,
        login: pr.user && pr.user.login,
        state,
        url: pr.html_url,
        branch: pr.head && pr.head.ref,
        createdAt: pr.created_at,
        mergedAt: pr.merged_at,
        closedAt: pr.closed_at,
        updatedAt: pr.updated_at || new Date().toISOString(),
      },
    ]);

    // "#12" in the title or description links the pull request to task 12.
    const numbers = tasks.mentions(`${pr.title || ''}\n${pr.body || ''}`);
    const ref = { kind: 'pr', ref: pr.number };
    let move = null;
    if (p.action === 'opened' || p.action === 'reopened' || p.action === 'ready_for_review') {
      const draft = !!pr.draft;
      move = draft
        ? { to: 'in_progress', onlyForward: true, note: `Moved to In progress because draft pull request #${pr.number} was opened` }
        : { to: 'in_review', onlyForward: true, note: `Moved to In review because pull request #${pr.number} was opened` };
    } else if (p.action === 'closed' && merged) {
      move = { to: 'done', onlyForward: true, note: `Moved to Done because pull request #${pr.number} was merged` };
    } else if (p.action === 'closed') {
      move = { to: 'in_progress', from: ['in_review'], note: `Moved back to In progress because pull request #${pr.number} was closed without merging` };
    }
    if (!feedType) {
      // Reopened / ready for review only ever move a card forward, so repeating them is harmless.
      // Edits and pushes to the PR branch just keep the link.
      const forward = p.action === 'reopened' || p.action === 'ready_for_review';
      touched = await tasks.linkAndMove(client, projectId, numbers, ref, forward ? move : null, moved);
      return 'updated';
    }

    const isNew = await insertEvent(
      client,
      projectId,
      {
        type: feedType,
        actor,
        branch: pr.head && pr.head.ref,
        title: pr.title,
        url: pr.html_url,
        summary: { number: pr.number, base: pr.base && pr.base.ref },
      },
      deliveryId
    );
    if (!isNew) return 'duplicate'; // a re-sent delivery must not move cards again
    touched = await tasks.linkAndMove(client, projectId, numbers, ref, move, moved);
    // A merged branch is finished work: its files no longer count as work in progress.
    if (merged && pr.head && pr.head.ref) await conflicts.closeBranch(client, projectId, pr.head.ref);
    return 'saved';
  });
  if (touched) live.publish(projectId, 'tasks');

  if (result === 'saved') {
    discord.prEvent(project, {
      kind: feedType === 'pr_opened' ? 'opened' : feedType === 'pr_merged' ? 'merged' : 'closed',
      actor,
      number: pr.number,
      title: pr.title,
      url: pr.html_url,
    });
    discord.tasksMoved(project, moved);
  }
  return result;
}

// project: { id, repo_full_name }. Returns 'saved' | 'updated' | 'duplicate' | 'ignored'.
async function ingest(project, event, payload, deliveryId) {
  const repo = payload && payload.repository && payload.repository.full_name;
  // A leftover webhook on a repo the project no longer uses must not mix data in.
  if (!repo || !project.repo_full_name || repo.toLowerCase() !== project.repo_full_name.toLowerCase()) {
    return 'ignored';
  }

  let result = 'ignored';
  if (event === 'push') result = await handlePush(project, payload, deliveryId);
  else if (event === 'pull_request') result = await handlePullRequest(project, payload, deliveryId);

  if (result === 'saved' || result === 'updated') live.publish(project.id);
  return result;
}

module.exports = {
  ingest,
  insertCommits,
  upsertPullRequests,
  inTransaction,
  loginFromEmail,
};
