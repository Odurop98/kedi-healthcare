import { rows, query } from '../db.js';

/** Inside a transaction pass its `db`. Asking the pool for a second connection there can deadlock a busy shop. */
export async function getSetting(key, fallback = null, db = { query }) {
  return (await db.query('SELECT value FROM website_settings WHERE key = $1', [key])).rows[0]?.value ?? fallback;
}
export async function publicSettings() {
  return Object.fromEntries((await rows('SELECT key, value FROM website_settings WHERE is_public')).map((r) => [r.key, r.value]));
}
export const saveSetting = (key, value, adminId) =>
  query('UPDATE website_settings SET value = $2, updated_by = $3, updated_at = now() WHERE key = $1', [key, JSON.stringify(value), adminId]);
