const db = require('../db');

// Early warning for overlapping work: two people changing the same file on different branches
// that have not been merged yet. GitHub's push webhook lists the files each commit changed.

const WINDOW_DAYS = 21; // an older, untouched branch is probably forgotten, not a live risk

// Files that change all the time and merge by themselves. Warning about them is just noise.
const NOISE = [
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock|Gemfile\.lock|poetry\.lock|Pipfile\.lock|Cargo\.lock|go\.sum)$/,
  /(^|\/)(node_modules|dist|build|out|coverage|__pycache__|\.next|\.gradle|bin\/Debug|obj)\//,
  /\.min\.(js|css)$/,
  /\.(map|log|DS_Store)$/,
];
const isNoise = (path) => NOISE.some((re) => re.test(path));

const sameLogin = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

// commits: GitHub's push commits, each with added / modified / removed file lists.
// Returns the overlaps that are new (not announced before): [{ people, branches, files }].
async function recordPush(client, projectId, { branch, isDefault, commits, fallbackLogin, loginOf }) {
  const shas = commits.map((c) => c.id);

  if (isDefault) {
    // These commits are on the main branch now: whatever branch carried them is merged in.
    if (shas.length) {
      await client.query(
        'UPDATE file_touches SET closed_at = now() WHERE project_id = $1 AND sha = ANY($2::text[]) AND closed_at IS NULL',
        [projectId, shas]
      );
    }
    return [];
  }

  const rows = [];
  for (const c of commits) {
    const login = loginOf(c.author) || fallbackLogin;
    if (!login) continue;
    const files = new Set([...(c.added || []), ...(c.modified || []), ...(c.removed || [])]);
    for (const path of files) {
      if (typeof path !== 'string' || !path || path.length > 500 || isNoise(path)) continue;
      rows.push({ path, login, sha: c.id, at: c.timestamp });
    }
  }
  if (!rows.length) return [];

  await client.query(
    `INSERT INTO file_touches (project_id, path, branch, author_login, sha, touched_at)
     SELECT $1::int, t.path, $2::text, t.login, t.sha, COALESCE(t.at, now())
       FROM unnest($3::text[], $4::text[], $5::text[], $6::timestamptz[]) AS t(path, login, sha, at)
     ON CONFLICT (project_id, sha, path) DO NOTHING`,
    [projectId, branch, rows.map((r) => r.path), rows.map((r) => r.login), rows.map((r) => r.sha), rows.map((r) => {
      const d = new Date(r.at);
      return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
    })]
  );

  // Who else has an open branch that changed one of these files?
  const paths = [...new Set(rows.map((r) => r.path))];
  const mine = new Set(rows.map((r) => r.login.toLowerCase()));
  const { rows: others } = await client.query(
    `SELECT path, branch, author_login
       FROM file_touches
      WHERE project_id = $1 AND path = ANY($2::text[]) AND closed_at IS NULL
        AND branch <> $3 AND touched_at > now() - ($4 || ' days')::interval
      GROUP BY path, branch, author_login`,
    [projectId, paths, branch, String(WINDOW_DAYS)]
  );

  // Group by the other branch, and announce each (file, branch pair) once.
  const found = new Map();
  for (const o of others) {
    if (mine.has(o.author_login.toLowerCase())) continue; // the same person on two branches is fine
    const me = rows.find((r) => r.path === o.path);
    if (!me) continue;
    const pair = [branch, o.branch].sort();
    const ins = await client.query(
      `INSERT INTO conflict_alerts (project_id, path, branch_a, branch_b) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING RETURNING 1`,
      [projectId, o.path, pair[0], pair[1]]
    );
    if (!ins.rows.length) continue;
    const key = o.branch + '|' + o.author_login.toLowerCase();
    if (!found.has(key)) found.set(key, { people: [me.login, o.author_login], branches: [branch, o.branch], files: [] });
    found.get(key).files.push(o.path);
  }
  return [...found.values()];
}

// A branch was merged or deleted: its files no longer count as work in progress.
async function closeBranch(client, projectId, branch) {
  if (!branch) return;
  await client.query(
    'UPDATE file_touches SET closed_at = now() WHERE project_id = $1 AND branch = $2 AND closed_at IS NULL',
    [projectId, branch]
  );
}

// Overlaps that exist right now, grouped by pair of branches.
async function activeConflicts(projectId, username) {
  const { rows } = await db.query(
    `WITH open AS (
       SELECT path, branch, author_login, max(touched_at) AS at
         FROM file_touches
        WHERE project_id = $1 AND closed_at IS NULL AND touched_at > now() - ($2 || ' days')::interval
        GROUP BY path, branch, author_login
     )
     SELECT a.path, a.branch AS branch_a, a.author_login AS login_a, b.branch AS branch_b, b.author_login AS login_b,
            GREATEST(a.at, b.at) AS at
       FROM open a JOIN open b
         ON a.path = b.path AND a.branch < b.branch AND lower(a.author_login) <> lower(b.author_login)
      ORDER BY GREATEST(a.at, b.at) DESC, a.path`,
    [projectId, String(WINDOW_DAYS)]
  );

  const groups = new Map();
  for (const r of rows) {
    const key = `${r.branch_a}|${r.login_a.toLowerCase()}|${r.branch_b}|${r.login_b.toLowerCase()}`;
    if (!groups.has(key)) {
      groups.set(key, {
        people: [{ login: r.login_a, branch: r.branch_a }, { login: r.login_b, branch: r.branch_b }],
        files: [],
        lastAt: r.at,
        involvesMe: sameLogin(r.login_a, username) || sameLogin(r.login_b, username),
      });
    }
    groups.get(key).files.push(r.path);
  }
  return [...groups.values()];
}

module.exports = { recordPush, closeBranch, activeConflicts, isNoise };
