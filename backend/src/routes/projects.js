const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const github = require('../lib/github');
const { httpError } = require('../lib/errors');
const { syncInBackground } = require('../lib/sync');
const { userForRepo } = require('../lib/repoUser');
const { requireAuth } = require('../middleware/auth');
const { requireMember, requireOwner } = require('../middleware/project');

const router = express.Router();
router.use(requireAuth);

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const newInviteCode = () => crypto.randomBytes(6).toString('hex'); // 12 characters
const newWebhookSecret = () => crypto.randomBytes(24).toString('hex');

function cleanName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name.length >= 1 && name.length <= 100 ? name : null;
}

// Accepts "owner/repo" or a pasted GitHub URL. Returns { ok, value } (value is null when empty).
function cleanRepo(value) {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  const repo = value
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  // Reject "." and ".." parts so the name cannot change the GitHub API path.
  const valid = REPO_RE.test(repo) && repo.split('/').every((part) => !/^\.+$/.test(part));
  return valid ? { ok: true, value: repo } : { ok: false };
}

const BAD_REPO = 'Repository must look like "owner/repo"';

// ---------- GitHub helpers ----------

// Checks the repo exists, may be used, and finds out whether this person is an admin.
// Private repositories need the person to have allowed them first.
async function verifyRepo(user, fullName) {
  const token = github.requireToken(user);
  try {
    const repo = await github.getRepo(token, fullName);
    if (repo.private && !github.hasPrivateAccess(user)) {
      throw httpError(
        400,
        'This repository is private. Allow private repositories first, then try again.',
        'private_needs_access'
      );
    }
    return {
      isPrivate: !!repo.private,
      fullName: repo.full_name, // GitHub's exact spelling
      defaultBranch: repo.default_branch,
      isAdmin: !!(repo.permissions && repo.permissions.admin),
    };
  } catch (err) {
    throw github.translateError(err);
  }
}

const publicBaseUrl = () => (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');

function isPublicUrl(url) {
  try {
    const host = new URL(url).hostname;
    return !['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(host) && !host.endsWith('.local');
  } catch {
    return false;
  }
}

function webhookUrlFor(projectId) {
  const base = publicBaseUrl();
  return base ? `${base}/webhooks/github/${projectId}` : null;
}

const WEBHOOK_MESSAGES = {
  server_not_public:
    'This server is not on a public address yet, so GitHub cannot reach it. After you deploy and set PUBLIC_URL, press "Create webhook automatically".',
  not_admin:
    'You are not an admin of this repository, so GitHub will not let the app create the webhook. Add it by hand with the steps below, or ask the repo owner to.',
  github_error: 'GitHub would not create the webhook. Add it by hand with the steps below.',
};

// Tries to create the webhook. Never throws: a project is still useful without it.
async function tryCreateWebhook({ user, fullName, projectId, secret, isAdmin }) {
  const url = webhookUrlFor(projectId);
  if (!url || !isPublicUrl(url)) return { status: 'manual', reason: 'server_not_public' };
  if (!isAdmin) return { status: 'manual', reason: 'not_admin' };
  try {
    const hookId = await github.ensureWebhook(github.requireToken(user), fullName, url, secret);
    return { status: 'active', hookId };
  } catch (err) {
    console.error('Webhook creation failed:', err.message);
    return { status: 'manual', reason: 'github_error' };
  }
}

function describeWebhook(result) {
  if (result.status === 'active') {
    return { status: 'active', message: 'Webhook created. GitHub will now report pushes and pull requests.' };
  }
  return { status: 'manual', message: WEBHOOK_MESSAGES[result.reason] || WEBHOOK_MESSAGES.github_error };
}

// Best effort: a leftover hook on GitHub is harmless (it just fails to deliver).
async function removeWebhookQuietly(user, project) {
  if (!project.webhook_id || !project.repo_full_name) return;
  try {
    const token = github.tokenOf(user);
    if (token) await github.deleteWebhook(token, project.repo_full_name, project.webhook_id);
  } catch (err) {
    console.warn('Could not delete old webhook:', err.message);
  }
}

// ---------- Invite links (declared before /:id routes) ----------

// Preview a project from its invite code, so the join page can show its name.
router.get('/invite/:code', async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT p.id, p.name, p.is_private, u.username AS owner_username,
              (SELECT count(*) FROM project_members WHERE project_id = p.id)::int AS member_count,
              EXISTS (SELECT 1 FROM project_members
                       WHERE project_id = p.id AND user_id = $2) AS already_member
         FROM projects p
         JOIN users u ON u.id = p.owner_id
        WHERE p.invite_code = $1`,
      [req.params.code, req.user.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'This invite link is not valid' });
    const p = rows[0];
    res.json({
      id: p.id,
      name: p.name,
      ownerUsername: p.owner_username,
      isPrivate: p.is_private,
      memberCount: p.member_count,
      alreadyMember: p.already_member,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/join/:code', async (req, res, next) => {
  try {
    const found = await db.query(
      'SELECT id, owner_id, repo_full_name, is_private FROM projects WHERE invite_code = $1',
      [req.params.code]
    );
    if (!found.rows[0]) return res.status(404).json({ error: 'This invite link is not valid' });
    const project = found.rows[0];
    const projectId = project.id;

    // The board shows commit messages and file names. For a private repository that is only
    // for people GitHub says may see the repository, so an invite link alone is not enough.
    if (project.is_private) {
      const already = await db.query('SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2', [
        projectId,
        req.user.id,
      ]);
      if (!already.rows.length) {
        const owner = (await db.query('SELECT * FROM users WHERE id = $1', [project.owner_id])).rows[0];
        let allowed = false;
        try {
          const token = owner && github.hasGithubAccess(owner) ? github.tokenOf(owner) : null;
          if (!token) throw httpError(502, 'Cairn cannot check GitHub right now. Ask the project owner to sign in again.');
          allowed = await github.isCollaborator(token, project.repo_full_name, req.user.username);
        } catch (err) {
          throw err.status ? err : httpError(502, 'Cairn could not check GitHub access. Try again in a minute.');
        }
        if (!allowed) {
          return res.status(403).json({
            error: `This project uses a private repository. Ask the owner to add ${req.user.username} as a collaborator on GitHub first, then open the link again.`,
            code: 'not_collaborator',
          });
        }
      }
    }

    await db.query(
      `INSERT INTO project_members (project_id, user_id, role)
       VALUES ($1, $2, 'member')
       ON CONFLICT (project_id, user_id) DO NOTHING`,
      [projectId, req.user.id]
    );
    res.json({ id: projectId });
  } catch (err) {
    next(err);
  }
});

// ---------- Projects ----------

router.post('/', async (req, res, next) => {
  try {
    const name = cleanName(req.body.name);
    if (!name) return res.status(400).json({ error: 'Project name is required (max 100 characters)' });

    const cleaned = cleanRepo(req.body.repoFullName);
    if (!cleaned.ok) return res.status(400).json({ error: BAD_REPO });
    if (!cleaned.value) {
      return res.status(400).json({ error: 'A GitHub repository is required', code: 'repo_required' });
    }

    const repo = await verifyRepo(req.user, cleaned.value);
    const secret = newWebhookSecret();

    const client = await db.pool.connect();
    let projectId;
    try {
      await client.query('BEGIN');
      const created = await client.query(
        `INSERT INTO projects (name, owner_id, repo_full_name, default_branch, webhook_secret, invite_code, is_private)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [name, req.user.id, repo.fullName, repo.defaultBranch, secret, newInviteCode(), repo.isPrivate]
      );
      projectId = created.rows[0].id;
      await client.query(
        `INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, 'owner')`,
        [projectId, req.user.id]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    const hook = await tryCreateWebhook({
      user: req.user,
      fullName: repo.fullName,
      projectId,
      secret,
      isAdmin: repo.isAdmin,
    });
    if (hook.hookId) {
      await db.query('UPDATE projects SET webhook_id = $1 WHERE id = $2', [hook.hookId, projectId]);
    }
    // Fill the dashboard with past activity without making the person wait.
    syncInBackground(
      { id: projectId, repo_full_name: repo.fullName, default_branch: repo.defaultBranch },
      req.user
    );
    res.status(201).json({ id: projectId, webhook: describeWebhook(hook) });
  } catch (err) {
    next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT p.id, p.name, p.repo_full_name, p.is_private, pm.role,
              (SELECT count(*) FROM project_members WHERE project_id = p.id)::int AS member_count,
              (SELECT count(*) FROM github_events e
                WHERE pm.last_seen_event_id IS NOT NULL AND e.project_id = p.id AND e.type = 'push'
                  AND e.branch = p.default_branch AND e.id > pm.last_seen_event_id
                  AND lower(COALESCE(e.actor_username, '')) <> lower($2))::int AS pending_pushes
         FROM projects p
         JOIN project_members pm ON pm.project_id = p.id
        WHERE pm.user_id = $1
        ORDER BY p.created_at DESC`,
      [req.user.id, req.user.username]
    );
    res.json(
      rows.map((r) => ({
        needsPull: r.pending_pushes > 0,
        id: r.id,
        name: r.name,
        repoFullName: r.repo_full_name,
        isPrivate: r.is_private,
        role: r.role,
        memberCount: r.member_count,
      }))
    );
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireMember, async (req, res, next) => {
  try {
    const { rows: members } = await db.query(
      `SELECT u.id, u.username, u.avatar_url, pm.role
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
        WHERE pm.project_id = $1
        ORDER BY (pm.role = 'owner') DESC, u.username`,
      [req.project.id]
    );

    const p = req.project;
    const result = {
      id: p.id,
      name: p.name,
      repoFullName: p.repo_full_name,
      repoUrl: p.repo_full_name ? `https://github.com/${p.repo_full_name}` : null,
      defaultBranch: p.default_branch,
      isPrivate: p.is_private,
      role: req.role,
      webhook: {
        status: p.webhook_id ? 'active' : 'manual',
        lastDeliveryAt: p.webhook_last_delivery_at,
      },
      members: members.map((m) => ({
        id: m.id,
        username: m.username,
        avatarUrl: m.avatar_url,
        role: m.role,
      })),
    };
    // Secrets and setup details are only shown to the owner.
    if (req.role === 'owner') {
      const url = webhookUrlFor(p.id);
      result.inviteCode = p.invite_code;
      result.webhookSecret = p.webhook_secret;
      result.webhookUrl = url;
      result.serverIsPublic = !!url && isPublicUrl(url);
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireMember, requireOwner, async (req, res, next) => {
  try {
    const body = req.body || {};
    if (!('name' in body) && !('repoFullName' in body)) {
      return res.status(400).json({ error: 'Nothing to update' });
    }

    const sets = [];
    const values = [];
    const add = (column, value) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };

    if ('name' in body) {
      const name = cleanName(body.name);
      if (!name) return res.status(400).json({ error: 'Project name is required (max 100 characters)' });
      add('name', name);
    }

    let newRepo = null;
    if ('repoFullName' in body) {
      const cleaned = cleanRepo(body.repoFullName);
      if (!cleaned.ok) return res.status(400).json({ error: BAD_REPO });
      if (!cleaned.value) {
        return res.status(400).json({ error: 'A GitHub repository is required', code: 'repo_required' });
      }
      const current = req.project.repo_full_name;
      if (!current || current.toLowerCase() !== cleaned.value.toLowerCase()) {
        newRepo = await verifyRepo(req.user, cleaned.value);
        add('repo_full_name', newRepo.fullName);
        add('default_branch', newRepo.defaultBranch);
        add('is_private', newRepo.isPrivate);
        sets.push('webhook_id = NULL', 'webhook_last_delivery_at = NULL');
      }
    }

    if (sets.length) {
      values.push(req.project.id);
      await db.query(`UPDATE projects SET ${sets.join(', ')} WHERE id = $${values.length}`, values);
    }

    let webhook = null;
    if (newRepo) {
      // Activity from the old repository does not belong to the new one.
      await db.query('DELETE FROM task_refs WHERE project_id = $1', [req.project.id]);
      await db.query('DELETE FROM file_touches WHERE project_id = $1', [req.project.id]);
      require('../lib/changesCache').clearProject(req.project.id);
      await db.query('DELETE FROM conflict_alerts WHERE project_id = $1', [req.project.id]);
      await db.query('UPDATE project_members SET last_seen_event_id = NULL WHERE project_id = $1', [req.project.id]);
      await db.query('DELETE FROM commits WHERE project_id = $1', [req.project.id]);
      await db.query('DELETE FROM pull_requests WHERE project_id = $1', [req.project.id]);
      await db.query('DELETE FROM github_events WHERE project_id = $1', [req.project.id]);
      await db.query('UPDATE projects SET last_synced_at = NULL WHERE id = $1', [req.project.id]);
      syncInBackground(
        { id: req.project.id, repo_full_name: newRepo.fullName, default_branch: newRepo.defaultBranch },
        req.user
      );
      await removeWebhookQuietly(req.user, req.project); // the hook on the old repo
      const hook = await tryCreateWebhook({
        user: req.user,
        fullName: newRepo.fullName,
        projectId: req.project.id,
        secret: req.project.webhook_secret,
        isAdmin: newRepo.isAdmin,
      });
      if (hook.hookId) {
        await db.query('UPDATE projects SET webhook_id = $1 WHERE id = $2', [hook.hookId, req.project.id]);
      }
      webhook = describeWebhook(hook);
    }
    res.json({ ok: true, webhook });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireMember, requireOwner, async (req, res, next) => {
  try {
    await removeWebhookQuietly(req.user, req.project);
    await db.query('DELETE FROM projects WHERE id = $1', [req.project.id]);
    require('../lib/changesCache').clearProject(req.project.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// (Re)create the webhook, e.g. after deploying or after a failed first try.
router.post('/:id/webhook', requireMember, requireOwner, async (req, res, next) => {
  try {
    if (!req.project.repo_full_name) {
      return res.status(400).json({ error: 'Connect a repository first' });
    }
    const repo = await verifyRepo(req.user, req.project.repo_full_name);
    const hook = await tryCreateWebhook({
      user: req.user,
      fullName: repo.fullName,
      projectId: req.project.id,
      secret: req.project.webhook_secret,
      isAdmin: repo.isAdmin,
    });
    if (hook.hookId) {
      await db.query('UPDATE projects SET webhook_id = $1 WHERE id = $2', [hook.hookId, req.project.id]);
    }
    res.json({ webhook: describeWebhook(hook) });
  } catch (err) {
    next(err);
  }
});

// Old invite links stop working as soon as a new code is generated.
router.post('/:id/invite/regenerate', requireMember, requireOwner, async (req, res, next) => {
  try {
    const { rows } = await db.query(
      'UPDATE projects SET invite_code = $1 WHERE id = $2 RETURNING invite_code',
      [newInviteCode(), req.project.id]
    );
    res.json({ inviteCode: rows[0].invite_code });
  } catch (err) {
    next(err);
  }
});

// ---------- Collaborators ----------

// GitHub collaborators next to board members. GitHub only reveals the collaborator list to
// people with push access, so we try the requester first and then the project owner.
router.get('/:id/collaborators', requireMember, async (req, res, next) => {
  try {
    const repoName = req.project.repo_full_name;
    if (!repoName) return res.json({ available: false, reason: 'No repository is connected yet.' });

    const candidates = [req.user];
    if (req.project.owner_id !== req.user.id) {
      const owner = await db.query('SELECT * FROM users WHERE id = $1', [req.project.owner_id]);
      if (owner.rows[0]) candidates.push(owner.rows[0]);
    }

    let collaborators = null;
    let sawForbidden = false;
    for (const user of candidates) {
      const token = github.hasGithubAccess(user) ? github.tokenOf(user) : null;
      if (!token) continue;
      try {
        collaborators = await github.listCollaborators(token, repoName);
        break;
      } catch (err) {
        if (!(err instanceof github.GitHubError)) throw err;
        if (err.status === 403) sawForbidden = true;
      }
    }

    if (!collaborators) {
      return res.json({
        available: false,
        reason: sawForbidden
          ? 'GitHub only shows the collaborator list to people with push access to the repository.'
          : 'Sign in with GitHub again to see the collaborator list.',
      });
    }

    const { rows: members } = await db.query(
      `SELECT u.username FROM project_members pm JOIN users u ON u.id = pm.user_id
        WHERE pm.project_id = $1`,
      [req.project.id]
    );
    const onBoard = new Set(members.map((m) => m.username.toLowerCase()));
    const hasAccess = new Set(collaborators.map((c) => c.login.toLowerCase()));

    res.json({
      available: true,
      collaborators: collaborators.map((c) => ({ ...c, onBoard: onBoard.has(c.login.toLowerCase()) })),
      membersWithoutAccess: members.map((m) => m.username).filter((u) => !hasAccess.has(u.toLowerCase())),
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Members ----------

// The owner can remove anyone else; any other member can remove only themselves (leave).
router.delete('/:id/members/:userId', requireMember, async (req, res, next) => {
  try {
    const targetId = Number(req.params.userId);
    if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'Invalid user id' });

    if (targetId === req.project.owner_id) {
      return res.status(400).json({ error: 'The owner cannot leave. Delete the project instead.' });
    }
    const isSelf = targetId === req.user.id;
    if (!isSelf && req.role !== 'owner') {
      return res.status(403).json({ error: 'Only the project owner can remove other members' });
    }

    const { rowCount } = await db.query(
      'DELETE FROM project_members WHERE project_id = $1 AND user_id = $2',
      [req.project.id, targetId]
    );
    if (!rowCount) return res.status(404).json({ error: 'Member not found' });

    // Their tasks become unassigned.
    await db.query('UPDATE tasks SET assignee_id = NULL WHERE project_id = $1 AND assignee_id = $2', [
      req.project.id,
      targetId,
    ]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
