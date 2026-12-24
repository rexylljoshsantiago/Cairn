const express = require('express');
const github = require('../lib/github');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// Repos the person can pick from: public ones, plus private ones if they allowed that.
router.get('/repos', async (req, res, next) => {
  try {
    const token = github.requireToken(req.user);
    res.json(await github.listRepos(token, { includePrivate: github.hasPrivateAccess(req.user) }));
  } catch (err) {
    next(github.translateError(err));
  }
});

module.exports = router;
