import { Router } from 'express';
import { rows, one, query, tx } from '../db.js';
import { parse, z, text, email, phone, optionalPhone, password, REGIONS } from '../lib/validate.js';
import { conflict } from '../lib/errors.js';
import { hashPassword } from '../lib/security.js';
import { toCedis } from '../lib/money.js';
import * as accounts from '../services/accounts.js';
import { PRODUCT_SELECT, publicProduct } from '../services/catalogue.js';
import { createSession, endSession, requireCustomer } from '../middleware/auth.js';
import { authLimit } from '../middleware/limits.js';

export const accountRoutes = Router();
const r = accountRoutes;
const profile = (c) => ({ fullName: c.full_name, email: c.email, phone: c.phone ?? '', whatsapp: c.whatsapp ?? '', address: c.address ?? '', region: c.region ?? '', city: c.city ?? '', emailVerified: Boolean(c.email_verified_at) });

r.post('/register', authLimit, async (req, res) => {
  const b = parse(z.object({ fullName: text(120, 2), email, phone, password }), req.body);
  const hash = await hashPassword(b.password);
  try {
    const out = await tx(async (db) => {
      const { rows: [c] } = await db.query('INSERT INTO customers (full_name, email, phone, password_hash) VALUES ($1,$2,$3,$4) RETURNING *', [b.fullName, b.email, b.phone, hash]);
      await accounts.sendVerification(db, c);
      return { token: await createSession('customer', c.id, db), customer: profile(c) };
    });
    res.status(201).json(out);
  } catch (err) {
    if (err.code === '23505') throw conflict('There is already an account with this email. Sign in, or reset your password.', 'email_taken', { fields: { email: 'There is already an account with this email.' } });
    throw err;
  }
});
r.post('/login', authLimit, async (req, res) => {
  const b = parse(z.object({ email, password: z.string().min(1, 'Please enter your password.').max(200) }), req.body);
  const c = await accounts.checkLogin('customer', b.email, b.password);
  res.json({ token: await createSession('customer', c.id), customer: profile(c) });
});
r.post('/forgot-password', authLimit, async (req, res) => {
  await accounts.sendReset('customer', parse(z.object({ email }), req.body).email);
  res.json({ message: 'If there is an account with this email, a reset link is on its way.' });
});
r.post('/reset-password', authLimit, async (req, res) => {
  const b = parse(z.object({ token: z.string().max(100), password }), req.body);
  await accounts.resetPassword('customer', b.token, b.password);
  res.json({ message: 'Password changed. You can sign in now.' });
});
r.post('/verify-email', authLimit, async (req, res) => {
  await accounts.verifyEmail(parse(z.object({ token: z.string().max(100) }), req.body).token);
  res.json({ message: 'Your email is confirmed.' });
});

r.use(requireCustomer);
r.post('/logout', async (req, res) => { await endSession(req); res.sendStatus(204); });
r.get('/me', (req, res) => res.json({ customer: profile(req.customer) }));
r.post('/resend-verification', authLimit, async (req, res) => {
  if (!req.customer.email_verified_at) await accounts.sendVerification({ query }, req.customer);
  res.json({ message: 'Check your inbox for the confirmation link.' });
});
r.put('/me', async (req, res) => {
  const b = parse(z.object({ fullName: text(120, 2), phone, whatsapp: optionalPhone, address: text(300).default(''), region: z.union([z.literal(''), z.enum(REGIONS)]).default(''), city: text(100).default('') }), req.body);
  res.json({ customer: profile(await one('UPDATE customers SET full_name=$2, phone=$3, whatsapp=$4, address=$5, region=$6, city=$7 WHERE id=$1 RETURNING *', [req.customer.id, b.fullName, b.phone, b.whatsapp, b.address, b.region, b.city])) });
});
r.post('/change-password', authLimit, async (req, res) => {
  const b = parse(z.object({ current: z.string().max(200), password }), req.body);
  await accounts.changePassword('customer', req.customer.id, b.current, b.password);
  res.json({ token: await createSession('customer', req.customer.id), message: 'Password changed. Other devices were signed out.' });
});
r.get('/orders', async (req, res) => {
  const list = await rows(`SELECT o.*, (SELECT sum(quantity) FROM order_items WHERE order_id = o.id)::int AS items FROM orders o WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 100`, [req.customer.id]);
  res.json({ orders: list.map((o) => ({ reference: o.reference, status: o.status, fulfilmentStatus: o.fulfilment_status, total: toCedis(o.total_pesewas), items: o.items, createdAt: o.created_at })) });
});
const wishlist = async (id) => (await rows(`${PRODUCT_SELECT} JOIN wishlists w ON w.product_id = p.id AND w.customer_id = $1 WHERE p.is_published AND p.deleted_at IS NULL ORDER BY w.created_at DESC`, [id])).map(publicProduct);
r.get('/wishlist', async (req, res) => res.json({ products: await wishlist(req.customer.id) }));
r.post('/wishlist', async (req, res) => { // adds one or many; used to merge the browser's list after sign-in
  const b = parse(z.object({ ids: z.array(z.string().max(40)).max(200) }), req.body);
  await query('INSERT INTO wishlists (customer_id, product_id) SELECT $1, id FROM products WHERE sku = ANY($2) ON CONFLICT DO NOTHING', [req.customer.id, b.ids]);
  res.json({ products: await wishlist(req.customer.id) });
});
r.delete('/wishlist/:sku', async (req, res) => {
  await query('DELETE FROM wishlists WHERE customer_id = $1 AND product_id = (SELECT id FROM products WHERE sku = $2)', [req.customer.id, req.params.sku]);
  res.sendStatus(204);
});
