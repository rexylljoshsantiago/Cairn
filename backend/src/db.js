require('dotenv').config();
const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  console.warn('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
}

// Supabase and Neon require SSL; a local Postgres usually does not.
const needsSsl =
  process.env.DATABASE_URL && !/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: needsSsl ? { rejectUnauthorized: false } : false,
});

module.exports = { query: (text, params) => pool.query(text, params), pool };
