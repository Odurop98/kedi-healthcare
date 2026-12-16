import { tx, one } from '../db.js';
import { config } from '../config.js';
import { paystack } from '../providers/paystack.js';
import { hubtel } from '../providers/hubtel.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { formatGhs } from '../lib/money.js';
import * as inventory from './inventory.js';
import { alertAdmins, notifyOrder } from './notifications.js';
import { getSetting } from './settings.js';

export const providers = { paystack, hubtel };

/** The payment methods a customer can really use right now. */
export async function availableMethods() {
  const on = await getSetting('payment_methods', {}), how = await getSetting('payment_instructions', {});
  const list = [];
  if (on.paystack && paystack.ready()) list.push({ id: 'paystack', label: 'Pay online with Paystack', detail: 'Card or Mobile Money', testMode: paystack.mode === 'test' });
  if (on.hubtel && hubtel.ready()) list.push({ id: 'hubtel', label: 'Pay online with Hubtel', detail: 'Card or Mobile Money' });
  if (on.momo && how.momo) list.push({ id: 'momo', label: 'Mobile Money transfer', detail: how.momo });
  if (on.bank_transfer && how.bank_transfer) list.push({ id: 'bank_transfer', label: 'Bank transfer', detail: how.bank_transfer });
  if (on.cod) list.push({ id: 'cod', label: 'Pay on delivery', detail: 'Pay in cash when your order arrives' });
  if (on.whatsapp) list.push({ id: 'whatsapp', label: 'Order on WhatsApp', detail: 'Agree payment with our team in chat' });
  return list;
}

const event = (db, orderId, message, isPublic = false, adminId = null) =>
  db.query('INSERT INTO order_events (order_id, message, is_public, admin_id) VALUES ($1,$2,$3,$4)', [orderId, message, isPublic, adminId]);
const flag = async (db, order, reason) => {
  await db.query("UPDATE orders SET needs_attention = concat_ws(' ', needs_attention, $2::text) WHERE id = $1", [order.id, reason]);
  await alertAdmins(db, 'payment_problem', `Order ${order.reference}: ${reason}`, `#/orders/${order.id}`);
};

/** Opens a checkout page for an order that is still waiting for payment. */
export async function startPayment(orderId) {
  const order = await one('SELECT * FROM orders WHERE id = $1', [orderId]);
  const provider = providers[order?.payment_method];
  if (!provider) throw badRequest('This order is not paid online.');
  if (order.status === 'PAID') throw conflict('This order is already paid.', 'already_paid');
  if (order.status !== 'PENDING' || order.stock_state !== 'reserved') throw conflict('This order has expired. Please place it again.', 'order_expired');
  if (!provider.ready()) throw badRequest('Online payment is not available yet.', 'payments_off');

  // Reusing an open checkout page keeps one order to one charge.
  const open = await one(`SELECT * FROM payments WHERE order_id = $1 AND status = 'pending' AND checkout_url IS NOT NULL AND created_at > now() - interval '30 minutes' ORDER BY created_at DESC LIMIT 1`, [order.id]);
  if (open) return { checkoutUrl: open.checkout_url, reference: open.reference };

  const payment = await tx(async (db) => {
    await db.query('SELECT 1 FROM orders WHERE id = $1 FOR UPDATE', [order.id]);
    const { rows: [{ n }] } = await db.query('SELECT count(*)::int + 1 AS n FROM payments WHERE order_id = $1', [order.id]);
    return (await db.query('INSERT INTO payments (order_id, provider, mode, reference, amount_pesewas) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [order.id, provider.name, provider.mode, `${order.reference}-P${n}`, order.total_pesewas])).rows[0];
  });
  try {
    const { checkoutUrl } = await provider.start({
      reference: payment.reference, amountPesewas: payment.amount_pesewas, order,
      email: order.customer_email, callbackUrl: `${config.siteUrl}/order.html?order=${order.reference}`, cancelUrl: `${config.siteUrl}/order.html?order=${order.reference}&cancelled=1`,
    });
    await one('UPDATE payments SET checkout_url = $2 WHERE id = $1 RETURNING id', [payment.id, checkoutUrl]);
    return { checkoutUrl, reference: payment.reference };
  } catch (err) {
    await one("UPDATE payments SET status = 'failed', failure_reason = $2 WHERE id = $1 AND status = 'pending' RETURNING id", [payment.id, err.message]);
    throw err;
  }
}

/** Marks an order paid inside the caller's transaction. The order row must already be locked. */
async function settle(db, order, payment, adminId = null) {
  if (order.status === 'PAID') return flag(db, order, `Paid twice. Refund ${formatGhs(payment.amount_pesewas)} (${payment.reference}).`);
  const closed = order.status === 'CANCELLED' || order.status === 'REFUNDED';
  const stocked = closed ? false : await inventory.commit(db, order, adminId);
  await db.query("UPDATE orders SET status = 'PAID', paid_at = now(), expires_at = NULL WHERE id = $1", [order.id]);
  order.status = 'PAID';
  await event(db, order.id, `Payment of ${formatGhs(payment.amount_pesewas)} confirmed`, true, adminId);
  if (closed) await flag(db, order, 'Payment arrived after the order was cancelled. Refund it or restart the order.');
  else if (!stocked) await flag(db, order, 'Payment arrived late and some items are now out of stock. Restock or refund.');
  const { rows: items } = await db.query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id', [order.id]);
  await notifyOrder(db, 'paid', order, items);
}

/**
 * The only place an online payment changes an order. `result` must come from the provider itself:
 * a signed webhook or a server-to-server verify call. Calling it twice with the same result changes nothing.
 */
export async function applyResult(result) {
  return tx(async (db) => {
    const { rows: [found] } = await db.query('SELECT order_id FROM payments WHERE reference = $1', [result.reference]);
    if (!found) throw notFound('No payment has this reference.');
    const { rows: [order] } = await db.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [found.order_id]);
    const { rows: [payment] } = await db.query('SELECT * FROM payments WHERE reference = $1 FOR UPDATE', [result.reference]);

    if (result.status === 'refunded') {
      if (payment.status !== 'refunded') {
        await db.query("UPDATE payments SET status = 'refunded' WHERE id = $1", [payment.id]);
        const other = (await db.query("SELECT 1 FROM payments WHERE order_id = $1 AND status = 'successful'", [order.id])).rowCount;
        if (!other && order.status === 'PAID') await db.query("UPDATE orders SET status = 'REFUNDED' WHERE id = $1", [order.id]);
        await event(db, order.id, `Payment ${payment.reference} refunded`, true);
      }
      return { order: order.reference, status: 'refunded' };
    }
    if (['successful', 'refunded', 'mismatch'].includes(payment.status)) return { order: order.reference, status: payment.status, duplicate: true };

    if (result.status === 'successful') {
      if (result.amount !== payment.amount_pesewas || result.currency !== payment.currency) {
        const reason = `Amount mismatch: expected ${formatGhs(payment.amount_pesewas)}, provider reported ${result.currency} ${(result.amount / 100).toFixed(2)}.`;
        await db.query("UPDATE payments SET status = 'mismatch', failure_reason = $2, provider_id = $3 WHERE id = $1", [payment.id, reason, result.providerId]);
        await flag(db, order, reason);
        return { order: order.reference, status: 'mismatch' };
      }
      await db.query("UPDATE payments SET status = 'successful', channel = $2, provider_id = $3, paid_at = now(), failure_reason = NULL WHERE id = $1", [payment.id, result.channel, result.providerId]);
      await settle(db, order, payment);
      return { order: order.reference, status: 'successful' };
    }
    if ((result.status === 'failed' || result.status === 'abandoned') && payment.status !== result.status) {
      await db.query('UPDATE payments SET status = $2, failure_reason = $3 WHERE id = $1', [payment.id, result.status, result.message]);
      await event(db, order.id, `Payment ${payment.reference} ${result.status}${result.message ? `: ${result.message}` : ''}`);
    }
    return { order: order.reference, status: result.status };
  });
}

export async function verifyAndApply(reference) {
  const payment = await one('SELECT * FROM payments WHERE reference = $1', [reference]);
  if (!payment || !providers[payment.provider]) throw notFound('No payment has this reference.');
  if (['successful', 'refunded', 'mismatch'].includes(payment.status)) return { status: payment.status };
  return applyResult(await providers[payment.provider].verify(reference));
}

/** Cash, Mobile Money or bank money that an administrator has seen arrive. */
export async function recordManualPayment({ orderId, channel, note, adminId, amountPesewas }) {
  return tx(async (db) => {
    const { rows: [order] } = await db.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
    if (!order) throw notFound('Order not found.');
    if (order.status === 'PAID') throw conflict('This order is already paid.');
    if (order.status === 'CANCELLED' || order.status === 'REFUNDED') throw conflict('This order is closed. Ask the customer to order again.');
    if (amountPesewas !== order.total_pesewas) throw badRequest(`The amount must equal the order total of ${formatGhs(order.total_pesewas)}.`);
    const { rows: [{ n }] } = await db.query('SELECT count(*)::int + 1 AS n FROM payments WHERE order_id = $1', [order.id]);
    const { rows: [payment] } = await db.query(`INSERT INTO payments (order_id, provider, mode, reference, amount_pesewas, status, channel, provider_id, paid_at)
      VALUES ($1,'manual','manual',$2,$3,'successful',$4,$5,now()) RETURNING *`, [order.id, `${order.reference}-P${n}`, order.total_pesewas, channel, note || null]);
    await settle(db, order, payment, adminId);
    return payment;
  });
}
