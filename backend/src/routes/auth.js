const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { encrypt } = require('../lib/crypto');
const { hasGithubAccess, hasPrivateAccess } = require('../lib/github');
const { requireAuth, COOKIE_NAME } = require('../middleware/auth');

const router = express.Router();
const STATE_COOKIE = 'tb_oauth_state';
const isProd = process.env.NODE_ENV === 'production';

// Read the URLs on each request so they can be pointed elsewhere (used by the tests).
const oauthBase = () => process.env.GITHUB_OAUTH_URL || 'https://github.com';
const apiBase = () => process.env.GITHUB_API_URL || 'https://api.github.com';

// What we ask GitHub for:
//   read:user        your name and avatar
//   public_repo      read public repos and list their collaborators
//   write:repo_hook  create the webhook that reports pushes and pull requests
//   repo             (only when asked for) private repositories. GitHub has no smaller option.
const SCOPES = 'read:user public_repo write:repo_hook';
const SCOPES_PRIVATE = 'read:user repo write:repo_hook';
const NEXT_COOKIE = 'tb_next';

// Only same-site paths are allowed, so the login cannot be used to bounce people elsewhere.
const safeNext = (v) => (typeof v === 'string' && /^\/(?!\/)[\w\-./?=&#%]*$/.test(v) && v.length < 200 ? v : null);

// Step 1: send the user to GitHub to approve the login.
router.get('/github', (req, res) => {
  const state = crypto.randomBytes(16).toString('hex'); // protects against CSRF
  res.cookie(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 10 * 60 * 1000,
  });

  const next = safeNext(req.query.next);
  if (next) {
    res.cookie(NEXT_COOKIE, next, { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 10 * 60 * 1000 });
  }

  const params = new URLSearchParams({
    client_id: process.env.GITHUB_CLIENT_ID,
    redirect_uri: process.env.GITHUB_CALLBACK_URL,
    scope: req.query.private === '1' ? SCOPES_PRIVATE : SCOPES,
    state,
  });
  res.redirect(`${oauthBase()}/login/oauth/authorize?${params}`);
});

// Step 2: GitHub sends the user back here with a one-time code.
router.get('/github/callback', async (req, res) => {
  const { code, state } = req.query;
  const savedState = req.cookies[STATE_COOKIE];
  res.clearCookie(STATE_COOKIE);
  const next = safeNext(req.cookies[NEXT_COOKIE]) || '';
  res.clearCookie(NEXT_COOKIE);

  if (!code || !state || state !== savedState) {
    return res.status(400).send('Login failed: invalid state. Please try again.');
  }

  try {
    // Exchange the code for an access token.
    const tokenRes = await fetch(`${oauthBase()}/login/oauth/access_token`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: process.env.GITHUB_CALLBACK_URL,
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return res.status(400).send('Login failed: GitHub did not return a token.');
    }

    // Ask GitHub who this is.
    const userRes = await fetch(`${apiBase()}/user`, {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'User-Agent': 'cairn-app',
        Accept: 'application/vnd.github+json',
      },
    });
    const gh = await userRes.json();
    if (!gh.id) return res.status(400).send('Login failed: could not read GitHub profile.');

    // Create the user the first time; refresh name, avatar, and token afterwards.
    const { rows } = await db.query(
      `INSERT INTO users (github_id, username, avatar_url, github_token_enc, github_scopes)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (github_id)
       DO UPDATE SET username = EXCLUDED.username,
                     avatar_url = EXCLUDED.avatar_url,
                     github_token_enc = EXCLUDED.github_token_enc,
                     github_scopes = EXCLUDED.github_scopes
       RETURNING id`,
      [gh.id, gh.login, gh.avatar_url, encrypt(tokenData.access_token), tokenData.scope || '']
    );

    const session = jwt.sign({ userId: rows[0].id }, process.env.JWT_SECRET, {
      expiresIn: '7d',
    });
    res.cookie(COOKIE_NAME, session, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.redirect(next ? `${String(process.env.FRONTEND_URL).replace(/\/+$/, '')}${next}` : process.env.FRONTEND_URL);
  } catch (err) {
    console.error('OAuth callback error:', err);
    res.status(500).send('Login failed: server error.');
  }
});

// Who am I? The frontend calls this on page load.
// The token itself is never sent to the browser, only whether we have a usable one.
router.get('/me', requireAuth, (req, res) => {
  const { id, username, avatar_url } = req.user;
  res.json({
    id,
    username,
    avatarUrl: avatar_url,
    hasGithubAccess: hasGithubAccess(req.user),
    hasPrivateAccess: hasPrivateAccess(req.user),
  });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
});

module.exports = router;
