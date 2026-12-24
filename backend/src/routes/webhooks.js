const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const { ingest } = require('../lib/ingest');

const router = express.Router();

// GitHub calls this URL. It is public, so every request must carry a valid signature:
// an HMAC-SHA256 of the raw body, made with this project's secret.
// express.raw keeps the body exactly as sent, which the signature check needs.
router.post('/github/:projectId', express.raw({ type: '*/*', limit: '5mb' }), async (req, res, next) => {
  try {
    const projectId = Number(req.params.projectId);
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

    const { rows } = Number.isInteger(projectId)
      ? await db.query('SELECT id, webhook_secret, repo_full_name, default_branch FROM projects WHERE id = $1', [projectId])
      : { rows: [] };

    // Same answer for "no such project" and "bad signature" so ids cannot be probed.
    const signature = req.get('X-Hub-Signature-256') || '';
    const expected = rows[0]
      ? 'sha256=' + crypto.createHmac('sha256', rows[0].webhook_secret).update(body).digest('hex')
      : null;
    const a = Buffer.from(signature);
    const b = Buffer.from(expected || '');
    if (!expected || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Invalid signature' });
    }

    await db.query('UPDATE projects SET webhook_last_delivery_at = now() WHERE id = $1', [projectId]);

    const event = req.get('X-GitHub-Event');
    if (event === 'ping') return res.json({ ok: true, event });

    let payload;
    try {
      payload = JSON.parse(body.toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'Body is not valid JSON' });
    }

    const result = await ingest(rows[0], event, payload, req.get('X-GitHub-Delivery'));
    res.json({ ok: true, event, result });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
