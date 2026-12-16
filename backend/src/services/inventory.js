import { conflict, badRequest } from '../lib/errors.js';
import { alertAdmins } from './notifications.js';

/** Rows are always locked in the same order, so two busy checkouts cannot deadlock. */
export const lockStock = async (db, productIds) =>
  new Map((await db.query('SELECT * FROM inventory WHERE product_id = ANY($1::uuid[]) ORDER BY product_id FOR UPDATE', [productIds])).rows.map((r) => [r.product_id, r]));

export async function reserve(db, items) {
  const stock = await lockStock(db, items.map((i) => i.product_id));
  const short = items.filter((i) => { const s = stock.get(i.product_id); return !s || s.on_hand - s.reserved < i.quantity; });
  if (short.length) {
    throw conflict(short.map((i) => {
      const s = stock.get(i.product_id), left = s ? s.on_hand - s.reserved : 0;
      return left > 0 ? `Only ${left} of ${i.product_name} left.` : `${i.product_name} is out of stock.`;
    }).join(' '), 'out_of_stock', { items: short.map((i) => ({ id: i.sku, available: Math.max(0, (stock.get(i.product_id)?.on_hand ?? 0) - (stock.get(i.product_id)?.reserved ?? 0)) })) });
  }
  for (const i of items) await db.query('UPDATE inventory SET reserved = reserved + $2 WHERE product_id = $1', [i.product_id, i.quantity]);
}

const orderItems = async (db, orderId) =>
  (await db.query('SELECT * FROM order_items WHERE order_id = $1 AND product_id IS NOT NULL ORDER BY product_id', [orderId])).rows;
const setState = (db, order, state) => { order.stock_state = state; return db.query('UPDATE orders SET stock_state = $2 WHERE id = $1', [order.id, state]); };

export async function release(db, order) {
  if (order.stock_state !== 'reserved') return;
  const items = await orderItems(db, order.id);
  await lockStock(db, items.map((i) => i.product_id));
  for (const i of items) await db.query('UPDATE inventory SET reserved = reserved - $2 WHERE product_id = $1', [i.product_id, i.quantity]);
  await setState(db, order, 'released');
}

/** Takes sold items out of stock. Returns false if a late payment arrived after the stock was given away. */
export async function commit(db, order, adminId = null) {
  if (order.stock_state === 'committed') return true;
  const items = await orderItems(db, order.id);
  const stock = await lockStock(db, items.map((i) => i.product_id));
  const held = order.stock_state === 'reserved';
  if (!held && items.some((i) => { const s = stock.get(i.product_id); return !s || s.on_hand - s.reserved < i.quantity; })) return false;
  for (const i of items) {
    const { rows: [s] } = await db.query('UPDATE inventory SET on_hand = on_hand - $2, reserved = reserved - $3 WHERE product_id = $1 RETURNING *',
      [i.product_id, i.quantity, held ? i.quantity : 0]);
    await db.query("INSERT INTO inventory_movements (product_id, kind, quantity, balance_after, order_id, admin_id, note) VALUES ($1,'sale',$2,$3,$4,$5,$6)",
      [i.product_id, -i.quantity, s.on_hand, order.id, adminId, `Order ${order.reference}`]);
    if (s.on_hand <= s.low_stock_threshold && s.on_hand + i.quantity > s.low_stock_threshold)
      await alertAdmins(db, 'low_stock', s.on_hand ? `${i.product_name} is running low: ${s.on_hand} left` : `${i.product_name} is out of stock`, '#/inventory');
  }
  await setState(db, order, 'committed');
  return true;
}

export async function restock(db, order, adminId) {
  if (order.stock_state !== 'committed') return;
  const items = await orderItems(db, order.id);
  await lockStock(db, items.map((i) => i.product_id));
  for (const i of items) {
    const { rows: [s] } = await db.query('UPDATE inventory SET on_hand = on_hand + $2 WHERE product_id = $1 RETURNING on_hand', [i.product_id, i.quantity]);
    await db.query("INSERT INTO inventory_movements (product_id, kind, quantity, balance_after, order_id, admin_id, note) VALUES ($1,'return',$2,$3,$4,$5,$6)",
      [i.product_id, i.quantity, s.on_hand, order.id, adminId, `Returned from order ${order.reference}`]);
  }
  await setState(db, order, 'released');
}

export async function adjust(db, { productId, kind, quantity, note, adminId }) {
  const s = (await lockStock(db, [productId])).get(productId);
  if (!s) throw badRequest('This product has no stock record.');
  const next = s.on_hand + quantity;
  if (next < s.reserved) throw conflict(`Stock cannot go below ${s.reserved}, because that many are held by orders waiting for payment.`, 'stock_held');
  await db.query('UPDATE inventory SET on_hand = $2 WHERE product_id = $1', [productId, next]);
  await db.query('INSERT INTO inventory_movements (product_id, kind, quantity, balance_after, admin_id, note) VALUES ($1,$2,$3,$4,$5,$6)',
    [productId, kind, quantity, next, adminId, note]);
  return next;
}
