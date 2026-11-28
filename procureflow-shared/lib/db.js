// One small connection pool per Lambda container. Every service connects with its OWN
// database role, so the database itself limits what the service can read or change.
const { Pool } = require('pg');
const { getDatabaseUrl } = require('./config');

let poolPromise;

function getPool() {
  if (!poolPromise) {
    poolPromise = getDatabaseUrl().then((connectionString) => {
      const pool = new Pool({
        connectionString,
        max: Number(process.env.DB_POOL_MAX || 3),
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 8000,
      });
      pool.on('error', () => { /* idle client error: the pool replaces the client */ });
      return pool;
    });
  }
  return poolPromise;
}

async function query(text, params = []) {
  const pool = await getPool();
  return pool.query(text, params);
}

// Runs fn(client) inside BEGIN ... COMMIT; any thrown error rolls the whole transaction back.
async function tx(fn) {
  const pool = await getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }
}

async function close() {
  if (poolPromise) {
    const pool = await poolPromise;
    poolPromise = undefined;
    await pool.end();
  }
}

module.exports = { query, tx, close };
