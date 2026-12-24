const express = require('express');
const conflicts = require('../lib/conflicts');
const { requireAuth } = require('../middleware/auth');
const { requireMember } = require('../middleware/project');

const router = express.Router();

// Overlapping work right now. Anyone on the project can see it.
router.get('/:id/conflicts', requireAuth, requireMember, async (req, res, next) => {
  try {
    res.json({ conflicts: await conflicts.activeConflicts(req.project.id, req.user.username) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
