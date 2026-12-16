import { Router } from 'express';
import { rows, one, query, tx } from '../db.js';
import { parse, z, text, email, optionalEmail, phone, optionalPhone, uuid, page, REGIONS } from '../lib/validate.js';
import { notFound, badRequest } from '../lib/errors.js';
import { listPublic, listCategories, publicProduct, PRODUCT_SELECT } from '../services/catalogue.js';
import { publicSettings } from '../services/settings.js';
import { availableMethods, startPayment, verifyAndApply } from '../services/payments.js';
import * as orders from '../services/orders.js';
import { alertAdmins } from '../services/notifications.js';
import { toCedis } from '../lib/money.js';
import { optionalCustomer, requireCustomer } from '../middleware/auth.js';
import { orderLimit, trackLimit, formLimit } from '../middleware/limits.js';

export const publicRoutes = Router();
const r = publicRoutes;
const flag = z.enum(['true', 'false']).optional().transform((v) => v === 'true');

r.get('/health', async (_req, res) => { await one('SELECT 1 AS ok'); res.json({ status: 'ok' }); });

/** Everything the website needs to start, in one request. */
r.get('/store', async (_req, res) => {
  const [settings, categories, methods, zones] = await Promise.all([publicSettings(), listCategories(), availableMethods(),
    rows('SELECT id, name, kind, regions, fee_pesewas, free_over_pesewas, eta, instructions FROM delivery_zones WHERE is_active ORDER BY sort_order, id')]);
  res.set('Cache-Control', 'public, max-age=30').json({ settings, categories, paymentMethods: methods, regions: REGIONS,
    deliveryZones: zones.map((d) => ({ id: d.id, name: d.name, kind: d.kind, regions: d.regions, fee: toCedis(d.fee_pesewas), freeOver: toCedis(d.free_over_pesewas), eta: d.eta, instructions: d.instructions })) });
});

const listSchema = z.object({ q: text(80).optional(), category: z.string().max(80).optional(), min: z.coerce.number().min(0).max(1e6).optional(), max: z.coerce.number().min(0).max(1e6).optional(),
  sort: z.enum(['popular', 'newest', 'price_asc', 'price_desc', 'name']).default('popular'), featured: flag, available: flag, limit: z.coerce.number().int().min(1).max(200).default(200), page });
r.get('/products', async (req, res) => {
  const f = parse(listSchema, req.query);
  const out = await listPublic({ ...f, min: f.min == null ? null : Math.round(f.min * 100), max: f.max == null ? null : Math.round(f.max * 100), offset: (f.page - 1) * f.limit });
  res.set('Cache-Control', 'public, max-age=30').json(out);
});
r.get('/products/:slug', async (req, res) => {
  const [p] = await rows(`${PRODUCT_SELECT} WHERE p.slug = $1 AND p.is_published AND p.deleted_at IS NULL`, [req.params.slug]);
  if (!p) throw notFound('This product is not in the shop.');
  const reviews = await rows(`SELECT r.rating, r.body, r.created_at AS date, split_part(c.full_name, ' ', 1) AS name FROM product_reviews r JOIN customers c ON c.id = r.customer_id WHERE r.product_id = $1 AND r.status = 'approved' ORDER BY r.created_at DESC LIMIT 50`, [p.id]);
  res.json({ product: publicProduct(p), reviews });
});
r.get('/categories', async (_req, res) => res.json({ categories: await listCategories() }));
r.get('/reviews', async (_req, res) => res.json({ reviews: await rows(`SELECT r.rating, r.body, split_part(c.full_name, ' ', 1) AS name, p.name AS product FROM product_reviews r JOIN customers c ON c.id = r.customer_id JOIN products p ON p.id = r.product_id WHERE r.status = 'approved' AND p.is_published ORDER BY r.rating DESC, r.created_at DESC LIMIT 6`) }));

r.post('/products/:slug/reviews', formLimit, requireCustomer, async (req, res) => {
  const b = parse(z.object({ rating: z.coerce.number().int().min(1).max(5), body: text(1000, 10) }), req.body);
  const bought = await one(`SELECT p.id, EXISTS (SELECT 1 FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE o.customer_id = $2 AND o.status = 'PAID' AND oi.product_id = p.id) AS ok FROM products p WHERE p.slug = $1 AND p.deleted_at IS NULL`, [req.params.slug, req.customer.id]);
  if (!bought) throw notFound('This product is not in the shop.');
  if (!bought.ok) throw badRequest('You can review a product after you have bought it here.', 'not_purchased');
  await query(`INSERT INTO product_reviews (product_id, customer_id, rating, body) VALUES ($1,$2,$3,$4) ON CONFLICT (product_id, customer_id) DO UPDATE SET rating = EXCLUDED.rating, body = EXCLUDED.body, status = 'pending', created_at = now()`, [bought.id, req.customer.id, b.rating, b.body]);
  await alertAdmins({ query }, 'review', 'A new review is waiting for approval', '#/reviews');
  res.status(201).json({ message: 'Thank you. Your review will appear after our team has read it.' });
});

const items = z.array(z.object({ id: z.string().min(1).max(40), quantity: z.coerce.number().int().min(1).max(50) })).min(1, 'Your cart is empty.').max(60);
const code = text(40).default('');
r.post('/cart/quote', async (req, res) => {
  const b = parse(z.object({ items, discountCode: code, zoneId: z.coerce.number().int().nullish(), phone: z.string().max(30).optional() }), req.body);
  const p = b.phone ? phone.safeParse(b.phone) : null;
  res.json(await orders.quote({ ...b, phone: p?.success ? p.data : undefined }));
});

const orderSchema = z.object({
  items, discountCode: code, idempotencyKey: z.string().min(16).max(100).optional(),
  paymentMethod: z.enum(['paystack', 'hubtel', 'whatsapp', 'momo', 'bank_transfer', 'cod'], 'Please choose how you want to pay.'),
  customer: z.object({ fullName: text(120, 2), phone, whatsapp: optionalPhone, email: optionalEmail }),
  delivery: z.object({ zoneId: z.coerce.number('Please choose a delivery option.').int(), address: text(300).default(''), region: z.union([z.literal(''), z.enum(REGIONS)]).default(''), city: text(100).default(''), instructions: text(500).default('') }),
});
r.post('/orders', orderLimit, optionalCustomer, async (req, res) => {
  const order = await orders.createOrder(parse(orderSchema, req.body), req.customer);
  const { id, online, ...reply } = order;
  if (online) {
    // The order is already saved. If the provider is down the customer can still retry from the order page.
    try { reply.checkoutUrl = (await startPayment(id)).checkoutUrl; } catch (err) { if (!err.status) throw err; reply.paymentError = err.message; }
  }
  res.status(201).json(reply);
});
r.post('/orders/track', trackLimit, async (req, res) => {
  const b = parse(z.object({ reference: text(30, 6), phone }), req.body);
  res.json({ order: await orders.trackOrder(b.reference, b.phone) });
});
const opener = (req) => ({ token: req.get('x-order-token'), customer: req.customer });
r.get('/orders/:reference', trackLimit, optionalCustomer, async (req, res) => res.json({ order: await orders.publicOrder(await orders.openOrder(req.params.reference, opener(req))) }));
r.post('/orders/:reference/pay', orderLimit, optionalCustomer, async (req, res) => res.json(await startPayment((await orders.openOrder(req.params.reference, opener(req))).id)));
/** Called when the customer comes back from the payment page. The answer comes from the provider, never the browser. */
r.post('/payments/:reference/verify', trackLimit, async (req, res) => res.json(await verifyAndApply(parse(z.string().regex(/^[\w-]{6,60}$/), req.params.reference))));

r.post('/contact', formLimit, async (req, res) => {
  const b = parse(z.object({ fullName: text(120, 2), email: optionalEmail, phone: optionalPhone, subject: text(150).default(''), message: text(3000, 10), website: z.string().max(200).optional() }), req.body);
  if (!b.email && !b.phone) throw badRequest('Please check the highlighted details.', 'validation_failed', { fields: { email: 'Add an email or a phone number so we can reply.' } });
  if (!b.website) await tx(async (db) => { // "website" is a hidden field that only bots fill in
    await db.query('INSERT INTO contact_messages (full_name, email, phone, subject, message) VALUES ($1,$2,$3,$4,$5)', [b.fullName, b.email, b.phone, b.subject, b.message]);
    await alertAdmins(db, 'message', `New message from ${b.fullName}`, '#/messages');
  });
  res.status(201).json({ message: 'Message sent. We will get back to you.' });
});
r.post('/newsletter', formLimit, async (req, res) => {
  const b = parse(z.object({ email }), req.body);
  await query('INSERT INTO newsletter_subscribers (email) VALUES ($1) ON CONFLICT (email) DO UPDATE SET unsubscribed_at = NULL', [b.email]);
  res.status(201).json({ message: 'You are subscribed.' });
});
r.post('/newsletter/unsubscribe', formLimit, async (req, res) => {
  const b = parse(z.object({ token: z.string().max(64) }), req.body);
  await query('UPDATE newsletter_subscribers SET unsubscribed_at = now() WHERE unsubscribe_token = $1', [b.token]);
  res.json({ message: 'You are unsubscribed.' });
});
export { uuid };
