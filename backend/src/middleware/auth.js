import { one, query } from '../db.js';
import { randomToken, sha256 } from '../lib/security.js';
import { AppError } from '../lib/errors.js';

const HOURS = { customer: 24 * 30, admin: 10 };

/** Only a hash of the token is stored, so a leaked database cannot be used to sign in. */
export async function createSession(kind, id, db = { query }) {
  const token = randomToken();
  await db.query(`INSERT INTO sessions (token_hash, ${kind === 'admin' ? 'admin_id' : 'customer_id'}, expires_at)
    VALUES ($1, $2, now() + make_interval(hours => $3))`, [sha256(token), id, HOURS[kind]]);
  return token;
}
const bearer = (req) => /^Bearer ([\w-]{20,100})$/.exec(req.get('authorization') || '')?.[1];
export const endSession = (req) => query('DELETE FROM sessions WHERE token_hash = $1', [sha256(bearer(req) || '')]);
export const endAllSessions = (kind, id, db = { query }) =>
  db.query(`DELETE FROM sessions WHERE ${kind === 'admin' ? 'admin_id' : 'customer_id'} = $1`, [id]);

async function loadCustomer(req) {
  const token = bearer(req);
  if (!token) return null;
  return one(`SELECT c.* FROM sessions s JOIN customers c ON c.id = s.customer_id WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)]);
}
export async function optionalCustomer(req, _res, next) { req.customer = await loadCustomer(req); next(); }
export async function requireCustomer(req, _res, next) {
  req.customer = await loadCustomer(req);
  if (!req.customer) throw new AppError(401, 'sign_in_required', 'Please sign in to continue.');
  next();
}
export async function requireAdmin(req, _res, next) {
  const token = bearer(req);
  req.admin = token && await one(`SELECT a.id, a.full_name, a.email, a.must_change_password, r.name AS role, r.label AS role_label, r.permissions
    FROM sessions s JOIN admin_users a ON a.id = s.admin_id JOIN admin_roles r ON r.id = a.role_id
    WHERE s.token_hash = $1 AND s.expires_at > now() AND a.is_active`, [sha256(token)]);
  if (!req.admin) throw new AppError(401, 'sign_in_required', 'Please sign in to the dashboard.');
  if (req.admin.must_change_password && !req.path.startsWith('/auth/'))
    throw new AppError(403, 'password_change_required', 'Choose a new password before you continue.');
  next();
}
export const can = (admin, permission) => admin.permissions.includes('*') || admin.permissions.includes(permission);
export const allow = (permission) => (req, _res, next) => {
  if (!can(req.admin, permission)) throw new AppError(403, 'not_allowed', 'Your role does not allow this.');
  next();
};
export const audit = (req, action, target = '', details = {}, db = { query }) =>
  db.query('INSERT INTO audit_log (admin_id, action, target, details) VALUES ($1,$2,$3,$4)', [req.admin?.id ?? null, action, String(target), details]);
