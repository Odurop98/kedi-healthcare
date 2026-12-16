import crypto from 'node:crypto';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import pg from 'pg';

/** Starts the real API against a fresh PostgreSQL database and a stand-in Paystack server. */
export async function startShop() {
  const base = process.env.TEST_DATABASE_URL || 'postgres://postgres@localhost:5432/postgres';
  const name = `kedi_test_${crypto.randomBytes(4).toString('hex')}`;
  const root = new pg.Client({ connectionString: base });
  await root.connect();
  await root.query(`CREATE DATABASE ${name}`);

  const paystack = { transactions: new Map(), down: false, calls: [] };
  const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c)).on('end', () => {
      const send = (status, json) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(json)); };
      paystack.calls.push({ url: req.url, auth: req.headers.authorization, body: body && JSON.parse(body) });
      if (paystack.down) return send(502, { status: false, message: 'down' });
      if (req.url === '/transaction/initialize') {
        const t = JSON.parse(body);
        paystack.transactions.set(t.reference, { id: crypto.randomInt(1e9), reference: t.reference, amount: Number(t.amount), currency: t.currency, status: 'abandoned', channel: 'mobile_money' });
        return send(200, { status: true, data: { authorization_url: `https://checkout.paystack.com/${t.reference}`, reference: t.reference } });
      }
      const t = paystack.transactions.get(decodeURIComponent(req.url.split('/').pop()));
      return t ? send(200, { status: true, data: t }) : send(404, { status: false, message: 'Transaction reference not found' });
    });
  });
  await new Promise((r) => mock.listen(0, r));

  const secret = 'sk_test_only_for_automated_tests';
  const url = new URL(base); url.pathname = `/${name}`;
  Object.assign(process.env, { DATABASE_URL: url.href, NODE_ENV: 'test', PAYSTACK_SECRET_KEY: secret, PAYSTACK_MODE: 'test', PAYSTACK_BASE_URL: `http://localhost:${mock.address().port}`,
    SITE_URL: 'http://localhost:8080', DISABLE_RATE_LIMIT: 'true', MAIL_FROM: '', SMTP_URL: '', RESEND_API_KEY: '', SEED_TEST_STOCK: '10' });
  const run = (f) => execFileSync(process.execPath, [new URL(`../src/${f}`, import.meta.url).pathname], { env: process.env });
  run('migrate.js'); run('seed.js');

  const { createApp } = await import('../src/app.js');
  const { pool, query, one, rows } = await import('../src/db.js');
  const { hashPassword } = await import('../src/lib/security.js');
  const { expireOrders } = await import('../src/services/orders.js');
  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  const api = `http://localhost:${server.address().port}/api`;

  const call = async (method, path, body, headers = {}) => {
    const form = body instanceof FormData;
    const res = await fetch(api + path, { method, headers: { ...(body && !form ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: form ? body : body && JSON.stringify(body) });
    const raw = await res.text();
    let json = null; try { json = JSON.parse(raw); } catch { /* not JSON */ }
    return { status: res.status, body: json, raw, headers: res.headers };
  };
  const webhook = (payload, key = secret) => {
    const raw = JSON.stringify(payload);
    return fetch(`${api}/webhooks/paystack`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-paystack-signature': crypto.createHmac('sha512', key).update(raw).digest('hex') }, body: raw });
  };
  const admin = async (role = 'owner') => {
    const email = `${role}@test.example`;
    await query('INSERT INTO admin_users (role_id, full_name, email, password_hash) SELECT id, $1, $2, $3 FROM admin_roles WHERE name = $1', [role, email, await hashPassword('correct horse battery')]);
    const r = await call('POST', '/admin/auth/login', { email, password: 'correct horse battery' });
    return { Authorization: `Bearer ${r.body.token}` };
  };
  const stock = (sku) => one('SELECT on_hand, reserved FROM inventory i JOIN products p ON p.id = i.product_id WHERE sku = $1', [sku]);
  const zones = Object.fromEntries((await rows('SELECT id, sort_order FROM delivery_zones')).map((z) => [z.sort_order, z.id]));
  const order = (over = {}) => ({
    items: [{ id: 'KEDI012', quantity: 2 }], paymentMethod: 'paystack', idempotencyKey: crypto.randomUUID(),
    customer: { fullName: 'Ama Mensah', phone: '024 111 2222', email: 'ama@test.example' },
    delivery: { zoneId: zones[2], address: 'House 5, Ring Road', region: 'Greater Accra', city: 'Accra' }, ...over,
  });
  const stop = async () => {
    server.close(); mock.close(); server.closeAllConnections(); mock.closeAllConnections();
    await pool.end(); await root.query(`DROP DATABASE ${name} WITH (FORCE)`); await root.end();
  };
  return { call, webhook, admin, stock, order, zones, paystack, query, one, rows, expireOrders, stop };
}
