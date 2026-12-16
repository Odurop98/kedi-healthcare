import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { query, rows } from '../db.js';
import { getSetting } from './settings.js';
import { formatGhs } from '../lib/money.js';

const smtp = config.mail.smtpUrl ? nodemailer.createTransport(config.mail.smtpUrl) : null;
export const mailReady = Boolean(config.mail.from && (smtp || config.mail.resendKey));

/** Emails are written to the database first and sent afterwards, so a mail outage never blocks an order. */
export const queueEmail = (db, kind, to, subject, body) =>
  db.query('INSERT INTO notifications (kind, recipient, subject, body, status) VALUES ($1,$2,$3,$4,$5)',
    [kind, to, subject, !mailReady && config.production && kind.startsWith('account_') ? '' : body, mailReady ? 'queued' : 'not_configured']);

export const alertAdmins = (db, kind, message, link = '') =>
  db.query('INSERT INTO admin_alerts (kind, message, link) VALUES ($1,$2,$3)', [kind, message, link]);

async function adminEmails(db) {
  const extra = (await getSetting('orders', {}, db))?.notifyEmails ?? [];
  return extra.length ? extra : [(await getSetting('contact', {}, db))?.email].filter(Boolean);
}

const itemLines = (items) => items.map((i) => `${i.quantity} x ${i.product_name}: ${formatGhs(i.unit_price_pesewas * i.quantity)}`).join('\n');
const totals = (o) => [
  `Subtotal: ${formatGhs(o.subtotal_pesewas)}`,
  o.discount_pesewas ? `Discount: -${formatGhs(o.discount_pesewas)}` : null,
  `Delivery: ${o.delivery_pesewas == null ? 'to be confirmed' : formatGhs(o.delivery_pesewas)}`,
  `Total: ${formatGhs(o.total_pesewas)}${o.delivery_pesewas == null ? ' plus delivery' : ''}`].filter(Boolean).join('\n');

export async function notifyOrder(db, event, order, items) {
  const track = `${config.siteUrl}/track.html?reference=${encodeURIComponent(order.reference)}`;
  const sign = '\n\nKEDI Healthcare Ghana\nAffiliated with Kayibue Herbal and Alternative Hospital';
  const copy = {
    placed: [`We have your order ${order.reference}`, `Thank you, ${order.customer_name}. We have received your order and will contact you to confirm payment and delivery.`],
    paid: [`Payment received for order ${order.reference}`, `Thank you, ${order.customer_name}. Your payment has been confirmed and we are preparing your order.`],
    dispatched: [`Order ${order.reference} is on its way`, `Hello ${order.customer_name}, your order has been sent out for delivery.`],
    ready_for_pickup: [`Order ${order.reference} is ready to collect`, `Hello ${order.customer_name}, your order is ready. Collect it from: ${order.delivery_name}.`],
    cancelled: [`Order ${order.reference} was cancelled`, `Hello ${order.customer_name}, your order has been cancelled. Please contact us if you did not expect this.`],
  }[event];
  if (copy && order.customer_email)
    await queueEmail(db, `order_${event}`, order.customer_email, copy[0], `${copy[1]}\n\n${itemLines(items)}\n\n${totals(order)}\n\nFollow your order: ${track}${sign}`);
  if (event === 'placed' || event === 'paid') {
    const what = event === 'paid' ? 'Paid order' : 'New order';
    await alertAdmins(db, `order_${event}`, `${what} ${order.reference} from ${order.customer_name}, ${formatGhs(order.total_pesewas)}`, `#/orders/${order.id}`);
    for (const to of await adminEmails(db))
      await queueEmail(db, `admin_order_${event}`, to, `${what}: ${order.reference}, ${formatGhs(order.total_pesewas)}`,
        `${order.customer_name}\n+${order.customer_phone}\n${[order.delivery_name, order.delivery_address, order.city, order.region].filter(Boolean).join(', ')}\n${order.delivery_notes}\n\n${itemLines(items)}\n\n${totals(order)}\nPayment method: ${order.payment_method}\n\nOpen: ${config.siteUrl}/admin/#/orders/${order.id}`);
  }
}

async function send(n) {
  if (smtp) return smtp.sendMail({ from: config.mail.from, to: n.recipient, subject: n.subject, text: n.body });
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${config.mail.resendKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `kedi-${n.id}` },
    body: JSON.stringify({ from: config.mail.from, to: [n.recipient], subject: n.subject, text: n.body }),
  });
  if (!res.ok) throw new Error(`Email service answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export async function sendQueuedEmails() {
  if (!mailReady) return;
  // Moving next_try_at first means two servers never send the same email.
  const batch = await rows(`UPDATE notifications SET attempts = attempts + 1, next_try_at = now() + interval '5 minutes' * (attempts + 1)
    WHERE id IN (SELECT id FROM notifications WHERE status = 'queued' AND next_try_at <= now() ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED) RETURNING *`);
  for (const n of batch) {
    try {
      await send(n);
      await query(`UPDATE notifications SET status = 'sent', sent_at = now(), error = NULL,
        body = CASE WHEN kind LIKE 'account_%' THEN '' ELSE body END WHERE id = $1`, [n.id]);
    } catch (err) {
      await query('UPDATE notifications SET status = $2, error = $3 WHERE id = $1', [n.id, n.attempts >= 5 ? 'failed' : 'queued', err.message]);
    }
  }
}
