const express = require('express');
const db = require('../db');
const live = require('../lib/live');
const { httpError } = require('../lib/errors');
const { STATUSES } = require('../lib/tasks');
const { inTransaction } = require('../lib/ingest');
const { requireAuth } = require('../middleware/auth');
const { requireMember } = require('../middleware/project');

const router = express.Router();

function cleanTitle(v) {
  const t = String(v == null ? '' : v).replace(/\u0000/g, '').trim();
  if (!t) throw httpError(400, 'Give the task a title');
  if (t.length > 200) throw httpError(400, 'The title is too long (200 characters at most)');
  return t;
}
function cleanDescription(v) {
  const d = String(v == null ? '' : v).replace(/\u0000/g, '').trim();
  if (d.length > 3000) throw httpError(400, 'The description is too long (3000 characters at most)');
  return d;
}
function cleanStatus(v) {
  if (!STATUSES.includes(v)) throw httpError(400, 'Unknown column');
  return v;
}
function taskId(req) {
  const n = Number(req.params.taskId);
  if (!Number.isInteger(n) || n < 1) throw httpError(400, 'Invalid task id');
  return n;
}
async function checkAssignee(client, projectId, assigneeId) {
  if (assigneeId == null || assigneeId === '') return null;
  const id = Number(assigneeId);
  if (!Number.isInteger(id) || id < 1) throw httpError(400, 'That person is not on this project');
  const { rows } = await client.query('SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2', [
    projectId,
    id,
  ]);
  if (!Number.isInteger(id) || !rows.length) throw httpError(400, 'That person is not on this project');
  return id;
}

const TASK_SELECT = `
  SELECT t.id, t.number, t.title, t.description, t.status, t.position, t.auto_note,
         t.assignee_id, u.username AS assignee_username, u.avatar_url AS assignee_avatar,
         t.created_at, t.updated_at,
         COALESCE((
           SELECT json_agg(x ORDER BY x.sort_at DESC) FROM (
             SELECT 'commit' AS kind, r.ref, left(coalesce(c.message, ''), 200) AS title, c.url, NULL AS state,
                    c.committed_at AS sort_at
               FROM task_refs r LEFT JOIN commits c ON c.project_id = r.project_id AND c.sha = r.ref
              WHERE r.task_id = t.id AND r.kind = 'commit'
             UNION ALL
             SELECT 'pr', r.ref, pr.title, pr.url, pr.state, pr.created_at
               FROM task_refs r LEFT JOIN pull_requests pr ON pr.project_id = r.project_id AND pr.number = (CASE WHEN r.kind = 'pr' THEN r.ref::int END)
              WHERE r.task_id = t.id AND r.kind = 'pr'
           ) x
         ), '[]'::json) AS links
    FROM tasks t
    LEFT JOIN users u ON u.id = t.assignee_id`;

function shape(r) {
  return {
    id: r.id,
    number: r.number,
    title: r.title,
    description: r.description || '',
    status: r.status,
    position: r.position,
    autoNote: r.auto_note,
    assignee: r.assignee_id ? { id: r.assignee_id, username: r.assignee_username, avatarUrl: r.assignee_avatar } : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    links: (r.links || []).map((l) => ({
      kind: l.kind,
      ref: l.kind === 'commit' ? String(l.ref).slice(0, 7) : Number(l.ref),
      title: (l.title || '').split('\n')[0],
      url: l.url,
      state: l.state,
    })),
  };
}

async function loadOne(client, projectId, id) {
  const { rows } = await client.query(`${TASK_SELECT} WHERE t.project_id = $1 AND t.id = $2`, [projectId, id]);
  return rows[0] ? shape(rows[0]) : null;
}

router.get('/:id/tasks', requireAuth, requireMember, async (req, res, next) => {
  try {
    const { rows } = await db.query(`${TASK_SELECT} WHERE t.project_id = $1 ORDER BY t.position, t.id`, [
      req.project.id,
    ]);
    res.json({ tasks: rows.map(shape) });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/tasks', requireAuth, requireMember, async (req, res, next) => {
  try {
    const title = cleanTitle(req.body.title);
    const description = cleanDescription(req.body.description);
    const status = req.body.status ? cleanStatus(req.body.status) : 'todo';
    const pid = req.project.id;

    const task = await inTransaction(async (client) => {
      const assignee = await checkAssignee(client, pid, req.body.assigneeId);
      const { rows: [p] } = await client.query(
        'UPDATE projects SET next_task_number = next_task_number + 1 WHERE id = $1 RETURNING next_task_number - 1 AS number',
        [pid]
      );
      const { rows: [row] } = await client.query(
        `INSERT INTO tasks (project_id, number, title, description, status, assignee_id, created_by, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7,
                 COALESCE((SELECT max(position) + 1 FROM tasks WHERE project_id = $1 AND status = $5), 0))
         RETURNING id`,
        [pid, p.number, title, description, status, assignee, req.user.id]
      );
      return loadOne(client, pid, row.id);
    });
    live.publish(pid, 'tasks');
    res.status(201).json({ task });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/tasks/:taskId', requireAuth, requireMember, async (req, res, next) => {
  try {
    const pid = req.project.id;
    const id = taskId(req);
    const task = await inTransaction(async (client) => {
      const sets = ['updated_at = now()'];
      const values = [];
      const add = (col, v) => {
        values.push(v);
        sets.push(`${col} = $${values.length}`);
      };
      if (req.body.title !== undefined) add('title', cleanTitle(req.body.title));
      if (req.body.description !== undefined) add('description', cleanDescription(req.body.description));
      if (req.body.assigneeId !== undefined) add('assignee_id', await checkAssignee(client, pid, req.body.assigneeId));
      values.push(pid, id);
      const r = await client.query(
        `UPDATE tasks SET ${sets.join(', ')} WHERE project_id = $${values.length - 1} AND id = $${values.length}`,
        values
      );
      if (!r.rowCount) throw httpError(404, 'Task not found');
      return loadOne(client, pid, id);
    });
    live.publish(pid, 'tasks');
    res.json({ task });
  } catch (err) {
    next(err);
  }
});

// Drag and drop: put the task in a column at a position (index counts from the top, 0-based).
router.post('/:id/tasks/:taskId/move', requireAuth, requireMember, async (req, res, next) => {
  try {
    const pid = req.project.id;
    const id = taskId(req);
    const status = cleanStatus(req.body.status);
    const index = Number.isInteger(req.body.index) ? Math.max(0, req.body.index) : Number.MAX_SAFE_INTEGER;

    await inTransaction(async (client) => {
      await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [pid]); // one move at a time
      const { rows: [t] } = await client.query('SELECT id FROM tasks WHERE project_id = $1 AND id = $2', [pid, id]);
      if (!t) throw httpError(404, 'Task not found');

      const { rows: column } = await client.query(
        'SELECT id FROM tasks WHERE project_id = $1 AND status = $2 AND id <> $3 ORDER BY position, id',
        [pid, status, id]
      );
      const ids = column.map((r) => r.id);
      ids.splice(Math.min(index, ids.length), 0, id);

      await client.query(
        `UPDATE tasks SET status = $3, auto_note = NULL, updated_at = now() WHERE project_id = $1 AND id = $2`,
        [pid, id, status]
      );
      await client.query(
        `UPDATE tasks SET position = x.pos - 1
           FROM unnest($2::int[]) WITH ORDINALITY AS x(id, pos)
          WHERE tasks.id = x.id AND tasks.project_id = $1`,
        [pid, ids]
      );
    });
    live.publish(pid, 'tasks');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/tasks/:taskId', requireAuth, requireMember, async (req, res, next) => {
  try {
    const r = await db.query('DELETE FROM tasks WHERE project_id = $1 AND id = $2', [req.project.id, taskId(req)]);
    if (!r.rowCount) throw httpError(404, 'Task not found');
    live.publish(req.project.id, 'tasks');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
