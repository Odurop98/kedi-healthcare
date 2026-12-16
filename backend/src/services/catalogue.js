import { rows } from '../db.js';
import { toCedis } from '../lib/money.js';

export const PRODUCT_SELECT = `
  SELECT p.*, i.on_hand, i.reserved, i.low_stock_threshold,
    COALESCE((SELECT json_agg(json_build_object('id', im.id, 'url', im.url, 'alt', im.alt) ORDER BY im.sort_order, im.created_at) FROM product_images im WHERE im.product_id = p.id), '[]') AS images,
    COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'primary', pc.is_primary) ORDER BY pc.is_primary DESC, c.sort_order) FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = p.id AND c.is_active), '[]') AS categories,
    COALESCE((SELECT sum(oi.quantity) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND o.status = 'PAID'), 0)::int AS sold,
    (SELECT json_build_object('count', count(*), 'average', round(avg(r.rating), 1)) FROM product_reviews r WHERE r.product_id = p.id AND r.status = 'approved') AS rating
  FROM products p LEFT JOIN inventory i ON i.product_id = p.id`;

export function stockStatus(p) {
  if (p.price_pesewas == null) return 'price_on_request';
  const free = (p.on_hand ?? 0) - (p.reserved ?? 0);
  if (free <= 0) return 'out_of_stock';
  return free <= p.low_stock_threshold ? 'low_stock' : 'in_stock';
}

/** The public shape. It matches frontend/data/products.json and never carries admin notes or exact stock. */
export function publicProduct(p) {
  const status = stockStatus(p);
  return {
    id: p.sku, uuid: p.id, name: p.name, slug: p.slug,
    category: p.categories[0]?.name ?? '', categories: p.categories.map((c) => c.slug),
    price: toCedis(p.price_pesewas), oldPrice: toCedis(p.old_price_pesewas), currency: 'GHS',
    image: p.images[0]?.url ?? '', gallery: p.images.map((i) => ({ url: i.url, alt: i.alt || p.name })),
    shortDescription: p.short_description, description: p.description, packSize: p.pack_size, form: p.form,
    stockStatus: status,
    maxQuantity: status === 'price_on_request' ? 0 : Math.max(0, Math.min(50, p.on_hand - p.reserved)),
    featured: p.is_featured, bestseller: p.is_bestseller, newArrival: p.is_new_arrival,
    registrationNumber: p.registration_number, ingredients: p.ingredients, specifications: p.specifications,
    usage: p.usage_directions, cautions: p.cautions, manufacturer: p.manufacturer,
    sold: p.sold, rating: p.rating?.count ? p.rating : null, dateAdded: p.created_at.toISOString().slice(0, 10),
  };
}

const SORTS = {
  newest: 'p.is_new_arrival DESC, p.created_at DESC, p.name',
  price_asc: 'p.price_pesewas ASC NULLS LAST, p.name', price_desc: 'p.price_pesewas DESC NULLS LAST, p.name',
  popular: 'sold DESC, p.is_bestseller DESC, p.is_featured DESC, p.name', name: 'p.name',
};

export async function listPublic({ q, category, min, max, sort = 'popular', featured, available, limit = 200, offset = 0 } = {}) {
  const where = ['p.is_published', 'p.deleted_at IS NULL'], params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replaceAll('?', `$${params.length}`)); };
  if (q) add("(p.name ILIKE ? OR p.short_description ILIKE ? OR array_to_string(p.ingredients, ' ') ILIKE ?)", `%${q.replace(/[\\%_]/g, '\\$&')}%`);
  if (category) add('EXISTS (SELECT 1 FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = p.id AND c.slug = ? AND c.is_active)', category);
  if (min != null) add('p.price_pesewas >= ?', min);
  if (max != null) add('p.price_pesewas <= ?', max);
  if (featured) where.push('p.is_featured');
  if (available) where.push('p.price_pesewas IS NOT NULL AND i.on_hand - i.reserved > 0');
  params.push(limit, offset);
  const found = await rows(`SELECT x.*, count(*) OVER()::int AS full_count FROM (${PRODUCT_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${SORTS[sort] ?? SORTS.popular}) x LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return { total: found[0]?.full_count ?? 0, products: found.map(publicProduct) };
}

export const listCategories = () => rows(`SELECT c.name, c.slug, c.description, c.icon,
  (SELECT count(*) FROM product_categories pc JOIN products p ON p.id = pc.product_id WHERE pc.category_id = c.id AND p.is_published AND p.deleted_at IS NULL)::int AS count
  FROM categories c WHERE c.is_active ORDER BY c.sort_order, c.name`);
