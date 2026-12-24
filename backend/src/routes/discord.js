const express = require('express');
const db = require('../db');
const discord = require('../lib/discord');
const { httpError } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const { requireMember, requireOwner } = require('../middleware/project');

const router = express.Router();

const describe = (p) => ({
  connected: !!p.discord_webhook_enc,
  maskedUrl: p.discord_webhook_enc ? discord.maskUrl(discord.read(p.discord_webhook_enc)) : null,
  events: { ...discord.DEFAULT_EVENTS, ...(p.discord_events || {}) },
  lastError: p.discord_last_error,
  lastSentAt: p.discord_last_sent_at,
});

router.get('/:id/discord', requireAuth, requireMember, requireOwner, (req, res) => {
  res.json(describe(req.project));
});

// Body: { url?: string | null, events?: { pushes, prs, tasks, conflicts } }
// url: a new Discord webhook URL, or null to disconnect. Leave it out to keep the current one.
router.put('/:id/discord', requireAuth, requireMember, requireOwner, async (req, res, next) => {
  try {
    const body = req.body || {};
    const sets = [];
    const values = [];
    const add = (col, v) => {
      values.push(v);
      sets.push(`${col} = $${values.length}`);
    };

    if ('url' in body) {
      if (body.url === null || body.url === '') {
        add('discord_webhook_enc', null);
        sets.push('discord_last_error = NULL');
      } else {
        const url = String(body.url).trim();
        if (!discord.isDiscordUrl(url)) {
          throw httpError(400, 'That does not look like a Discord webhook URL. It starts with https://discord.com/api/webhooks/', 'bad_discord_url');
        }
        add('discord_webhook_enc', discord.store(url));
        sets.push('discord_last_error = NULL');
      }
    }
    if ('events' in body) {
      add('discord_events', JSON.stringify(discord.cleanEvents(body.events, req.project.discord_events)));
    }
    if (!sets.length) throw httpError(400, 'Nothing to update');

    values.push(req.project.id);
    const { rows } = await db.query(`UPDATE projects SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`, values);
    res.json(describe(rows[0]));
  } catch (err) {
    next(err);
  }
});

// Sends a hello message, and waits for Discord's answer so the owner sees whether it worked.
router.post('/:id/discord/test', requireAuth, requireMember, requireOwner, async (req, res, next) => {
  try {
    if (!req.project.discord_webhook_enc) throw httpError(400, 'Paste a Discord webhook URL first.');
    const result = await discord.test(req.project);
    const { rows } = await db.query('SELECT * FROM projects WHERE id = $1', [req.project.id]);
    res.json({ ok: !!(result && result.ok), ...describe(rows[0]) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
