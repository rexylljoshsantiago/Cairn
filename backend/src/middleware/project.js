const db = require('../db');

// Loads the project from :id and checks the logged-in user belongs to it.
// Non-members get 404 (not 403) so project ids can't be probed.
async function requireMember(req, res, next) {
  const projectId = Number(req.params.id);
  if (!Number.isInteger(projectId) || projectId < 1) {
    return res.status(400).json({ error: 'Invalid project id' });
  }
  try {
    const { rows } = await db.query(
      `SELECT p.*, pm.role
         FROM projects p
         JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
        WHERE p.id = $1`,
      [projectId, req.user.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Project not found' });
    req.project = rows[0];
    req.role = rows[0].role;
    next();
  } catch (err) {
    next(err);
  }
}

function requireOwner(req, res, next) {
  if (req.role !== 'owner') {
    return res.status(403).json({ error: 'Only the project owner can do this' });
  }
  next();
}

module.exports = { requireMember, requireOwner };
