const jwt = require('jsonwebtoken');
const db = require('../db');

const COOKIE_NAME = 'tb_session';

// Rejects the request unless it carries a valid login cookie.
async function requireAuth(req, res, next) {
  const token = req.cookies && req.cookies[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Not logged in' });

  try {
    const { userId } = jwt.verify(token, process.env.JWT_SECRET);
    const { rows } = await db.query(
      'SELECT id, github_id, username, avatar_url, github_token_enc, github_scopes FROM users WHERE id = $1',
      [userId]
    );
    if (!rows[0]) return res.status(401).json({ error: 'User no longer exists' });
    req.user = rows[0];
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
}

module.exports = { requireAuth, COOKIE_NAME };
