// Run once with: npm run db:init
const fs = require('fs');
const path = require('path');
const db = require('./db');

(async () => {
  try {
    const sql = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
    await db.query(sql);
    console.log('Database schema is ready.');
  } catch (err) {
    console.error('Failed to initialise database:', err.message);
    process.exitCode = 1;
  } finally {
    await db.pool.end();
  }
})();
