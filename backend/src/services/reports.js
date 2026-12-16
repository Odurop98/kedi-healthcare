import { rows, one } from '../db.js';

/** Ghana uses UTC all year, so a UTC day is a shop day. */
export async function overview() {
  const [t, best, low, daily, attention] = await Promise.all([
    one(`SELECT COALESCE(sum(total_pesewas) FILTER (WHERE status='PAID'),0) AS total_sales,
      COALESCE(sum(total_pesewas) FILTER (WHERE status='PAID' AND paid_at >= date_trunc('day', now())),0) AS today_sales,
      COALESCE(sum(total_pesewas) FILTER (WHERE status='PAID' AND paid_at >= date_trunc('month', now())),0) AS month_sales,
      count(*)::int AS orders, count(*) FILTER (WHERE status='PENDING')::int AS pending, count(*) FILTER (WHERE status='PAID')::int AS paid, count(*) FILTER (WHERE status='CANCELLED')::int AS cancelled FROM orders`),
    rows(`SELECT oi.product_name AS name, sum(oi.quantity)::int AS quantity, sum(oi.line_total_pesewas) AS revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status='PAID' GROUP BY 1 ORDER BY 2 DESC, 3 DESC LIMIT 5`),
    rows(`SELECT p.id, p.name, i.on_hand - i.reserved AS available, i.low_stock_threshold AS threshold FROM products p JOIN inventory i ON i.product_id = p.id WHERE p.deleted_at IS NULL AND p.price_pesewas IS NOT NULL AND i.on_hand - i.reserved <= i.low_stock_threshold ORDER BY 3, 2 LIMIT 10`),
    sales('day', new Date(Date.now() - 29 * 864e5), new Date()),
    rows('SELECT id, reference, needs_attention FROM orders WHERE needs_attention IS NOT NULL ORDER BY updated_at DESC LIMIT 10'),
  ]);
  return { totals: t, bestsellers: best, lowStock: low, daily, attention };
}

/** Empty days, weeks and months are included as zero, so gaps show. */
export const sales = (unit, from, to) => rows(`SELECT to_char(g, 'YYYY-MM-DD') AS period, count(o.id)::int AS orders, COALESCE(sum(o.total_pesewas),0) AS sales, COALESCE(sum(o.discount_pesewas),0) AS discounts, COALESCE(sum(o.delivery_pesewas),0) AS delivery
  FROM generate_series(date_trunc($1, $2::timestamptz), date_trunc($1, $3::timestamptz), ('1 ' || $1)::interval) g
  LEFT JOIN orders o ON o.status='PAID' AND o.paid_at >= $2::date AND o.paid_at < $3::date + 1 AND date_trunc($1, o.paid_at) = g GROUP BY g ORDER BY g`, [unit, from, to]);

const between = (col) => `${col} >= $1::date AND ${col} < $2::date + 1`;
export const productPerformance = (from, to) => rows(`SELECT oi.sku, oi.product_name AS name, sum(oi.quantity)::int AS quantity, count(DISTINCT o.id)::int AS orders, sum(oi.line_total_pesewas) AS revenue
  FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status='PAID' AND ${between('o.paid_at')} GROUP BY 1,2 ORDER BY revenue DESC`, [from, to]);
export const paymentReport = (from, to) => rows(`SELECT provider, mode, status, count(*)::int AS payments, sum(amount_pesewas) AS amount FROM payments WHERE ${between('created_at')} GROUP BY 1,2,3 ORDER BY 1,3`, [from, to]);
export const inventoryReport = () => rows(`SELECT p.sku, p.name, i.on_hand, i.reserved, i.on_hand - i.reserved AS available, i.low_stock_threshold AS threshold, p.price_pesewas * i.on_hand AS value,
  COALESCE((SELECT -sum(m.quantity) FROM inventory_movements m WHERE m.product_id = p.id AND m.kind='sale' AND m.created_at > now() - interval '30 days'),0)::int AS sold_30_days
  FROM products p JOIN inventory i ON i.product_id = p.id WHERE p.deleted_at IS NULL ORDER BY p.name`);
