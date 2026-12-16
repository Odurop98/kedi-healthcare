import { createApp } from './app.js';
import { config, configErrors } from './config.js';
import { pool, one, query } from './db.js';
import { hashPassword } from './lib/security.js';
import { expireOrders } from './services/orders.js';
import { sendQueuedEmails, mailReady } from './services/notifications.js';

const problems = configErrors();
if (problems.length) {
  console.error('The server cannot start:\n- ' + problems.join('\n- '));
  process.exit(1);
}

/** Creates the first owner from ADMIN_EMAIL and ADMIN_PASSWORD. It does nothing once any administrator exists. */
async function firstAdmin() {
  const { email, password, name } = config.bootstrapAdmin;
  if (!email || !password || (await one('SELECT 1 FROM admin_users LIMIT 1'))) return;
  if (password.length < 10) return console.warn('ADMIN_PASSWORD must have at least 10 characters. No administrator was created.');
  await query("INSERT INTO admin_users (role_id, full_name, email, password_hash, must_change_password) SELECT id, $1, $2, $3, true FROM admin_roles WHERE name = 'owner'", [name, email.toLowerCase(), await hashPassword(password)]);
  console.log(`Created the first administrator: ${email}`);
}
await firstAdmin();

let busy = false;
async function jobs() {
  if (busy) return;
  busy = true;
  try {
    await expireOrders();
    await sendQueuedEmails();
    await query('DELETE FROM sessions WHERE expires_at < now()');
    await query("DELETE FROM one_time_tokens WHERE expires_at < now() - interval '7 days'");
  } catch (err) { console.error('Background job failed:', err.message); } finally { busy = false; }
}
const timer = setInterval(jobs, 30_000);
jobs();

const server = createApp().listen(config.port, () => {
  console.log(`API ready on port ${config.port}. Paystack: ${config.paystack.secretKey ? config.paystack.mode.toUpperCase() : 'OFF'}. Email: ${mailReady ? 'on' : 'OFF'}.`);
});
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => {
  clearInterval(timer);
  server.close(() => pool.end().then(() => process.exit(0)));
  setTimeout(() => process.exit(0), 10_000).unref();
});
