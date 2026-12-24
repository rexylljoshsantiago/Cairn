const db = require('../db');
const { encrypt, decrypt } = require('./crypto');

// Posts short messages to a Discord channel through a webhook URL the project owner pastes in.
// The URL works like a password (anyone with it can post), so it is stored encrypted.

const URL_RE = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d{5,25}\/[\w-]{20,200}$/;

// Tests may point this at a local fake. It is never set in real use.
const testPrefix = () => process.env.DISCORD_TEST_URL_PREFIX || null;

function isDiscordUrl(url) {
  if (typeof url !== 'string' || url.length > 400) return false;
  const prefix = testPrefix();
  if (prefix && url.startsWith(prefix)) return true;
  return URL_RE.test(url);
}

// Shown in the settings screen instead of the secret itself.
const maskUrl = (url) => `…/webhooks/${url.split('/').slice(-2)[0]}/••••${url.slice(-4)}`;

const KINDS = ['pushes', 'prs', 'tasks', 'conflicts'];
const DEFAULT_EVENTS = { pushes: true, prs: true, tasks: true, conflicts: true };

const COLORS = { push: 0xd4431b, merged: 0x7653c4, opened: 0x2c7a4b, closed: 0x6c6757, task: 0xa8700a, conflict: 0xc0392b, info: 0x3b6fd4 };

// Stops user text from turning into Discord formatting or links.
const esc = (s) => String(s == null ? '' : s).replace(/([\\*_~`|>\[\]()#@:])/g, '\\$1');
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

async function postOnce(url, payload) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

// Sends one message. Retries once if Discord says "slow down". Returns { ok, error }.
async function deliver(url, embed) {
  const payload = {
    username: 'Cairn',
    allowed_mentions: { parse: [] }, // commit text can never ping @everyone
    embeds: [{ ...embed, timestamp: new Date().toISOString() }],
  };
  try {
    let res = await postOnce(url, payload);
    if (res.status === 429) {
      let wait = 1;
      try {
        wait = Number((await res.json()).retry_after) || 1;
      } catch {
        /* use the default */
      }
      await new Promise((r) => setTimeout(r, Math.min(wait, 5) * 1000));
      res = await postOnce(url, payload);
    }
    if (res.ok) return { ok: true };
    if (res.status === 404 || res.status === 401) return { ok: false, error: 'Discord says this webhook no longer exists. Create a new one and paste it again.' };
    return { ok: false, error: `Discord answered with an error (${res.status}).` };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'Discord did not answer in time.' : 'Could not reach Discord.' };
  }
}

// One message at a time per project, a little apart, so bursts stay under Discord's limits.
const lanes = new Map();
function enqueue(projectId, job) {
  const prev = lanes.get(projectId) || Promise.resolve();
  let result;
  const run = prev
    .then(job)
    .then((r) => {
      result = r;
    })
    .catch((err) => console.warn('Discord notification failed:', err.message));
  const lane = run.then(() => new Promise((r) => setTimeout(r, process.env.DISCORD_TEST_URL_PREFIX ? 0 : 400)));
  lanes.set(projectId, lane);
  lane.then(() => lanes.get(projectId) === lane && lanes.delete(projectId));
  return run.then(() => result);
}

// Fire and forget: a Discord problem must never slow down or break a GitHub delivery.
// kind: 'pushes' | 'prs' | 'tasks' | 'conflicts' | 'test'
function notify(project, kind, embed) {
  const projectId = project.id;
  return enqueue(projectId, async () => {
    const { rows } = await db.query(
      'SELECT discord_webhook_enc, discord_events, repo_full_name FROM projects WHERE id = $1',
      [projectId]
    );
    const p = rows[0];
    if (!p || !p.discord_webhook_enc) return;
    if (kind !== 'test' && (p.discord_events || DEFAULT_EVENTS)[kind] === false) return;
    const url = decrypt(p.discord_webhook_enc);
    const result = await deliver(url, { ...embed, footer: { text: p.repo_full_name || 'Cairn' } });
    await db.query(
      result.ok
        ? 'UPDATE projects SET discord_last_error = NULL, discord_last_sent_at = now() WHERE id = $1'
        : 'UPDATE projects SET discord_last_error = $2 WHERE id = $1',
      result.ok ? [projectId] : [projectId, result.error]
    );
    return result;
  });
}

// ---------- The messages ----------

const pushed = (project, { actor, branch, commits, count, url }) =>
  notify(project, 'pushes', {
    title: `${esc(actor || 'Someone')} pushed ${count} ${count === 1 ? 'commit' : 'commits'} to ${esc(branch)}`,
    url: url || undefined,
    color: COLORS.push,
    description:
      commits
        .slice(-5)
        .map((c) => `\`${String(c.sha).slice(0, 7)}\` ${esc(cut(c.message || '', 90))}`)
        .join('\n') + '\n\nTime to pull.',
  });

const prEvent = (project, { kind, actor, number, title, url }) =>
  notify(project, 'prs', {
    title: `${esc(actor || 'Someone')} ${kind} pull request #${number}`,
    description: esc(cut(title || '', 200)),
    url: url || undefined,
    color: kind === 'merged' ? COLORS.merged : kind === 'opened' ? COLORS.opened : COLORS.closed,
  });

const STATUS_LABEL = { todo: 'To do', in_progress: 'In progress', in_review: 'In review', done: 'Done' };
const tasksMoved = (project, moved) => {
  if (!moved.length) return;
  return notify(project, 'tasks', {
    title: moved.length === 1 ? 'A card moved by itself' : `${moved.length} cards moved by themselves`,
    description: moved
      .slice(0, 8)
      .map((m) => `**#${m.number}** ${esc(cut(m.title, 70))} → **${STATUS_LABEL[m.to] || m.to}**`)
      .join('\n'),
    color: COLORS.task,
  });
};

const overlap = (project, { people, branches, files }) =>
  notify(project, 'conflicts', {
    title: `Heads up: ${esc(people[0])} and ${esc(people[1])} are changing the same files`,
    description:
      `${files.slice(0, 6).map((f) => `\`${f.replace(/`/g, '')}\``).join('\n')}` +
      (files.length > 6 ? `\n…and ${files.length - 6} more` : '') +
      `\n\nBranches: \`${branches[0].replace(/`/g, '')}\` and \`${branches[1].replace(/`/g, '')}\`. Talk before merging.`,
    color: COLORS.conflict,
  });

const test = (project) =>
  notify(project, 'test', {
    title: 'Cairn is connected',
    description: 'You will see pushes, pull requests and overlapping work here.',
    color: COLORS.info,
  });

// ---------- Saving the URL ----------

const store = (url) => encrypt(url);
const read = (enc) => (enc ? decrypt(enc) : null);

function cleanEvents(input, current = DEFAULT_EVENTS) {
  const out = { ...DEFAULT_EVENTS, ...current };
  if (input && typeof input === 'object') {
    for (const k of KINDS) if (typeof input[k] === 'boolean') out[k] = input[k];
  }
  return out;
}

module.exports = { isDiscordUrl, maskUrl, store, read, cleanEvents, notify, pushed, prEvent, tasksMoved, overlap, test, esc, KINDS, DEFAULT_EVENTS };
