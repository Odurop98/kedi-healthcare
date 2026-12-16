import { tx, one, rows, query } from '../db.js';
import { randomToken, sha256, readableCode, safeEqual } from '../lib/security.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import { toCedis } from '../lib/money.js';
import { orderMessage, whatsappUrl } from '../lib/whatsapp.js';
import { PRODUCT_SELECT, stockStatus } from './catalogue.js';
import * as inventory from './inventory.js';
import { notifyOrder, alertAdmins } from './notifications.js';
import { availableMethods, providers, verifyAndApply } from './payments.js';
import { getSetting } from './settings.js';

const event = (db, orderId, message, isPublic = false, adminId = null) =>
  db.query('INSERT INTO order_events (order_id, message, is_public, admin_id) VALUES ($1,$2,$3,$4)', [orderId, message, isPublic, adminId]);

/** Looks every item up in the database. Prices sent by the browser are ignored completely. */
async function priceItems(db, requested) {
  const merged = new Map();
  for (const r of requested) merged.set(r.id, (merged.get(r.id) ?? 0) + r.quantity);
  const { rows: found } = await db.query(`${PRODUCT_SELECT} WHERE p.sku = ANY($1) AND p.is_published AND p.deleted_at IS NULL`, [[...merged.keys()]]);
  const gone = [...merged.keys()].filter((id) => !found.some((p) => p.sku === id && p.price_pesewas != null));
  if (gone.length) throw conflict('Some products in your cart can no longer be bought online. Remove them to continue.', 'product_unavailable', { items: gone.map((id) => ({ id, available: 0 })) });
  return found.map((p) => {
    const quantity = merged.get(p.sku);
    if (quantity > 50) throw badRequest(`Please contact us to order more than 50 of ${p.name}.`, 'quantity_too_high');
    return { product_id: p.id, sku: p.sku, product_name: p.name, unit_price_pesewas: p.price_pesewas, quantity, stock: stockStatus(p) };
  });
}

async function priceDiscount(db, code, subtotal, phone, lock = false) {
  if (!code) return null;
  const fail = (m) => { throw badRequest(m, 'discount_invalid', { fields: { discountCode: m } }); };
  const { rows: [d] } = await db.query(`SELECT * FROM discounts WHERE upper(code) = upper($1) ${lock ? 'FOR UPDATE' : ''}`, [code]);
  const now = new Date();
  if (!d || !d.is_active || (d.starts_at && d.starts_at > now)) fail('This discount code is not valid.');
  if (d.ends_at && d.ends_at < now) fail('This discount code has expired.');
  if (subtotal < d.min_subtotal_pesewas) fail(`Spend at least GHS ${(d.min_subtotal_pesewas / 100).toFixed(2)} to use this code.`);
  const { rows: [used] } = await db.query('SELECT count(*)::int AS total, count(*) FILTER (WHERE customer_phone = $2)::int AS mine FROM discount_usage WHERE discount_id = $1', [d.id, phone ?? '']);
  if (d.max_uses && used.total >= d.max_uses) fail('This discount code has been used up.');
  if (phone && d.max_uses_per_customer && used.mine >= d.max_uses_per_customer) fail('You have already used this discount code.');
  return d;
}

function totals(subtotal, discount, zone) {
  const off = !discount ? 0 : discount.kind === 'percent' ? Math.round((subtotal * discount.percent) / 100) : discount.kind === 'fixed' ? Math.min(subtotal, discount.amount_pesewas) : 0;
  let delivery = zone?.fee_pesewas ?? null;
  if (zone && ((discount?.kind === 'free_delivery') || (zone.free_over_pesewas && subtotal - off >= zone.free_over_pesewas))) delivery = 0;
  return { off, delivery, total: subtotal - off + (delivery ?? 0) };
}
const findZone = async (db, id) => (await db.query('SELECT * FROM delivery_zones WHERE id = $1 AND is_active', [id])).rows[0];

/** What the cart will cost, worked out by the server. Nothing is saved. */
export async function quote({ items, discountCode, zoneId, phone }) {
  const db = { query };
  const priced = await priceItems(db, items);
  const subtotal = priced.reduce((s, i) => s + i.unit_price_pesewas * i.quantity, 0);
  let discount = null, discountError = null;
  try { discount = await priceDiscount(db, discountCode, subtotal, phone); } catch (e) { if (!(e instanceof AppError)) throw e; discountError = e.message; }
  const t = totals(subtotal, discount, zoneId ? await findZone(db, zoneId) : null);
  return {
    items: priced.map((i) => ({ id: i.sku, name: i.product_name, price: toCedis(i.unit_price_pesewas), quantity: i.quantity, lineTotal: toCedis(i.unit_price_pesewas * i.quantity), stockStatus: i.stock })),
    subtotal: toCedis(subtotal), discount: toCedis(t.off), discountCode: discount?.code ?? null, discountError, delivery: toCedis(t.delivery), total: toCedis(t.total), currency: 'GHS',
  };
}

async function findOrCreateGuest(db, c) {
  const { rows: [known] } = await db.query(`SELECT id FROM customers WHERE password_hash IS NULL AND phone = $1 AND lower(COALESCE(email,'')) = $2 LIMIT 1`, [c.phone, c.email]);
  if (known) return known.id;
  return (await db.query('INSERT INTO customers (full_name, email, phone, whatsapp, address, region, city) VALUES ($1,NULLIF($2,\'\'),$3,$4,$5,$6,$7) RETURNING id',
    [c.fullName, c.email, c.phone, c.whatsapp, c.address, c.region, c.city])).rows[0].id;
}

export async function createOrder(input, customer) {
  const methods = await availableMethods();
  if (!methods.some((m) => m.id === input.paymentMethod)) throw badRequest('This payment method is not available. Please choose another.', 'method_unavailable');
  const online = Boolean(providers[input.paymentMethod]);
  if (online && !input.customer.email) throw badRequest('Please check the highlighted details.', 'validation_failed', { fields: { 'customer.email': 'An email address is needed to pay online.' } });
  const hold = await getSetting('orders', {});

  const again = input.idempotencyKey && await one('SELECT * FROM orders WHERE idempotency_key = $1', [input.idempotencyKey]);
  if (again) return resume(again, input);

  // The token is derived from the browser's own random key when there is one, so a repeated request returns the same link.
  const token = input.idempotencyKey ? sha256(`order:${input.idempotencyKey}`) : randomToken();
  try {
    const result = await tx(async (db) => {
      const items = await priceItems(db, input.items);
      const zone = await findZone(db, input.delivery.zoneId);
      if (!zone) throw badRequest('Please choose a delivery option.', 'validation_failed', { fields: { 'delivery.zoneId': 'Please choose a delivery option.' } });
      const c = { ...input.customer, ...input.delivery };
      if (zone.kind === 'delivery') {
        const fields = {};
        if (!c.address) fields['delivery.address'] = 'Please enter a delivery address.';
        if (!c.city) fields['delivery.city'] = 'Please enter a city or town.';
        if (!c.region) fields['delivery.region'] = 'Please choose a region.';
        else if (zone.regions.length && !zone.regions.includes(c.region)) fields['delivery.region'] = `${zone.name} does not cover ${c.region}.`;
        if (Object.keys(fields).length) throw badRequest('Please check the highlighted details.', 'validation_failed', { fields });
      }
      const subtotal = items.reduce((s, i) => s + i.unit_price_pesewas * i.quantity, 0);
      const discount = await priceDiscount(db, input.discountCode, subtotal, c.phone, true);
      const t = totals(subtotal, discount, zone);
      if (t.total <= 0) throw badRequest('The order total must be more than zero.');
      await inventory.reserve(db, items);

      const customerId = customer?.id ?? await findOrCreateGuest(db, c);
      const day = new Date().toISOString().slice(2, 10).replaceAll('-', '');
      const { rows: [order] } = await db.query(`INSERT INTO orders (reference, access_token_hash, idempotency_key, customer_id, customer_name, customer_phone, customer_whatsapp, customer_email,
          delivery_zone_id, delivery_kind, delivery_name, delivery_address, region, city, delivery_notes, subtotal_pesewas, discount_pesewas, delivery_pesewas, total_pesewas, discount_code, payment_method, expires_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21, now() + make_interval(mins => $22)) RETURNING *`,
        [`KHG-${day}-${readableCode(6)}`, sha256(token), input.idempotencyKey ?? null, customerId, c.fullName, c.phone, c.whatsapp, c.email,
          zone.id, zone.kind, zone.name, c.address, c.region, c.city, c.instructions, subtotal, t.off, t.delivery, t.total, discount?.code ?? null, input.paymentMethod,
          online ? hold.onlineHoldMinutes ?? 60 : (hold.manualHoldHours ?? 48) * 60]);
      for (const i of items)
        await db.query('INSERT INTO order_items (order_id, product_id, product_name, sku, unit_price_pesewas, quantity) VALUES ($1,$2,$3,$4,$5,$6)',
          [order.id, i.product_id, i.product_name, i.sku, i.unit_price_pesewas, i.quantity]);
      if (discount) await db.query('INSERT INTO discount_usage (discount_id, order_id, customer_phone, amount_pesewas) VALUES ($1,$2,$3,$4)', [discount.id, order.id, c.phone, t.off]);
      await event(db, order.id, 'Order received', true);
      if (!online) await notifyOrder(db, 'placed', order, items);
      return { order, items };
    });
    return respond(result.order, result.items, token);
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'orders_idempotency_key_key') return resume(await one('SELECT * FROM orders WHERE idempotency_key = $1', [input.idempotencyKey]), input);
    throw err;
  }
}

async function resume(order, input) {
  if (order.customer_phone !== input.customer.phone) throw conflict('Please refresh the page and try again.', 'stale_checkout');
  return respond(order, await itemsOf(order.id), sha256(`order:${input.idempotencyKey}`));
}
export const itemsOf = (orderId) => rows('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id', [orderId]);
async function respond(order, items, token) {
  const contact = await getSetting('contact', {});
  return { id: order.id, online: Boolean(providers[order.payment_method]), reference: order.reference, accessToken: token, total: toCedis(order.total_pesewas),
    whatsappUrl: whatsappUrl(contact.whatsapp, orderMessage(order, items)) };
}

export async function publicOrder(order) {
  const [items, events, contact, how] = await Promise.all([itemsOf(order.id),
    rows('SELECT message, created_at FROM order_events WHERE order_id = $1 AND is_public ORDER BY created_at, id', [order.id]), getSetting('contact', {}), getSetting('payment_instructions', {})]);
  return {
    reference: order.reference, status: order.status, fulfilmentStatus: order.fulfilment_status, paymentMethod: order.payment_method, createdAt: order.created_at, paidAt: order.paid_at,
    customerName: order.customer_name, delivery: { kind: order.delivery_kind, name: order.delivery_name, address: order.delivery_address, city: order.city, region: order.region },
    items: items.map((i) => ({ id: i.sku, name: i.product_name, quantity: i.quantity, price: toCedis(i.unit_price_pesewas), lineTotal: toCedis(i.line_total_pesewas) })),
    subtotal: toCedis(order.subtotal_pesewas), discount: toCedis(order.discount_pesewas), deliveryFee: toCedis(order.delivery_pesewas), total: toCedis(order.total_pesewas),
    canPay: Boolean(providers[order.payment_method]) && order.status === 'PENDING' && order.stock_state === 'reserved',
    paymentInstructions: how[order.payment_method] ?? '', whatsappUrl: whatsappUrl(contact.whatsapp, orderMessage(order, items)), events,
  };
}

/** Opens an order for its signed-in owner, or for a guest holding the private link. */
export async function openOrder(reference, { token, customer }) {
  const order = await one('SELECT * FROM orders WHERE reference = $1', [String(reference).toUpperCase()]);
  const allowed = order && ((customer && order.customer_id === customer.id) || (token && safeEqual(sha256(token), order.access_token_hash)));
  if (!allowed) throw notFound('We could not open this order. Check the reference, or use the tracking page with your phone number.');
  return order;
}
export async function trackOrder(reference, phone) {
  const order = await one('SELECT * FROM orders WHERE reference = $1 AND $2 IN (customer_phone, customer_whatsapp)', [reference.toUpperCase(), phone]);
  if (!order) throw notFound('No order matches this reference and phone number.');
  const full = await publicOrder(order);
  // Tracking needs only a reference and phone, so the address and name stay private.
  return { reference: full.reference, status: full.status, fulfilmentStatus: full.fulfilmentStatus, createdAt: full.createdAt, deliveryName: full.delivery.name, items: full.items.map(({ name, quantity }) => ({ name, quantity })), total: full.total, events: full.events };
}

async function locked(db, id) {
  const { rows: [order] } = await db.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id]);
  if (!order) throw notFound('Order not found.');
  return order;
}
const freeDiscount = (db, order) => db.query('DELETE FROM discount_usage WHERE order_id = $1', [order.id]);

export const setFulfilment = (id, next, adminId) => tx(async (db) => {
  const order = await locked(db, id);
  if (['CANCELLED', 'REFUNDED', 'ABANDONED', 'FAILED'].includes(order.status) && next !== 'returned') throw conflict('This order is closed, so its delivery status cannot change.');
  if (providers[order.payment_method] && order.status !== 'PAID') throw conflict('Wait for the online payment before preparing this order.');
  if (next === order.fulfilment_status) return order;
  if (['dispatched', 'delivered', 'ready_for_pickup'].includes(next) && !(await inventory.commit(db, order, adminId))) throw conflict('There is not enough stock for this order. Add stock first.', 'out_of_stock');
  if (next === 'returned') await inventory.restock(db, order, adminId);
  await db.query('UPDATE orders SET fulfilment_status = $2, expires_at = NULL WHERE id = $1', [id, next]);
  const label = { unfulfilled: 'Order reopened', processing: 'Preparing your order', ready_for_pickup: 'Ready to collect', dispatched: 'Sent out for delivery', delivered: 'Delivered', returned: 'Order returned' }[next];
  await event(db, id, label, true, adminId);
  await notifyOrder(db, next, order, (await db.query('SELECT * FROM order_items WHERE order_id = $1', [id])).rows);
  return { ...order, fulfilment_status: next };
});

export const cancelOrder = (id, { restock, adminId }) => tx(async (db) => {
  const order = await locked(db, id);
  if (['CANCELLED', 'REFUNDED'].includes(order.status)) throw conflict('This order is already closed.');
  const wasPaid = order.status === 'PAID';
  await inventory.release(db, order);
  if (restock) await inventory.restock(db, order, adminId);
  await freeDiscount(db, order);
  await db.query("UPDATE orders SET status = 'CANCELLED', expires_at = NULL WHERE id = $1", [id]);
  await event(db, id, 'Order cancelled', true, adminId);
  if (wasPaid) await db.query('UPDATE orders SET needs_attention = $2 WHERE id = $1', [id, 'Cancelled after payment. Refund the customer, then mark it refunded.']);
  await notifyOrder(db, 'cancelled', order, (await db.query('SELECT * FROM order_items WHERE order_id = $1', [id])).rows);
});

export const markRefunded = (id, note, adminId) => tx(async (db) => {
  const order = await locked(db, id);
  const { rowCount } = await db.query("UPDATE payments SET status = 'refunded' WHERE order_id = $1 AND status = 'successful'", [id]);
  if (!rowCount) throw conflict('This order has no successful payment to refund.');
  await db.query("UPDATE orders SET status = 'REFUNDED', needs_attention = NULL WHERE id = $1", [id]);
  await event(db, id, `Refund recorded${note ? `: ${note}` : ''}`, false, adminId);
  await event(db, id, 'Payment refunded', true, adminId);
  return order;
});

/** Sets the fee agreed with the customer for an unpaid order whose zone had no fixed charge. */
export const setDeliveryFee = (id, fee, adminId) => tx(async (db) => {
  const order = await locked(db, id);
  if (order.status !== 'PENDING') throw conflict('The delivery fee can only change while the order is unpaid.');
  if ((await db.query("SELECT 1 FROM payments WHERE order_id = $1 AND status = 'pending'", [id])).rowCount) throw conflict('An online payment is already open for this order, so its total cannot change.');
  await db.query('UPDATE orders SET delivery_pesewas = $2, total_pesewas = subtotal_pesewas - discount_pesewas + $2 WHERE id = $1', [id, fee]);
  await event(db, id, `Delivery fee set to GHS ${(fee / 100).toFixed(2)}`, true, adminId);
});

/** Gives held stock back when an unpaid order runs out of time. Asks the payment provider first. */
export async function expireOrders() {
  const due = await rows("SELECT * FROM orders WHERE status = 'PENDING' AND stock_state = 'reserved' AND expires_at < now() ORDER BY expires_at LIMIT 50");
  for (const o of due) {
    try {
      if (providers[o.payment_method])
        for (const p of await rows("SELECT reference FROM payments WHERE order_id = $1 AND status = 'pending'", [o.id])) await verifyAndApply(p.reference);
      await tx(async (db) => {
        const order = await locked(db, o.id);
        if (order.status !== 'PENDING' || order.stock_state !== 'reserved' || !order.expires_at || order.expires_at > new Date()) return;
        await inventory.release(db, order);
        await freeDiscount(db, order);
        const { rows: pays } = await db.query('SELECT status FROM payments WHERE order_id = $1', [order.id]);
        const status = pays.length && pays.every((p) => p.status === 'failed') ? 'FAILED' : 'ABANDONED';
        await db.query("UPDATE payments SET status = 'abandoned' WHERE order_id = $1 AND status = 'pending'", [order.id]);
        await db.query('UPDATE orders SET status = $2 WHERE id = $1', [order.id, status]);
        await event(db, order.id, 'Order expired because no payment was received', true);
        if (!providers[order.payment_method]) await alertAdmins(db, 'order_expired', `Order ${order.reference} expired without payment`, `#/orders/${order.id}`);
      });
    } catch (err) {
      console.error(`Could not expire order ${o.reference}:`, err.message); // tried again on the next run
    }
  }
}
