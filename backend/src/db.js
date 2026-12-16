import pg from 'pg';
import { config } from './config.js';

pg.types.setTypeParser(20, Number); // bigint counts and sums as numbers

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  connectionTimeoutMillis: 10_000,
  statement_timeout: 30_000,
  ssl: config.databaseSsl === 'off' ? undefined : { rejectUnauthorized: config.databaseSsl !== 'no-verify' },
});
pool.on('error', (err) => console.error('Idle database connection failed:', err.message));

export const query = (text, params) => pool.query(text, params);
export const rows = async (text, params) => (await pool.query(text, params)).rows;
export const one = async (text, params) => (await pool.query(text, params)).rows[0] ?? null;

/** Runs fn inside a transaction. Anything thrown rolls everything back. */
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
