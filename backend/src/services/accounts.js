import { tx, one, query } from '../db.js';
import { config } from '../config.js';
import { randomToken, sha256, hashPassword, verifyPassword } from '../lib/security.js';
import { AppError, badRequest } from '../lib/errors.js';
import { queueEmail } from './notifications.js';
import { endAllSessions } from '../middleware/auth.js';

const TABLE = { customer: 'customers', admin: 'admin_users' };

/** Checks an email and password. Five wrong tries lock the account for 15 minutes. */
export async function checkLogin(kind, email, password) {
  const table = TABLE[kind];
  const user = await one(`SELECT * FROM ${table} WHERE lower(email) = $1 AND password_hash IS NOT NULL ${kind === 'admin' ? 'AND is_active' : ''}`, [email]);
  const ok = await verifyPassword(password, user?.password_hash);
  if (user?.locked_until > new Date()) throw new AppError(429, 'account_locked', 'Too many wrong passwords. Try again in 15 minutes, or reset your password.');
  if (!ok) {
    if (user) await query(`UPDATE ${table} SET failed_logins = CASE WHEN failed_logins >= 4 THEN 0 ELSE failed_logins + 1 END,
      locked_until = CASE WHEN failed_logins >= 4 THEN now() + interval '15 minutes' END WHERE id = $1`, [user.id]);
    throw new AppError(401, 'wrong_login', 'The email or password is not correct.');
  }
  await query(`UPDATE ${table} SET failed_logins = 0, locked_until = NULL ${kind === 'admin' ? ', last_login_at = now()' : ''} WHERE id = $1`, [user.id]);
  return user;
}

async function issue(db, purpose, kind, id, hours) {
  const token = randomToken();
  await db.query(`INSERT INTO one_time_tokens (token_hash, purpose, ${kind}_id, expires_at) VALUES ($1,$2,$3, now() + make_interval(hours => $4))`, [sha256(token), purpose, id, hours]);
  return token;
}
export async function sendVerification(db, customer) {
  const token = await issue(db, 'verify_email', 'customer', customer.id, 72);
  await queueEmail(db, 'account_verify', customer.email, 'Confirm your email address',
    `Hello ${customer.full_name},\n\nOpen this link to confirm your email. Orders you placed earlier as a guest will then appear in your account.\n\n${config.siteUrl}/account/verify.html#token=${token}\n\nThe link works for 3 days.\n\nKEDI Healthcare Ghana`);
}
export async function sendReset(kind, email) {
  const user = await one(`SELECT * FROM ${TABLE[kind]} WHERE lower(email) = $1 AND password_hash IS NOT NULL`, [email]);
  if (!user) return; // the caller always gives the same answer
  await tx(async (db) => {
    const token = await issue(db, 'reset_password', kind, user.id, 1);
    const page = kind === 'admin' ? 'admin/#/reset' : 'account/reset.html#token';
    await queueEmail(db, 'account_reset', user.email, 'Choose a new password',
      `Hello ${user.full_name},\n\nOpen this link to choose a new password:\n\n${config.siteUrl}/${page}${kind === 'admin' ? '/' : '='}${token}\n\nThe link works for 1 hour. If you did not ask for this, you can ignore this email.\n\nKEDI Healthcare Ghana`);
  });
}
async function spend(db, token, purpose, kind) {
  const { rows: [t] } = await db.query(`UPDATE one_time_tokens SET used_at = now() WHERE token_hash = $1 AND purpose = $2 AND ${kind}_id IS NOT NULL AND used_at IS NULL AND expires_at > now() RETURNING *`, [sha256(token), purpose]);
  if (!t) throw badRequest('This link has expired or was already used. Please ask for a new one.', 'link_expired');
  return t[`${kind}_id`];
}
/** Guest orders join the account only once the email is proven, so nobody can claim a stranger's orders. */
async function claimGuestOrders(db, customerId) {
  const { rows: [c] } = await db.query('UPDATE customers SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1 RETURNING *', [customerId]);
  await db.query('UPDATE orders SET customer_id = $1 WHERE customer_id IN (SELECT id FROM customers WHERE password_hash IS NULL AND lower(email) = lower($2))', [c.id, c.email]);
}
export const verifyEmail = (token) => tx(async (db) => claimGuestOrders(db, await spend(db, token, 'verify_email', 'customer')));
export async function resetPassword(kind, token, password) {
  const hash = await hashPassword(password);
  await tx(async (db) => {
    const id = await spend(db, token, 'reset_password', kind);
    await db.query(`UPDATE ${TABLE[kind]} SET password_hash = $2, failed_logins = 0, locked_until = NULL ${kind === 'admin' ? ', must_change_password = false' : ''} WHERE id = $1`, [id, hash]);
    if (kind === 'customer') await claimGuestOrders(db, id);
    await endAllSessions(kind, id, db);
  });
}
export async function changePassword(kind, id, current, next) {
  const user = await one(`SELECT password_hash FROM ${TABLE[kind]} WHERE id = $1`, [id]);
  if (!(await verifyPassword(current, user.password_hash))) throw badRequest('Your current password is not correct.', 'validation_failed', { fields: { current: 'Your current password is not correct.' } });
  if (current === next) throw badRequest('Choose a password you have not used here before.', 'validation_failed', { fields: { password: 'Choose a different password.' } });
  const hash = await hashPassword(next);
  await tx(async (db) => {
    await db.query(`UPDATE ${TABLE[kind]} SET password_hash = $2 ${kind === 'admin' ? ', must_change_password = false' : ''} WHERE id = $1`, [id, hash]);
    await endAllSessions(kind, id, db);
  });
}
