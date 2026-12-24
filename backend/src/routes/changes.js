const express = require('express');
const db = require('../db');
const github = require('../lib/github');
const cache = require('../lib/changesCache');
const { httpError } = require('../lib/errors');
const { userForRepo } = require('../lib/repoUser');
const { requireAuth } = require('../middleware/auth');
const { requireMember } = require('../middleware/project');

const router = express.Router();

const MAX_PATCH = 24000; // characters of changed lines kept per file; the rest is cut
const MAX_FILES = 150;
const MAX_TREE = 6000;
const ZERO = /^0+$/;
const STATUS = { added: 'A', removed: 'D', modified: 'M', changed: 'M', renamed: 'R', copied: 'A', unchanged: 'M' };

// Shapes GitHub's answer into what the screen needs. Only text: nothing here is ever treated as HTML.
function shape(files, commits) {
  const list = (files || []).slice(0, MAX_FILES).map((f) => {
    const patch = typeof f.patch === 'string' ? f.patch : null;
    return {
      path: String(f.filename),
      status: STATUS[f.status] || 'M',
      previousPath: f.previous_filename ? String(f.previous_filename) : null,
      additions: f.additions || 0,
      deletions: f.deletions || 0,
      patch: patch && patch.length > MAX_PATCH ? patch.slice(0, MAX_PATCH) : patch,
      patchCut: !!patch && patch.length > MAX_PATCH,
      // GitHub leaves the lines out for pictures, other binary files and very large changes.
      noPreview: !patch,
    };
  });
  return {
    files: list,
    totalFiles: (files || []).length,
    additions: list.reduce((n, f) => n + f.additions, 0),
    deletions: list.reduce((n, f) => n + f.deletions, 0),
    commits: (commits || []).slice(-30).reverse().map((c) => ({
      sha: String(c.sha).slice(0, 7),
      message: String((c.commit && c.commit.message) || '').split('\n')[0].slice(0, 200),
      author: (c.author && c.author.login) || (c.commit && c.commit.author && c.commit.author.name) || null,
    })),
  };
}

async function diffBetween(token, repo, base, head) {
  if (!base || ZERO.test(base)) {
    const c = await github.getCommit(token, repo, head);
    return shape(c.files, [c]);
  }
  const c = await github.compareCommits(token, repo, base, head);
  return { ...shape(c.files, c.commits), tooBig: (c.files || []).length >= 300 };
}

// Files I have edited on my own unmerged branches, to point out where a pull may clash.
async function myFiles(projectId, username) {
  const { rows } = await db.query(
    `SELECT DISTINCT path FROM file_touches
      WHERE project_id = $1 AND closed_at IS NULL AND lower(author_login) = lower($2)`,
    [projectId, username]
  );
  return new Set(rows.map((r) => r.path));
}

function withMine(data, mine) {
  return { ...data, files: data.files.map((f) => ({ ...f, mine: mine.has(f.path) })) };
}

async function answer(req, res, key, base, head) {
  const project = req.project;
  if (!project.repo_full_name) throw httpError(400, 'No repository connected');
  const mine = await myFiles(project.id, req.user.username);
  const hit = cache.getDiff(key);
  if (hit) return res.json(withMine(hit, mine));
  try {
    const user = await userForRepo(project, req.user);
    const data = await diffBetween(github.requireToken(user), project.repo_full_name, base, head);
    const out = { ...data, repoUrl: `https://github.com/${project.repo_full_name}`, head: String(head).slice(0, 7) };
    cache.putDiff(key, out);
    res.json(withMine(out, mine));
  } catch (err) {
    // GitHub cannot compare commits that were rewritten or deleted (a force push, for example).
    if (err instanceof github.GitHubError && (err.status === 404 || err.status === 422)) {
      return res.json({ unavailable: true, message: 'GitHub could not show these changes. The branch may have been rewritten.', files: [], commits: [] });
    }
    throw github.translateError(err);
  }
}

// What one push changed.
router.get('/:id/events/:eventId/changes', requireAuth, requireMember, async (req, res, next) => {
  try {
    const eventId = Number(req.params.eventId);
    if (!Number.isInteger(eventId) || eventId < 1) throw httpError(400, 'Invalid event id');
    const { rows: [e] } = await db.query(
      `SELECT type, payload_summary FROM github_events WHERE id = $1 AND project_id = $2`,
      [eventId, req.project.id]
    );
    if (!e || e.type !== 'push') throw httpError(404, 'Push not found');
    const s = e.payload_summary || {};
    if (!s.after) {
      return res.json({ unavailable: true, message: 'This push is older than the changes preview, so Cairn did not keep what it changed. Open it on GitHub instead.', files: [], commits: [] });
    }
    await answer(req, res, `${req.project.id}:e${eventId}`, s.before, s.after);
  } catch (err) {
    next(err);
  }
});

// Everything teammates pushed to the main branch since I last pressed "I have pulled".
router.get('/:id/changes/pending', requireAuth, requireMember, async (req, res, next) => {
  try {
    const pid = req.project.id;
    const branch = req.project.default_branch;
    if (!branch) return res.json({ files: [], commits: [] });
    const { rows: [m] } = await db.query(
      'SELECT last_seen_event_id FROM project_members WHERE project_id = $1 AND user_id = $2',
      [pid, req.user.id]
    );
    const seen = (m && m.last_seen_event_id) || 0;
    const { rows } = await db.query(
      `SELECT id, payload_summary FROM github_events
        WHERE project_id = $1 AND type = 'push' AND branch = $2 AND id > $3
          AND lower(COALESCE(actor_username, '')) <> lower($4)
        ORDER BY id ASC LIMIT 200`,
      [pid, branch, seen, req.user.username]
    );
    if (!rows.length) return res.json({ files: [], commits: [], none: true });
    const first = rows[0].payload_summary || {};
    const last = rows[rows.length - 1].payload_summary || {};
    if (!last.after) {
      return res.json({ unavailable: true, message: 'These pushes are older than the changes preview. Open them on GitHub instead.', files: [], commits: [] });
    }
    await answer(req, res, `${pid}:p${rows[0].id}-${rows[rows.length - 1].id}`, first.before, last.after);
  } catch (err) {
    next(err);
  }
});

// The folder structure of the main branch, marked with who changed what recently.
router.get('/:id/tree', requireAuth, requireMember, async (req, res, next) => {
  try {
    const project = req.project;
    if (!project.repo_full_name || !project.default_branch) throw httpError(400, 'No repository connected');
    let tree = cache.getTree(project.id);
    if (!tree) {
      try {
        const user = await userForRepo(project, req.user);
        const t = await github.getTree(github.requireToken(user), project.repo_full_name, project.default_branch);
        const all = (t.tree || []).filter((x) => x.type === 'blob' || x.type === 'tree');
        tree = {
          entries: all.slice(0, MAX_TREE).map((x) => ({ path: x.path, type: x.type === 'tree' ? 'dir' : 'file', size: x.size || null })),
          truncated: !!t.truncated || all.length > MAX_TREE,
        };
        cache.putTree(project.id, tree);
      } catch (err) {
        if (err instanceof github.GitHubError && (err.status === 404 || err.status === 409)) {
          return res.json({ entries: [], truncated: false, empty: true, branch: project.default_branch, recent: {}, mine: [] });
        }
        throw github.translateError(err);
      }
    }
    // Recent changes come from our own saved pushes, so this part costs no GitHub request.
    const { rows } = await db.query(
      `SELECT id, actor_username, created_at, payload_summary FROM github_events
        WHERE project_id = $1 AND type = 'push' AND branch = $2 AND created_at > now() - interval '14 days'
        ORDER BY id ASC LIMIT 300`,
      [project.id, project.default_branch]
    );
    const recent = {};
    for (const r of rows) {
      const files = (r.payload_summary && r.payload_summary.files) || [];
      for (const f of files) {
        if (f.s === 'D') delete recent[f.path];
        else recent[f.path] = { login: r.actor_username, at: r.created_at, eventId: r.id, status: f.s };
      }
    }
    const mine = [...(await myFiles(project.id, req.user.username))];
    res.json({ ...tree, branch: project.default_branch, repoUrl: `https://github.com/${project.repo_full_name}`, recent, mine });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
