const express = require('express');
const db = require('../db');
const live = require('../lib/live');
const { syncProject } = require('../lib/sync');
const { userForRepo } = require('../lib/repoUser');
const { requireAuth } = require('../middleware/auth');
const { requireMember } = require('../middleware/project');

const router = express.Router();

const GRID_DAYS = 56; // 8 weeks of squares in the activity grid
const WINDOWS = [7, 30, 90]; // choices for the totals
const ACTIVE_DAYS = 3; // "active" = something in the last 3 days
const QUIET_DAYS = 7; // "quiet" = something in the last week

// Browsers send their time zone so "today" means the viewer's today.
function validTimeZone(tz) {
  if (typeof tz !== 'string' || !tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

async function usableTimeZone(tz) {
  const name = validTimeZone(tz);
  try {
    await db.query('SELECT now() AT TIME ZONE $1', [name]); // make sure Postgres knows it too
    return name;
  } catch {
    return 'UTC';
  }
}

function statusOf(lastActiveAt) {
  if (!lastActiveAt) return 'none';
  const days = (Date.now() - new Date(lastActiveAt).getTime()) / 86400000;
  if (days <= ACTIVE_DAYS) return 'active';
  if (days <= QUIET_DAYS) return 'quiet';
  return 'inactive';
}

// Everything the dashboard shows, in one call.
router.get('/:id/dashboard', requireAuth, requireMember, async (req, res, next) => {
  try {
    const pid = req.project.id;
    const days = WINDOWS.includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const tz = await usableTimeZone(req.query.tz);

    const { rows: [w] } = await db.query(
      `SELECT now() - make_interval(days => $1::int) AS since,
              (((now() AT TIME ZONE $2)::date - ($3::int - 1))::timestamp AT TIME ZONE $2) AS grid_start`,
      [days, tz, GRID_DAYS]
    );

    const [totals, commitStats, prStats, lastActive, daily, teamDaily, unmatched, dayLabels, members] =
      await Promise.all([
        db.query(
          `SELECT
             (SELECT count(*) FROM commits WHERE project_id = $1 AND committed_at >= $2)::int AS commits,
             (SELECT count(*) FROM github_events WHERE project_id = $1 AND type = 'push' AND created_at >= $2)::int AS pushes,
             (SELECT count(*) FROM pull_requests WHERE project_id = $1 AND created_at >= $2)::int AS prs_opened,
             (SELECT count(*) FROM pull_requests WHERE project_id = $1 AND merged_at >= $2)::int AS prs_merged,
             (SELECT count(*) FROM pull_requests WHERE project_id = $1 AND state = 'open')::int AS open_prs`,
          [pid, w.since]
        ),
        db.query(
          `SELECT lower(author_login) AS login, max(author_login) AS display, count(*)::int AS commits
             FROM commits
            WHERE project_id = $1 AND author_login IS NOT NULL AND committed_at >= $2
            GROUP BY 1`,
          [pid, w.since]
        ),
        db.query(
          `SELECT lower(author_login) AS login, max(author_login) AS display,
                  count(*) FILTER (WHERE created_at >= $2)::int AS opened,
                  count(*) FILTER (WHERE merged_at >= $2)::int AS merged
             FROM pull_requests
            WHERE project_id = $1 AND author_login IS NOT NULL
            GROUP BY 1`,
          [pid, w.since]
        ),
        db.query(
          `SELECT login, max(t) AS last_at FROM (
             SELECT lower(author_login) AS login, committed_at AS t FROM commits
              WHERE project_id = $1 AND author_login IS NOT NULL
             UNION ALL
             SELECT lower(author_login), merged_at FROM pull_requests
              WHERE project_id = $1 AND merged_at IS NOT NULL AND author_login IS NOT NULL
           ) x GROUP BY login`,
          [pid]
        ),
        // Activity per person per day = commits + pull requests they merged.
        db.query(
          `SELECT login, day, sum(n)::int AS n FROM (
             SELECT lower(author_login) AS login, (committed_at AT TIME ZONE $2)::date::text AS day, count(*) AS n
               FROM commits
              WHERE project_id = $1 AND author_login IS NOT NULL AND committed_at >= $3
              GROUP BY 1, 2
             UNION ALL
             SELECT lower(author_login), (merged_at AT TIME ZONE $2)::date::text, count(*)
               FROM pull_requests
              WHERE project_id = $1 AND author_login IS NOT NULL AND merged_at >= $3
              GROUP BY 1, 2
           ) x GROUP BY login, day`,
          [pid, tz, w.grid_start]
        ),
        // The whole team, including commits we could not match to a person.
        db.query(
          `SELECT day, sum(n)::int AS n FROM (
             SELECT (committed_at AT TIME ZONE $2)::date::text AS day, count(*) AS n
               FROM commits WHERE project_id = $1 AND committed_at >= $3 GROUP BY 1
             UNION ALL
             SELECT (merged_at AT TIME ZONE $2)::date::text, count(*)
               FROM pull_requests WHERE project_id = $1 AND merged_at >= $3 GROUP BY 1
           ) x GROUP BY day`,
          [pid, tz, w.grid_start]
        ),
        db.query(
          `SELECT count(*)::int AS n,
                  array_agg(DISTINCT author_name) FILTER (WHERE author_name IS NOT NULL) AS names
             FROM commits
            WHERE project_id = $1 AND author_login IS NULL AND committed_at >= $2`,
          [pid, w.since]
        ),
        db.query(
          `SELECT to_char(d, 'YYYY-MM-DD') AS day
             FROM generate_series(
                    ((now() AT TIME ZONE $1)::date - ($2::int - 1))::timestamp,
                    (now() AT TIME ZONE $1)::date::timestamp,
                    interval '1 day') d`,
          [tz, GRID_DAYS]
        ),
        db.query(
          `SELECT u.username, u.avatar_url, pm.role
             FROM project_members pm JOIN users u ON u.id = pm.user_id
            WHERE pm.project_id = $1`,
          [pid]
        ),
      ]);

    const labels = dayLabels.rows.map((r) => r.day);
    const cell = new Map(); // "login|day" -> count
    for (const r of daily.rows) cell.set(`${r.login}|${r.day}`, r.n);
    const teamCell = new Map(teamDaily.rows.map((r) => [r.day, r.n]));

    // Build the list of people: everyone on the board, plus anyone else who contributed.
    const people = new Map();
    for (const m of members.rows) {
      people.set(m.username.toLowerCase(), {
        login: m.username,
        avatarUrl: m.avatar_url || `https://github.com/${encodeURIComponent(m.username)}.png?size=48`,
        onBoard: true,
        role: m.role,
      });
    }
    const addContributor = (login, display) => {
      if (!people.has(login)) {
        people.set(login, {
          login: display,
          avatarUrl: `https://github.com/${encodeURIComponent(display)}.png?size=48`,
          onBoard: false,
          role: null,
        });
      }
    };
    for (const r of commitStats.rows) addContributor(r.login, r.display);
    for (const r of prStats.rows) addContributor(r.login, r.display);
    for (const key of new Set(daily.rows.map((r) => r.login))) addContributor(key, key);

    const commitsBy = new Map(commitStats.rows.map((r) => [r.login, r.commits]));
    const prsBy = new Map(prStats.rows.map((r) => [r.login, r]));
    const lastBy = new Map(lastActive.rows.map((r) => [r.login, r.last_at]));

    const list = [...people.entries()].map(([key, p]) => {
      const last = lastBy.get(key) || null;
      const pr = prsBy.get(key);
      return {
        ...p,
        commits: commitsBy.get(key) || 0,
        prsOpened: pr ? pr.opened : 0,
        prsMerged: pr ? pr.merged : 0,
        lastActiveAt: last,
        status: statusOf(last),
        daily: labels.map((d) => cell.get(`${key}|${d}`) || 0),
      };
    });
    // Board members first, then other contributors; busiest first within each group.
    list.sort(
      (a, b) =>
        Number(b.onBoard) - Number(a.onBoard) ||
        b.commits - a.commits ||
        a.login.toLowerCase().localeCompare(b.login.toLowerCase())
    );

    const t = totals.rows[0];
    res.json({
      days,
      tz,
      gridDays: GRID_DAYS,
      dayLabels: labels,
      lastSyncedAt: req.project.last_synced_at,
      totals: {
        commits: t.commits,
        pushes: t.pushes,
        prsOpened: t.prs_opened,
        prsMerged: t.prs_merged,
        openPrs: t.open_prs,
      },
      teamDaily: labels.map((d) => teamCell.get(d) || 0),
      people: list,
      unmatched: { commits: unmatched.rows[0].n, names: (unmatched.rows[0].names || []).slice(0, 5) },
    });
  } catch (err) {
    next(err);
  }
});

// The activity feed, newest first. Pass before=<id of the last one you have> for older ones.
router.get('/:id/events', requireAuth, requireMember, async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
    const before = parseInt(req.query.before, 10) || null;
    const { rows } = await db.query(
      `SELECT id, type, actor_username, branch, title, url, commit_count, payload_summary, created_at
         FROM github_events
        WHERE project_id = $1 AND ($2::int IS NULL OR id < $2::int)
        ORDER BY id DESC
        LIMIT $3`,
      [req.project.id, before, limit + 1]
    );
    res.json({
      hasMore: rows.length > limit,
      events: rows.slice(0, limit).map((r) => {
        const s = r.payload_summary || {};
        return {
          id: r.id,
          type: r.type,
          actor: r.actor_username,
          branch: r.branch,
          title: r.title,
          url: r.url,
          commitCount: r.commit_count,
          number: s.number || null,
          commits: Array.isArray(s.commits) ? s.commits.slice(-3).reverse() : [],
          createdAt: r.created_at,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

// Pull recent history from GitHub now. Any member can do it, but not too often.
router.post('/:id/sync', requireAuth, requireMember, async (req, res, next) => {
  try {
    if (!req.project.repo_full_name) return res.status(400).json({ error: 'Connect a repository first' });

    const raw = process.env.SYNC_COOLDOWN_SECONDS;
    const cooldown = raw === undefined || raw === '' ? 60 : Number(raw);
    const last = req.project.last_synced_at;
    if (last) {
      const wait = Math.ceil(cooldown - (Date.now() - new Date(last).getTime()) / 1000);
      if (wait > 0) {
        return res.status(429).json({
          error: `Synced a moment ago. Try again in ${wait} seconds.`,
          code: 'cooldown',
          retryAfter: wait,
        });
      }
    }
    res.json(await syncProject(req.project, await userForRepo(req.project, req.user)));
  } catch (err) {
    next(err);
  }
});

// Server-Sent Events: the browser keeps this open and refetches when told "change".
router.get('/:id/stream', requireAuth, requireMember, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // stop proxies from holding messages back
  });
  res.write('retry: 5000\n\n');
  res.write('event: ready\ndata: {}\n\n');

  const unsubscribe = live.subscribe(req.project.id, res);
  const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 25000); // keeps idle connections open
  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

module.exports = router;
