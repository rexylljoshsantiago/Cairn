const express = require('express');
const db = require('../db');
const { httpError } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const { requireMember } = require('../middleware/project');

const router = express.Router();

// Someone needs to pull when a teammate pushed to the default branch after the last time they
// pressed "I have pulled". Their own pushes never count, and pushes to other branches do not
// change what "git pull" brings into main.

router.get('/:id/pull-status', requireAuth, requireMember, async (req, res, next) => {
  try {
    const pid = req.project.id;
    const branch = req.project.default_branch;

    const { rows: [m] } = await db.query(
      'SELECT last_seen_event_id FROM project_members WHERE project_id = $1 AND user_id = $2',
      [pid, req.user.id]
    );
    let seen = m.last_seen_event_id;
    if (seen === null) {
      // First look: start from the newest entry so history is not announced as "new".
      const { rows: [x] } = await db.query(
        `UPDATE project_members
            SET last_seen_event_id = (SELECT COALESCE(max(id), 0) FROM github_events WHERE project_id = $1)
          WHERE project_id = $1 AND user_id = $2 AND last_seen_event_id IS NULL
        RETURNING last_seen_event_id`,
        [pid, req.user.id]
      );
      seen = x ? x.last_seen_event_id : 0;
    }

    const none = { needsPull: false, branch, commits: 0, pushes: 0, people: [], latestEventId: seen, latestAt: null };
    if (!branch) return res.json(none);

    const { rows } = await db.query(
      `SELECT actor_username AS login, count(*)::int AS pushes, COALESCE(sum(commit_count), 0)::int AS commits,
              max(created_at) AS last_at, max(id) AS last_id
         FROM github_events
        WHERE project_id = $1 AND type = 'push' AND branch = $2 AND id > $3
          AND lower(COALESCE(actor_username, '')) <> lower($4)
        GROUP BY actor_username
        ORDER BY max(id) DESC`,
      [pid, branch, seen, req.user.username]
    );
    if (!rows.length) return res.json(none);

    res.json({
      needsPull: true,
      branch,
      pushes: rows.reduce((s, r) => s + r.pushes, 0),
      commits: rows.reduce((s, r) => s + r.commits, 0),
      people: rows.map((r) => ({ login: r.login || 'Someone', pushes: r.pushes, commits: r.commits, lastAt: r.last_at })),
      latestEventId: Math.max(...rows.map((r) => r.last_id)),
      latestAt: rows[0].last_at,
    });
  } catch (err) {
    next(err);
  }
});

// "I have pulled": remember everything up to the entry the person was looking at.
// Pushes that arrived after the banner was drawn stay unseen.
router.post('/:id/seen', requireAuth, requireMember, async (req, res, next) => {
  try {
    const upTo = req.body && req.body.upTo;
    if (!Number.isInteger(upTo) || upTo < 0) throw httpError(400, 'Missing upTo');
    await db.query(
      `UPDATE project_members
          SET last_seen_event_id = GREATEST(
                COALESCE(last_seen_event_id, 0),
                LEAST($3::int, (SELECT COALESCE(max(id), 0) FROM github_events WHERE project_id = $1)))
        WHERE project_id = $1 AND user_id = $2`,
      [req.project.id, req.user.id, upTo]
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
