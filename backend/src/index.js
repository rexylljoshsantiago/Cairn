require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const required = [
  'DATABASE_URL',
  'JWT_SECRET',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'GITHUB_CALLBACK_URL',
  'TOKEN_ENCRYPTION_KEY',
];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing environment variables: ${missing.join(', ')}. See .env.example.`);
  process.exit(1);
}
if (!/^[0-9a-f]{64}$/i.test(process.env.TOKEN_ENCRYPTION_KEY)) {
  console.error('TOKEN_ENCRYPTION_KEY must be exactly 64 hex characters. See .env.example.');
  process.exit(1);
}

const app = express();
app.set('trust proxy', 1); // hosting platforms put a proxy in front of the app

app.use(
  cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true, // lets the browser send the login cookie
  })
);
app.use(cookieParser());

// GitHub webhooks need the raw request body to verify the signature, so this route
// must be registered before express.json() below.
app.use('/webhooks', require('./routes/webhooks'));

app.use(express.json());

app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/auth', require('./routes/auth'));
app.use('/projects', require('./routes/projects'));
app.use('/projects', require('./routes/activity')); // dashboard, feed, sync, live stream
app.use('/projects', require('./routes/tasks')); // task board
app.use('/projects', require('./routes/pull')); // "needs pull" banner
app.use('/projects', require('./routes/discord')); // Discord notifications
app.use('/projects', require('./routes/conflicts')); // overlapping work
app.use('/projects', require('./routes/changes')); // what changed, folder structure
app.use('/github', require('./routes/github'));

// When the website has been built (npm run build), this server serves it too, so the whole
// app runs as one service on one address. The page routes (/, /p/1, /join/abc) never overlap
// with the API routes above.
const dist = path.join(__dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(
    express.static(dist, {
      // The service worker and manifest must always be re-checked so updates reach people.
      setHeaders: (res, file) => {
        if (/(sw\.js|manifest\.webmanifest)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
      },
    })
  );
  app.get(/^\/(?!(auth|projects|github|webhooks|health)(\/|$)).*/, (req, res) => {
    res.sendFile(path.join(dist, 'index.html'));
  });
}

// Last-resort error handler. Messages we created on purpose are shown; anything else is logged.
app.use((err, req, res, next) => {
  if (err.expose) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`Backend running on http://localhost:${port}`));
