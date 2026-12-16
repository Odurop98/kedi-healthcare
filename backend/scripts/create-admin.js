// Usage: ADMIN_NAME="Ama Mensah" ADMIN_EMAIL=ama@example.com ADMIN_PASSWORD='a long password' npm run admin:create
import { pool, query } from '../src/db.js';
import { hashPassword } from '../src/lib/security.js';

const { ADMIN_NAME: name = 'Shop owner', ADMIN_EMAIL: email, ADMIN_PASSWORD: password, ADMIN_ROLE: role = 'owner' } = process.env;
if (!email || !password || password.length < 10) {
  console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (10 characters or more) first.');
  process.exit(1);
}
await query(`INSERT INTO admin_users (role_id, full_name, email, password_hash) SELECT id, $1, $2, $3 FROM admin_roles WHERE name = $4
  ON CONFLICT (lower(email)) DO UPDATE SET password_hash = EXCLUDED.password_hash, role_id = EXCLUDED.role_id, is_active = true, locked_until = NULL`, [name, email.toLowerCase(), await hashPassword(password), role]);
console.log(`${email} can now sign in as ${role}.`);
await pool.end();
