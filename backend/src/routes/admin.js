import { Router } from 'express';
import multer from 'multer';
import { rows, one, query, tx } from '../db.js';
import { parse, z, text, email, password, uuid, page, cedis, normalisePhone, REGIONS } from '../lib/validate.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { toCedis } from '../lib/money.js';
import { hashPassword } from '../lib/security.js';
import { storeImage, removeImage } from '../lib/images.js';
import { sendCsv } from '../lib/csv.js';
import { config } from '../config.js';
import * as accounts from '../services/accounts.js';
import * as orders from '../services/orders.js';
import * as payments from '../services/payments.js';
import * as inventory from '../services/inventory.js';
import * as reports from '../services/reports.js';
import { mailReady } from '../services/notifications.js';
import { saveSetting } from '../services/settings.js';
import { PRODUCT_SELECT, stockStatus } from '../services/catalogue.js';
import { requireAdmin, allow, audit, can, createSession, endSession, endAllSessions } from '../middleware/auth.js';
import { authLimit } from '../middleware/limits.js';

export const adminRoutes = Router();
const r = adminRoutes;
const me = (a) => ({ id: a.id, name: a.full_name, email: a.email, role: a.role_label ?? a.role, permissions: a.permissions, mustChangePassword: a.must_change_password });
const like = (q) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;
const idOf = (req) => parse(uuid, req.params.id);
const intId = (req) => parse(z.coerce.number().int().positive(), req.params.id);
const PER_PAGE = 25;

/* ---------- Sign in ---------- */
r.post('/auth/login', authLimit, async (req, res) => {
  const b = parse(z.object({ email, password: z.string().min(1, 'Please enter your password.').max(200) }), req.body);
  const user = await accounts.checkLogin('admin', b.email, b.password);
  const role = await one('SELECT name AS role, label AS role_label, permissions FROM admin_roles WHERE id = $1', [user.role_id]);
  req.admin = user;
  await audit(req, 'signed in');
  res.json({ token: await createSession('admin', user.id), admin: me({ ...user, ...role }) });
});
r.post('/auth/forgot-password', authLimit, async (req, res) => {
  await accounts.sendReset('admin', parse(z.object({ email }), req.body).email);
  res.json({ message: 'If this email belongs to an administrator, a reset link is on its way.' });
});
r.post('/auth/reset-password', authLimit, async (req, res) => {
  const b = parse(z.object({ token: z.string().max(100), password }), req.body);
  await accounts.resetPassword('admin', b.token, b.password);
  res.json({ message: 'Password changed. You can sign in now.' });
});
r.use(requireAdmin);
r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
r.get('/auth/me', (req, res) => res.json({ admin: me(req.admin) }));
r.post('/auth/logout', async (req, res) => { await endSession(req); res.sendStatus(204); });
r.post('/auth/change-password', authLimit, async (req, res) => {
  const b = parse(z.object({ current: z.string().max(200), password }), req.body);
  await accounts.changePassword('admin', req.admin.id, b.current, b.password);
  await audit(req, 'changed own password');
  res.json({ token: await createSession('admin', req.admin.id), admin: me({ ...req.admin, must_change_password: false }) });
});

/* ---------- Overview ---------- */
r.get('/overview', allow('dashboard.read'), async (_req, res) => {
  const o = await reports.overview();
  res.json({
    totals: { ...o.totals, total_sales: toCedis(o.totals.total_sales), today_sales: toCedis(o.totals.today_sales), month_sales: toCedis(o.totals.month_sales) },
    bestsellers: o.bestsellers.map((b) => ({ ...b, revenue: toCedis(b.revenue) })), lowStock: o.lowStock, attention: o.attention,
    daily: o.daily.map((d) => ({ period: d.period, orders: d.orders, sales: toCedis(d.sales) })),
    paymentMode: config.paystack.secretKey ? config.paystack.mode : 'off', emailReady: mailReady,
  });
});
r.get('/alerts', async (_req, res) => res.json({ alerts: await rows('SELECT * FROM admin_alerts ORDER BY id DESC LIMIT 30'), unread: (await one('SELECT count(*)::int AS n FROM admin_alerts WHERE read_at IS NULL')).n }));
r.post('/alerts/read', async (_req, res) => { await query('UPDATE admin_alerts SET read_at = now() WHERE read_at IS NULL'); res.sendStatus(204); });

/* ---------- Products ---------- */
const adminProduct = (p) => ({
  id: p.id, sku: p.sku, name: p.name, slug: p.slug, shortDescription: p.short_description, description: p.description, price: toCedis(p.price_pesewas), oldPrice: toCedis(p.old_price_pesewas),
  packSize: p.pack_size, form: p.form, ingredients: p.ingredients, specifications: p.specifications, usage: p.usage_directions, cautions: p.cautions, manufacturer: p.manufacturer, registrationNumber: p.registration_number,
  published: p.is_published, featured: p.is_featured, bestseller: p.is_bestseller, newArrival: p.is_new_arrival, adminNotes: p.admin_notes, images: p.images, categories: p.categories,
  onHand: p.on_hand, reserved: p.reserved, threshold: p.low_stock_threshold, stockStatus: stockStatus(p), sold: p.sold, updatedAt: p.updated_at,
});
const getProduct = async (id) => { const [p] = await rows(`${PRODUCT_SELECT} WHERE p.id = $1 AND p.deleted_at IS NULL`, [id]); if (!p) throw notFound('Product not found.'); return adminProduct(p); };

r.get('/products', allow('products.read'), async (_req, res) => res.json({ products: (await rows(`${PRODUCT_SELECT} WHERE p.deleted_at IS NULL ORDER BY p.name`)).map(adminProduct) }));
r.get('/products/:id', allow('products.read'), async (req, res) => res.json({ product: await getProduct(idOf(req)) }));

const price = z.union([z.null(), z.literal('').transform(() => null), cedis.refine((v) => v > 0, 'Enter a price above zero, or leave it empty.')]);
const productSchema = z.object({
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/, 'Use letters, numbers and dashes only.'), name: text(150, 2),
  slug: z.union([z.literal(''), z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use small letters, numbers and dashes only.').max(120)]).default(''),
  shortDescription: text(300).default(''), description: text(8000).default(''), price: price.default(null), oldPrice: price.default(null), packSize: text(80).default(''),
  form: z.enum(['capsule', 'tea', 'tablet', 'coffee', 'toothpaste', 'pad', 'device', 'other']).default('capsule'),
  ingredients: z.array(text(200, 1)).max(60).default([]), specifications: z.record(text(80, 1), text(300)).default({}), usage: text(2000).default(''), cautions: text(3000).default(''), manufacturer: text(200).default(''), registrationNumber: text(100).default(''),
  published: z.boolean().default(false), featured: z.boolean().default(false), bestseller: z.boolean().default(false), newArrival: z.boolean().default(false), adminNotes: text(2000).default(''),
  categoryIds: z.array(z.number().int()).min(1, 'Choose at least one category.').max(12), threshold: z.coerce.number().int().min(0).max(10000).default(5),
}).refine((p) => p.oldPrice == null || (p.price != null && p.oldPrice > p.price), { path: ['oldPrice'], message: 'The old price must be higher than the price.' });
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120);

async function saveProduct(db, id, p) {
  const values = [p.sku, p.name, p.slug || slugify(p.name), p.shortDescription, p.description, p.price, p.oldPrice, p.packSize, p.form, p.ingredients, p.specifications, p.usage, p.cautions, p.manufacturer, p.registrationNumber, p.published, p.featured, p.bestseller, p.newArrival, p.adminNotes];
  const cols = ['sku', 'name', 'slug', 'short_description', 'description', 'price_pesewas', 'old_price_pesewas', 'pack_size', 'form', 'ingredients', 'specifications', 'usage_directions', 'cautions', 'manufacturer', 'registration_number', 'is_published', 'is_featured', 'is_bestseller', 'is_new_arrival', 'admin_notes'];
  try {
    if (id) {
      const { rowCount } = await db.query(`UPDATE products SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 AND deleted_at IS NULL`, [id, ...values]);
      if (!rowCount) throw notFound('Product not found.');
    } else id = (await db.query(`INSERT INTO products (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, values)).rows[0].id;
  } catch (err) {
    if (err.code !== '23505') throw err;
    const field = err.constraint.includes('sku') ? 'sku' : 'slug';
    throw conflict('Please check the highlighted details.', 'validation_failed', { fields: { [field]: field === 'sku' ? 'Another product already uses this code.' : 'Another product already uses this web address.' } });
  }
  await db.query('DELETE FROM product_categories WHERE product_id = $1', [id]);
  for (const [i, c] of [...new Set(p.categoryIds)].entries()) await db.query('INSERT INTO product_categories (product_id, category_id, is_primary) SELECT $1, id, $3 FROM categories WHERE id = $2', [id, c, i === 0]);
  await db.query('INSERT INTO inventory (product_id, low_stock_threshold) VALUES ($1,$2) ON CONFLICT (product_id) DO UPDATE SET low_stock_threshold = EXCLUDED.low_stock_threshold', [id, p.threshold]);
  return id;
}
r.post('/products', allow('products.write'), async (req, res) => {
  const p = parse(productSchema, req.body);
  const id = await tx((db) => saveProduct(db, null, p));
  await audit(req, 'added product', p.name);
  res.status(201).json({ product: await getProduct(id) });
});
r.put('/products/:id', allow('products.write'), async (req, res) => {
  const id = idOf(req), p = parse(productSchema, req.body), before = await getProduct(id);
  await tx((db) => saveProduct(db, id, p));
  await audit(req, 'edited product', p.name, before.price !== toCedis(p.price) ? { priceFrom: before.price, priceTo: toCedis(p.price) } : {});
  res.json({ product: await getProduct(id) });
});
/** Quick changes from the product list: price and the on/off switches. */
r.patch('/products/:id', allow('products.write'), async (req, res) => {
  const id = idOf(req), b = parse(z.object({ price, published: z.boolean(), featured: z.boolean(), bestseller: z.boolean(), newArrival: z.boolean() }).partial(), req.body), before = await getProduct(id);
  if (b.price != null && before.oldPrice != null && toCedis(b.price) >= before.oldPrice) throw badRequest('The price must stay below the old price. Open the product to change both.');
  const map = { price: 'price_pesewas', published: 'is_published', featured: 'is_featured', bestseller: 'is_bestseller', newArrival: 'is_new_arrival' };
  const keys = Object.keys(b).filter((k) => b[k] !== undefined);
  if (keys.length) await query(`UPDATE products SET ${keys.map((k, i) => `${map[k]} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...keys.map((k) => b[k])]);
  await audit(req, 'changed product', before.name, b);
  res.json({ product: await getProduct(id) });
});
r.delete('/products/:id', allow('products.write'), async (req, res) => {
  const id = idOf(req), p = await getProduct(id);
  if (p.reserved > 0) throw conflict('Unpaid orders are holding this product. Unpublish it now and delete it later.');
  // Kept in the database so old invoices and reports stay correct. The code and web address become free again.
  await query("UPDATE products SET deleted_at = now(), is_published = false, sku = sku || '-DEL-' || left(id::text, 8), slug = slug || '-del-' || left(id::text, 8) WHERE id = $1", [id]);
  for (const i of await rows('DELETE FROM product_images WHERE product_id = $1 RETURNING public_id', [id])) await removeImage(i.public_id);
  await audit(req, 'deleted product', p.name);
  res.sendStatus(204);
});
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 8, fields: 5 } });
r.post('/products/:id/images', allow('products.write'), upload.array('images', 8), async (req, res) => {
  const id = idOf(req), p = await getProduct(id);
  if (!req.files?.length) throw badRequest('Choose at least one picture.');
  if (p.images.length + req.files.length > 12) throw badRequest('A product can have up to 12 pictures.');
  for (const [i, f] of req.files.entries()) {
    const s = await storeImage(f.buffer);
    await query('INSERT INTO product_images (product_id, url, public_id, alt, sort_order) VALUES ($1,$2,$3,$4,$5)', [id, s.url, s.publicId, p.name, p.images.length + i]);
  }
  await audit(req, 'added pictures', p.name);
  res.status(201).json({ product: await getProduct(id) });
});
r.put('/products/:id/images', allow('products.write'), async (req, res) => { // order and alt text
  const id = idOf(req), b = parse(z.object({ images: z.array(z.object({ id: uuid, alt: text(200).default('') })).max(12) }), req.body);
  await tx(async (db) => { for (const [i, im] of b.images.entries()) await db.query('UPDATE product_images SET sort_order = $3, alt = $4 WHERE id = $2 AND product_id = $1', [id, im.id, i, im.alt]); });
  res.json({ product: await getProduct(id) });
});
r.delete('/products/:id/images/:imageId', allow('products.write'), async (req, res) => {
  const im = await one('DELETE FROM product_images WHERE id = $1 AND product_id = $2 RETURNING public_id', [parse(uuid, req.params.imageId), idOf(req)]);
  await removeImage(im?.public_id);
  res.json({ product: await getProduct(idOf(req)) });
});

/* ---------- Categories ---------- */
const categorySchema = z.object({ name: text(80, 2), slug: z.string().max(80).default(''), description: text(300).default(''), icon: z.string().regex(/^[a-z-]{2,30}$/).default('leaf'), sort_order: z.coerce.number().int().min(0).max(999).default(0), is_active: z.boolean().default(true) });
const dupe = (err) => { throw err.code === '23505' ? conflict('Please check the highlighted details.', 'validation_failed', { fields: { name: 'There is already a category with this name.' } }) : err; };
r.get('/categories', allow('products.read'), async (_req, res) => res.json({ categories: await rows('SELECT c.*, (SELECT count(*) FROM product_categories pc JOIN products p ON p.id = pc.product_id WHERE pc.category_id = c.id AND p.deleted_at IS NULL)::int AS products FROM categories c ORDER BY sort_order, name') }));
r.post('/categories', allow('products.write'), async (req, res) => {
  const b = parse(categorySchema, req.body);
  const c = await one('INSERT INTO categories (name, slug, description, icon, sort_order, is_active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [b.name, slugify(b.slug || b.name), b.description, b.icon, b.sort_order, b.is_active]).catch(dupe);
  await audit(req, 'added category', b.name); res.status(201).json({ category: c });
});
r.put('/categories/:id', allow('products.write'), async (req, res) => {
  const b = parse(categorySchema, req.body);
  const c = await one('UPDATE categories SET name=$2, slug=$3, description=$4, icon=$5, sort_order=$6, is_active=$7 WHERE id=$1 RETURNING *', [intId(req), b.name, slugify(b.slug || b.name), b.description, b.icon, b.sort_order, b.is_active]).catch(dupe);
  if (!c) throw notFound('Category not found.');
  await audit(req, 'edited category', b.name); res.json({ category: c });
});
r.delete('/categories/:id', allow('products.write'), async (req, res) => {
  const id = intId(req);
  if ((await one('SELECT 1 FROM product_categories pc JOIN products p ON p.id = pc.product_id WHERE category_id = $1 AND p.deleted_at IS NULL LIMIT 1', [id]))) throw conflict('Products still use this category. Move them first, or hide the category.');
  await query('DELETE FROM categories WHERE id = $1', [id]); await audit(req, 'deleted category', id); res.sendStatus(204);
});

/* ---------- Inventory ---------- */
r.get('/inventory', allow('inventory.read'), async (_req, res) => res.json({ items: await rows(`SELECT p.id, p.sku, p.name, p.is_published AS published, i.on_hand, i.reserved, i.on_hand - i.reserved AS available, i.low_stock_threshold AS threshold, i.updated_at FROM products p JOIN inventory i ON i.product_id = p.id WHERE p.deleted_at IS NULL ORDER BY p.name`) }));
r.get('/inventory/movements', allow('inventory.read'), async (req, res) => {
  const b = parse(z.object({ product: uuid.optional(), page }), req.query);
  res.json({ movements: await rows(`SELECT m.*, p.name AS product, a.full_name AS admin, o.reference AS order_reference FROM inventory_movements m JOIN products p ON p.id = m.product_id LEFT JOIN admin_users a ON a.id = m.admin_id LEFT JOIN orders o ON o.id = m.order_id
    WHERE $1::uuid IS NULL OR m.product_id = $1 ORDER BY m.id DESC LIMIT 50 OFFSET $2`, [b.product ?? null, (b.page - 1) * 50]) });
});
r.post('/inventory/:id/adjust', allow('inventory.write'), async (req, res) => {
  const id = idOf(req), b = parse(z.object({ kind: z.enum(['opening', 'restock', 'return', 'correction', 'damaged']), quantity: z.coerce.number().int().min(-100000).max(100000).refine((n) => n !== 0, 'Enter a number other than zero.'), note: text(300).default('') }), req.body);
  if (b.kind === 'damaged' && b.quantity > 0) b.quantity = -b.quantity;
  if (['opening', 'restock', 'return'].includes(b.kind) && b.quantity < 0) throw badRequest('Use "Correction" or "Damaged" to take stock away.', 'validation_failed', { fields: { quantity: 'Enter a positive number.' } });
  const onHand = await tx((db) => inventory.adjust(db, { productId: id, ...b, adminId: req.admin.id }));
  await audit(req, 'adjusted stock', id, b); res.json({ onHand });
});
r.put('/inventory/:id/threshold', allow('inventory.write'), async (req, res) => {
  const b = parse(z.object({ threshold: z.coerce.number().int().min(0).max(10000) }), req.body);
  await query('UPDATE inventory SET low_stock_threshold = $2 WHERE product_id = $1', [idOf(req), b.threshold]); res.sendStatus(204);
});

/* ---------- Orders ---------- */
const orderFilter = z.object({ q: text(80).default(''), status: z.enum(['', 'PENDING', 'PAID', 'FAILED', 'ABANDONED', 'CANCELLED', 'REFUNDED', 'attention']).default(''), fulfilment: z.enum(['', 'unfulfilled', 'processing', 'ready_for_pickup', 'dispatched', 'delivered', 'returned']).default(''), from: z.union([z.literal(''), z.iso.date()]).default(''), to: z.union([z.literal(''), z.iso.date()]).default(''), page });
function orderWhere(f) {
  const w = ['true'], p = []; const add = (sql, v) => { p.push(v); w.push(sql.replaceAll('?', `$${p.length}`)); };
  if (f.q) {
    const digits = normalisePhone(f.q);
    if (/^\d{4,}$/.test(digits)) { p.push(like(f.q), `%${digits}%`); w.push(`(o.reference ILIKE $1 OR o.customer_phone LIKE $2)`); }
    else add('(o.reference ILIKE ? OR o.customer_name ILIKE ? OR o.customer_email ILIKE ? OR EXISTS (SELECT 1 FROM payments y WHERE y.order_id = o.id AND y.reference ILIKE ?))', like(f.q));
  }
  if (f.status === 'attention') w.push('o.needs_attention IS NOT NULL'); else if (f.status) add('o.status = ?', f.status);
  if (f.fulfilment) add('o.fulfilment_status = ?', f.fulfilment);
  if (f.from) add('o.created_at >= ?::date', f.from);
  if (f.to) add('o.created_at < ?::date + 1', f.to);
  return [w.join(' AND '), p];
}
const orderRow = (o) => ({ id: o.id, reference: o.reference, customer: o.customer_name, phone: o.customer_phone, total: toCedis(o.total_pesewas), status: o.status, fulfilment: o.fulfilment_status, method: o.payment_method, attention: o.needs_attention, createdAt: o.created_at });
r.get('/orders', allow('orders.read'), async (req, res) => {
  const f = parse(orderFilter, req.query), [where, p] = orderWhere(f);
  const list = await rows(`SELECT o.*, count(*) OVER()::int AS full_count FROM orders o WHERE ${where} ORDER BY o.created_at DESC LIMIT ${PER_PAGE} OFFSET ${(f.page - 1) * PER_PAGE}`, p);
  res.json({ orders: list.map(orderRow), total: list[0]?.full_count ?? 0, perPage: PER_PAGE });
});
r.get('/orders.csv', allow('orders.read'), async (req, res) => {
  const [where, p] = orderWhere(parse(orderFilter, req.query));
  const list = await rows(`SELECT o.*, (SELECT string_agg(i.quantity || ' x ' || i.product_name, '; ' ORDER BY i.id) FROM order_items i WHERE i.order_id = o.id) AS items, (SELECT string_agg(y.reference, '; ') FROM payments y WHERE y.order_id = o.id) AS refs FROM orders o WHERE ${where} ORDER BY o.created_at DESC LIMIT 20000`, p);
  await audit(req, 'exported orders', `${list.length} orders`);
  sendCsv(res, `orders-${new Date().toISOString().slice(0, 10)}.csv`, ['Reference', 'Date', 'Status', 'Fulfilment', 'Customer', 'Phone', 'Email', 'Delivery', 'Address', 'City', 'Region', 'Items', 'Subtotal GHS', 'Discount GHS', 'Delivery GHS', 'Total GHS', 'Payment method', 'Payment references', 'Paid at'],
    list.map((o) => [o.reference, o.created_at, o.status, o.fulfilment_status, o.customer_name, ` ${o.customer_phone}`, o.customer_email, o.delivery_name, o.delivery_address, o.city, o.region, o.items, toCedis(o.subtotal_pesewas), toCedis(o.discount_pesewas), toCedis(o.delivery_pesewas), toCedis(o.total_pesewas), o.payment_method, o.refs, o.paid_at]));
});
async function orderDetail(id, admin) {
  const o = await one('SELECT * FROM orders WHERE id = $1', [id]);
  if (!o) throw notFound('Order not found.');
  const [items, pays, events] = await Promise.all([orders.itemsOf(id), rows('SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at', [id]), rows('SELECT e.*, a.full_name AS admin FROM order_events e LEFT JOIN admin_users a ON a.id = e.admin_id WHERE order_id = $1 ORDER BY e.id DESC', [id])]);
  return { ...orderRow(o), customerId: o.customer_id, whatsapp: o.customer_whatsapp, email: o.customer_email, deliveryKind: o.delivery_kind, deliveryName: o.delivery_name, address: o.delivery_address, city: o.city, region: o.region, instructions: o.delivery_notes,
    subtotal: toCedis(o.subtotal_pesewas), discount: toCedis(o.discount_pesewas), discountCode: o.discount_code, deliveryFee: toCedis(o.delivery_pesewas), adminNotes: o.admin_notes, stockState: o.stock_state, paidAt: o.paid_at, expiresAt: o.expires_at,
    items: items.map((i) => ({ name: i.product_name, sku: i.sku, quantity: i.quantity, price: toCedis(i.unit_price_pesewas), total: toCedis(i.line_total_pesewas) })),
    payments: can(admin, 'payments.read') ? pays.map((p) => ({ reference: p.reference, provider: p.provider, mode: p.mode, amount: toCedis(p.amount_pesewas), status: p.status, channel: p.channel, reason: p.failure_reason, note: p.provider === 'manual' ? p.provider_id : null, createdAt: p.created_at, paidAt: p.paid_at })) : [],
    events: events.map((e) => ({ message: e.message, admin: e.admin, at: e.created_at })) };
}
const sendOrder = async (req, res) => res.json({ order: await orderDetail(idOf(req), req.admin) });
r.get('/orders/:id', allow('orders.read'), sendOrder);
r.post('/orders/:id/fulfilment', allow('orders.write'), async (req, res) => {
  const b = parse(z.object({ status: z.enum(['unfulfilled', 'processing', 'ready_for_pickup', 'dispatched', 'delivered', 'returned']) }), req.body);
  await orders.setFulfilment(idOf(req), b.status, req.admin.id); await audit(req, 'changed delivery status', req.params.id, b); await sendOrder(req, res);
});
r.post('/orders/:id/delivery-fee', allow('orders.write'), async (req, res) => { const b = parse(z.object({ fee: cedis }), req.body); await orders.setDeliveryFee(idOf(req), b.fee, req.admin.id); await audit(req, 'set delivery fee', req.params.id, b); await sendOrder(req, res); });
r.post('/orders/:id/cancel', allow('orders.write'), async (req, res) => { const b = parse(z.object({ restock: z.boolean().default(false) }), req.body); await orders.cancelOrder(idOf(req), { ...b, adminId: req.admin.id }); await audit(req, 'cancelled order', req.params.id, b); await sendOrder(req, res); });
r.post('/orders/:id/record-payment', allow('payments.write'), async (req, res) => {
  const b = parse(z.object({ channel: z.enum(['cash', 'mobile_money', 'bank_transfer', 'card']), amount: cedis, note: text(200).default('') }), req.body);
  await payments.recordManualPayment({ orderId: idOf(req), channel: b.channel, note: b.note, amountPesewas: b.amount, adminId: req.admin.id }); await audit(req, 'recorded payment', req.params.id, b); await sendOrder(req, res);
});
r.post('/orders/:id/refunded', allow('payments.write'), async (req, res) => { const b = parse(z.object({ note: text(200).default('') }), req.body); await orders.markRefunded(idOf(req), b.note, req.admin.id); await audit(req, 'marked refunded', req.params.id, b); await sendOrder(req, res); });
r.put('/orders/:id/notes', allow('orders.write'), async (req, res) => {
  const b = parse(z.object({ adminNotes: text(2000).default(''), clearAttention: z.boolean().default(false) }), req.body);
  await query('UPDATE orders SET admin_notes = $2, needs_attention = CASE WHEN $3 THEN NULL ELSE needs_attention END WHERE id = $1', [idOf(req), b.adminNotes, b.clearAttention]); await sendOrder(req, res);
});

/* ---------- Payments ---------- */
r.get('/payments', allow('payments.read'), async (req, res) => {
  const f = parse(z.object({ q: text(80).default(''), status: z.enum(['', 'pending', 'successful', 'failed', 'abandoned', 'mismatch', 'refunded']).default(''), page }), req.query);
  const list = await rows(`SELECT y.*, o.reference AS order_reference, o.customer_name, count(*) OVER()::int AS full_count FROM payments y JOIN orders o ON o.id = y.order_id WHERE ($1 = '' OR y.status = $1) AND ($2 = '%%' OR y.reference ILIKE $2 OR o.customer_name ILIKE $2) ORDER BY y.created_at DESC LIMIT ${PER_PAGE} OFFSET ${(f.page - 1) * PER_PAGE}`, [f.status, like(f.q)]);
  res.json({ total: list[0]?.full_count ?? 0, perPage: PER_PAGE, payments: list.map((p) => ({ orderId: p.order_id, orderReference: p.order_reference, customer: p.customer_name, reference: p.reference, provider: p.provider, mode: p.mode, channel: p.channel, amount: toCedis(p.amount_pesewas), status: p.status, reason: p.failure_reason, createdAt: p.created_at })),
    webhooks: await rows('SELECT provider, event, reference, attempts, processed_at, error, received_at FROM payment_webhooks ORDER BY id DESC LIMIT 15') });
});
r.post('/payments/:reference/verify', allow('payments.read'), async (req, res) => res.json(await payments.verifyAndApply(String(req.params.reference))));

/* ---------- Customers ---------- */
r.get('/customers', allow('customers.read'), async (req, res) => {
  const f = parse(z.object({ q: text(80).default(''), page }), req.query), digits = normalisePhone(f.q);
  const list = await rows(`SELECT c.id, c.full_name AS name, c.email, c.phone, c.city, c.region, c.password_hash IS NOT NULL AS registered, c.created_at, count(o.id)::int AS orders, COALESCE(sum(o.total_pesewas) FILTER (WHERE o.status='PAID'),0) AS spent, max(o.created_at) AS last_order, count(*) OVER()::int AS full_count
    FROM customers c LEFT JOIN orders o ON o.customer_id = c.id WHERE $1 = '%%' OR c.full_name ILIKE $1 OR c.email ILIKE $1 OR ($2 <> '' AND c.phone LIKE '%' || $2 || '%') GROUP BY c.id ORDER BY max(o.created_at) DESC NULLS LAST, c.created_at DESC LIMIT ${PER_PAGE} OFFSET ${(f.page - 1) * PER_PAGE}`, [like(f.q), /^\d{4,}$/.test(digits) ? digits : '']);
  res.json({ total: list[0]?.full_count ?? 0, perPage: PER_PAGE, customers: list.map((c) => ({ ...c, spent: toCedis(c.spent) })) });
});
r.get('/customers/:id', allow('customers.read'), async (req, res) => {
  const c = await one('SELECT id, full_name AS name, email, phone, whatsapp, address, city, region, password_hash IS NOT NULL AS registered, email_verified_at IS NOT NULL AS verified, created_at FROM customers WHERE id = $1', [idOf(req)]);
  if (!c) throw notFound('Customer not found.');
  const list = await rows('SELECT * FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 200', [c.id]);
  res.json({ customer: c, orders: list.map(orderRow), spent: toCedis(list.filter((o) => o.status === 'PAID').reduce((s, o) => s + o.total_pesewas, 0)) });
});

/* ---------- Promotions ---------- */
const when = z.union([z.literal('').transform(() => null), z.null(), z.iso.date(), z.iso.datetime({ offset: true })]).default(null);
const maybeInt = z.union([z.literal('').transform(() => null), z.null(), z.coerce.number().int().min(1).max(1e6)]).default(null);
const discountSchema = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/, 'Use 3 to 30 letters, numbers or dashes.'), description: text(200).default(''), kind: z.enum(['percent', 'fixed', 'free_delivery']), percent: maybeInt, amount: price.default(null), minSubtotal: cedis.default(0), maxUses: maybeInt, maxUsesPerCustomer: maybeInt, startsAt: when, endsAt: when, active: z.boolean().default(true) })
  .refine((d) => d.kind !== 'percent' || (d.percent >= 1 && d.percent <= 100), { path: ['percent'], message: 'Enter a number from 1 to 100.' }).refine((d) => d.kind !== 'fixed' || d.amount, { path: ['amount'], message: 'Enter the amount to take off.' }).refine((d) => !d.startsAt || !d.endsAt || d.endsAt >= d.startsAt, { path: ['endsAt'], message: 'The end must be after the start.' });
const discountValues = (d) => [d.code, d.description, d.kind, d.kind === 'percent' ? d.percent : null, d.kind === 'fixed' ? d.amount : null, d.minSubtotal, d.maxUses, d.maxUsesPerCustomer, d.startsAt, d.endsAt?.length === 10 ? `${d.endsAt}T23:59:59Z` : d.endsAt, d.active];
const dupCode = (err) => { throw err.code === '23505' ? conflict('Please check the highlighted details.', 'validation_failed', { fields: { code: 'This code already exists.' } }) : err; };
r.get('/discounts', allow('promotions.read'), async (_req, res) => res.json({ discounts: (await rows(`SELECT d.*, count(u.id)::int AS uses, COALESCE(sum(u.amount_pesewas),0) AS given FROM discounts d LEFT JOIN discount_usage u ON u.discount_id = d.id GROUP BY d.id ORDER BY d.created_at DESC`)).map((d) => ({ id: d.id, code: d.code, description: d.description, kind: d.kind, percent: d.percent, amount: toCedis(d.amount_pesewas), minSubtotal: toCedis(d.min_subtotal_pesewas), maxUses: d.max_uses, maxUsesPerCustomer: d.max_uses_per_customer, startsAt: d.starts_at, endsAt: d.ends_at, active: d.is_active, uses: d.uses, given: toCedis(d.given) })) }));
r.post('/discounts', allow('promotions.write'), async (req, res) => {
  const d = parse(discountSchema, req.body);
  await query('INSERT INTO discounts (code, description, kind, percent, amount_pesewas, min_subtotal_pesewas, max_uses, max_uses_per_customer, starts_at, ends_at, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', discountValues(d)).catch(dupCode);
  await audit(req, 'added discount', d.code); res.status(201).json({ ok: true });
});
r.put('/discounts/:id', allow('promotions.write'), async (req, res) => {
  const d = parse(discountSchema, req.body);
  await query('UPDATE discounts SET code=$2, description=$3, kind=$4, percent=$5, amount_pesewas=$6, min_subtotal_pesewas=$7, max_uses=$8, max_uses_per_customer=$9, starts_at=$10, ends_at=$11, is_active=$12 WHERE id=$1', [idOf(req), ...discountValues(d)]).catch(dupCode);
  await audit(req, 'edited discount', d.code); res.json({ ok: true });
});
r.delete('/discounts/:id', allow('promotions.write'), async (req, res) => {
  if (await one('SELECT 1 FROM discount_usage WHERE discount_id = $1 LIMIT 1', [idOf(req)])) throw conflict('Customers have used this code. Switch it off instead, so your reports stay correct.');
  await query('DELETE FROM discounts WHERE id = $1', [idOf(req)]); await audit(req, 'deleted discount', req.params.id); res.sendStatus(204);
});

/* ---------- Reports ---------- */
const range = z.object({ from: z.iso.date(), to: z.iso.date(), unit: z.enum(['day', 'week', 'month']).default('day'), format: z.enum(['json', 'csv']).default('json') }).refine((v) => v.to >= v.from && (new Date(v.to) - new Date(v.from)) / 864e5 <= 1100, { path: ['to'], message: 'Choose an end date after the start, up to 3 years apart.' });
const money = (list, ...keys) => list.map((x) => { const y = { ...x }; for (const k of keys) y[k] = toCedis(Number(y[k] ?? 0)); return y; });
const REPORTS = {
  sales: async (f) => money(await reports.sales(f.unit, f.from, f.to), 'sales', 'discounts', 'delivery'),
  products: async (f) => money(await reports.productPerformance(f.from, f.to), 'revenue'),
  payments: async (f) => money(await reports.paymentReport(f.from, f.to), 'amount'),
  inventory: async () => money(await reports.inventoryReport(), 'value'),
};
r.get('/reports/:name', allow('reports.read'), async (req, res) => {
  const build = Object.hasOwn(REPORTS, req.params.name) && REPORTS[req.params.name];
  if (!build) throw notFound('Report not found.');
  const f = parse(range, req.query), data = await build(f);
  if (f.format === 'csv') return sendCsv(res, `${req.params.name}-${f.from}-to-${f.to}.csv`, Object.keys(data[0] ?? { empty: '' }), data.map(Object.values));
  res.json({ rows: data });
});

/* ---------- Reviews, messages, subscribers ---------- */
r.get('/reviews', allow('content.read'), async (_req, res) => res.json({ reviews: await rows(`SELECT r.id, r.rating, r.body, r.status, r.created_at, c.full_name AS customer, p.name AS product FROM product_reviews r JOIN customers c ON c.id = r.customer_id JOIN products p ON p.id = r.product_id ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 200`) }));
r.patch('/reviews/:id', allow('content.write'), async (req, res) => { const b = parse(z.object({ status: z.enum(['approved', 'rejected', 'pending']) }), req.body); await query('UPDATE product_reviews SET status = $2 WHERE id = $1', [idOf(req), b.status]); await audit(req, `review ${b.status}`, req.params.id); res.sendStatus(204); });
r.get('/messages', allow('customers.read'), async (_req, res) => res.json({ messages: await rows('SELECT * FROM contact_messages ORDER BY (handled_at IS NULL) DESC, id DESC LIMIT 200') }));
r.patch('/messages/:id', allow('customers.read'), async (req, res) => { const b = parse(z.object({ handled: z.boolean() }), req.body); await query('UPDATE contact_messages SET handled_at = CASE WHEN $2 THEN now() END WHERE id = $1', [intId(req), b.handled]); res.sendStatus(204); });
r.get('/subscribers.csv', allow('customers.read'), async (req, res) => { const l = await rows('SELECT email, created_at, unsubscribe_token FROM newsletter_subscribers WHERE unsubscribed_at IS NULL ORDER BY created_at'); await audit(req, 'exported subscribers', `${l.length}`); sendCsv(res, 'subscribers.csv', ['Email', 'Joined', 'Unsubscribe link'], l.map((s) => [s.email, s.created_at, `${config.siteUrl}/unsubscribe.html#token=${s.unsubscribe_token}`])); });

/* ---------- Website content and settings ---------- */
const link = z.union([z.literal(''), z.string().max(300).regex(/^(https:\/\/|[a-z0-9][\w\-./?=&#%]*$)/i, 'Use a page like shop.html or a full https:// address.')]).default('');
const methods = z.object({ paystack: z.boolean(), hubtel: z.boolean(), whatsapp: z.boolean(), momo: z.boolean(), bank_transfer: z.boolean(), cod: z.boolean() });
const SETTINGS = {
  announcement: ['content', z.object({ enabled: z.boolean(), text: text(200).default(''), link })],
  banners: ['content', z.array(z.object({ title: text(100, 2), text: text(250).default(''), buttonLabel: text(40).default(''), link, enabled: z.boolean().default(true) })).max(8)],
  about: ['content', z.object({ introduction: text(4000).default(''), mission: text(1000).default(''), vision: text(1000).default('') })],
  faq: ['content', z.array(z.object({ question: text(200, 3), answer: text(3000, 3) })).max(60)],
  contact: ['settings', z.object({ businessName: text(120, 2), affiliate: text(150).default(''), address: text(300).default(''), phones: z.array(text(30, 5)).min(1, 'Add at least one phone number.').max(6), whatsapp: z.string().transform(normalisePhone).pipe(z.string().regex(/^\d{10,15}$/, 'Enter the WhatsApp number with its country code.')), email, openingHours: text(300).default('') })],
  payment_methods: ['settings', methods],
  payment_instructions: ['settings', z.object({ momo: text(600).default(''), bank_transfer: text(600).default('') })],
  orders: ['settings', z.object({ onlineHoldMinutes: z.coerce.number().int().min(15).max(1440), manualHoldHours: z.coerce.number().int().min(1).max(336), notifyEmails: z.array(email).max(10) })],
};
r.get('/settings', async (req, res) => {
  const all = Object.fromEntries((await rows('SELECT key, value FROM website_settings')).map((s) => [s.key, s.value]));
  for (const k of Object.keys(all)) if (!SETTINGS[k] || !can(req.admin, `${SETTINGS[k][0]}.read`)) delete all[k];
  res.json({ settings: all, integrations: can(req.admin, 'settings.read') ? { paystack: config.paystack.secretKey ? config.paystack.mode : 'off', hubtel: payments.providers.hubtel.ready(), cloudinary: Boolean(config.cloudinary.apiSecret), email: mailReady, cms: Boolean(config.github.clientSecret), webhookUrl: `${config.apiUrl}/api/webhooks/paystack`, yourAddress: req.ip } : null });
});
r.put('/settings/:key', async (req, res) => {
  const s = Object.hasOwn(SETTINGS, req.params.key) && SETTINGS[req.params.key];
  if (!s) throw notFound('Setting not found.');
  if (!can(req.admin, `${s[0]}.write`)) throw notFound('Your role does not allow this.');
  const value = parse(s[1], req.body.value);
  await saveSetting(req.params.key, value, req.admin.id); await audit(req, 'changed setting', req.params.key); res.json({ value });
});
const zoneSchema = z.object({ name: text(120, 2), kind: z.enum(['delivery', 'pickup']), regions: z.array(z.enum(REGIONS)).default([]), fee: z.union([z.literal('').transform(() => null), z.null(), cedis]).default(null), freeOver: price.default(null), eta: text(100).default(''), instructions: text(400).default(''), active: z.boolean().default(true), sortOrder: z.coerce.number().int().min(0).max(999).default(0) });
const zoneValues = (d) => [d.name, d.kind, d.regions, d.fee, d.freeOver, d.eta, d.instructions, d.active, d.sortOrder];
r.get('/delivery-zones', allow('settings.read'), async (_req, res) => res.json({ regions: REGIONS, zones: (await rows('SELECT * FROM delivery_zones ORDER BY sort_order, id')).map((d) => ({ id: d.id, name: d.name, kind: d.kind, regions: d.regions, fee: toCedis(d.fee_pesewas), freeOver: toCedis(d.free_over_pesewas), eta: d.eta, instructions: d.instructions, active: d.is_active, sortOrder: d.sort_order })) }));
r.post('/delivery-zones', allow('settings.write'), async (req, res) => { const d = parse(zoneSchema, req.body); await query('INSERT INTO delivery_zones (name, kind, regions, fee_pesewas, free_over_pesewas, eta, instructions, is_active, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', zoneValues(d)); await audit(req, 'added delivery option', d.name); res.status(201).json({ ok: true }); });
r.put('/delivery-zones/:id', allow('settings.write'), async (req, res) => { const d = parse(zoneSchema, req.body); await query('UPDATE delivery_zones SET name=$2, kind=$3, regions=$4, fee_pesewas=$5, free_over_pesewas=$6, eta=$7, instructions=$8, is_active=$9, sort_order=$10 WHERE id=$1', [intId(req), ...zoneValues(d)]); await audit(req, 'edited delivery option', d.name, { fee: toCedis(d.fee) }); res.json({ ok: true }); });
r.delete('/delivery-zones/:id', allow('settings.write'), async (req, res) => { await query('DELETE FROM delivery_zones WHERE id = $1', [intId(req)]); await audit(req, 'deleted delivery option', req.params.id); res.sendStatus(204); });

/* ---------- Team ---------- */
r.get('/team', allow('team.manage'), async (_req, res) => res.json({ team: await rows('SELECT a.id, a.full_name AS name, a.email, a.is_active AS active, a.last_login_at, r.name AS role, r.label AS role_label FROM admin_users a JOIN admin_roles r ON r.id = a.role_id ORDER BY a.full_name'), roles: await rows('SELECT name, label FROM admin_roles ORDER BY id'), log: await rows('SELECT l.action, l.target, l.created_at, a.full_name AS admin FROM audit_log l LEFT JOIN admin_users a ON a.id = l.admin_id ORDER BY l.id DESC LIMIT 60') }));
const roleId = async (name) => (await one('SELECT id FROM admin_roles WHERE name = $1', [name]))?.id ?? (() => { throw badRequest('Choose a role.'); })();
r.post('/team', allow('team.manage'), async (req, res) => {
  const b = parse(z.object({ name: text(120, 2), email, role: z.string().max(40), password }), req.body);
  await query('INSERT INTO admin_users (role_id, full_name, email, password_hash, must_change_password) VALUES ($1,$2,$3,$4,true)', [await roleId(b.role), b.name, b.email, await hashPassword(b.password)]).catch((err) => { throw err.code === '23505' ? conflict('Please check the highlighted details.', 'validation_failed', { fields: { email: 'This person is already on the team.' } }) : err; });
  await audit(req, 'added team member', b.email, { role: b.role }); res.status(201).json({ ok: true });
});
r.patch('/team/:id', allow('team.manage'), async (req, res) => {
  const id = idOf(req), b = parse(z.object({ role: z.string().max(40), active: z.boolean() }).partial(), req.body);
  if (id === req.admin.id) throw badRequest('You cannot change your own role or access.');
  if (b.role) await query('UPDATE admin_users SET role_id = $2 WHERE id = $1', [id, await roleId(b.role)]);
  if (b.active !== undefined) await query('UPDATE admin_users SET is_active = $2 WHERE id = $1', [id, b.active]);
  await endAllSessions('admin', id); await audit(req, 'changed team member', id, b); res.json({ ok: true });
});
