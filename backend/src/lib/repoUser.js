const db = require('../db');

// Whose GitHub login should read a project's repository?
// Public repositories: whoever asks. Private repositories: the project owner, because they are the
// one person we know has access and has allowed private repositories. Other members may not have.
async function userForRepo(project, actingUser) {
  if (!project.is_private || actingUser.id === project.owner_id) return actingUser;
  const { rows } = await db.query('SELECT * FROM users WHERE id = $1', [project.owner_id]);
  return rows[0] || actingUser;
}

module.exports = { userForRepo };
