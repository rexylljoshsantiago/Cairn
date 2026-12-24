// Task board rules: #number links in commits and pull requests, and automatic card moves.

const STATUSES = ['todo', 'in_progress', 'in_review', 'done'];
const LABEL = { todo: 'To do', in_progress: 'In progress', in_review: 'In review', done: 'Done' };
const RANK = { todo: 0, in_progress: 1, in_review: 2, done: 3 };

// "#12" but not "abc#12" or "&#12;" (HTML entities, anchors in URLs).
const MENTION = /(?<![\w&/])#(\d{1,6})\b/g;

function mentions(text) {
  const found = new Set();
  if (!text) return [];
  for (const m of String(text).matchAll(MENTION)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 999999) found.add(n);
  }
  return [...found];
}

// GitHub writes "Merge pull request #4 from ..." and (for squash merges) "Title (#4)".
// Those #4 are pull request numbers, not tasks. Only the numbers GitHub added are skipped.
async function commitMentions(client, projectId, message) {
  const first = String(message || '').split('\n')[0];
  const all = new Set(mentions(message));
  const merge = /^Merge pull request #(\d+)/.exec(first);
  if (merge) all.delete(Number(merge[1]));
  const squash = /\(#(\d+)\)\s*$/.exec(first);
  if (squash) {
    const n = Number(squash[1]);
    const { rows } = await client.query('SELECT 1 FROM pull_requests WHERE project_id = $1 AND number = $2', [
      projectId,
      n,
    ]);
    if (rows.length) all.delete(n);
  }
  return [...all];
}

// Links one commit or PR to the tasks it mentions and moves those cards.
//   move: { to, onlyForward, from: [statuses allowed to move], note }
//   moved: optional array that receives { number, title, to } for every card that changed column
// Returns the number of tasks touched (linked or moved).
async function linkAndMove(client, projectId, numbers, ref, move, moved = []) {
  if (!numbers.length) return 0;
  const { rows: tasks } = await client.query(
    'SELECT id, number, title, status FROM tasks WHERE project_id = $1 AND number = ANY($2::int[]) FOR UPDATE',
    [projectId, numbers]
  );
  let touched = 0;
  for (const t of tasks) {
    const link = await client.query(
      `INSERT INTO task_refs (task_id, project_id, kind, ref) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [t.id, projectId, ref.kind, String(ref.ref)]
    );
    if (link.rowCount) touched++;

    if (!move || t.status === move.to) continue;
    if (move.onlyForward && RANK[t.status] >= RANK[move.to]) continue;
    if (move.from && !move.from.includes(t.status)) continue;
    await client.query(
      `UPDATE tasks
          SET status = $2, auto_note = $3, updated_at = now(),
              position = COALESCE((SELECT max(position) + 1 FROM tasks WHERE project_id = $4 AND status = $2), 0)
        WHERE id = $1`,
      [t.id, move.to, move.note, projectId]
    );
    moved.push({ number: t.number, title: t.title, to: move.to });
    touched++;
  }
  return touched;
}

module.exports = { STATUSES, LABEL, RANK, mentions, commitMentions, linkAndMove };
