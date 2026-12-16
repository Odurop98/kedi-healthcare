import { readFile } from 'node:fs/promises';
import { pool, tx } from './db.js';
import { toPesewas } from './lib/money.js';

/*
 * Loads the starting catalogue from frontend/data. It runs on every deployment and is safe to repeat:
 * - Products are added only when the shop has none. `npm run seed -- --all` adds any that are missing.
 * - Prices, text and stock that you set in the dashboard are never changed.
 * - Pictures added to data/products.json are attached once, to products that have none.
 */
const dir = new URL(process.env.SEED_DIR ? `file://${process.env.SEED_DIR}/` : '../../frontend/data/', import.meta.url);
const read = async (f) => JSON.parse(await readFile(new URL(f, dir), 'utf8'));
const testStock = process.env.SEED_TEST_STOCK === undefined ? 0 : Number(process.env.SEED_TEST_STOCK);

try {
  const { categories } = await read('categories.json');
  const { products } = await read('products.json');
  let added = 0;
  await tx(async (db) => {
    const { rows: [{ empty }] } = await db.query('SELECT NOT EXISTS (SELECT 1 FROM products) AS empty');
    const addProducts = empty || process.argv.includes('--all');
    const ids = {};
    if (addProducts) for (const [i, c] of categories.entries())
      ids[c.slug] = (await db.query('INSERT INTO categories (name, slug, description, icon, sort_order) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug RETURNING id', [c.name, c.slug, c.description, c.icon, i])).rows[0].id;
    for (const p of products) {
      const { rows: [row] } = !addProducts ? { rows: [] } : await db.query(`INSERT INTO products (sku, name, slug, short_description, description, price_pesewas, old_price_pesewas, pack_size, form, ingredients, specifications, usage_directions, cautions, manufacturer, registration_number, is_published, is_featured, is_bestseller, is_new_arrival, admin_notes, source_image_url)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) ON CONFLICT DO NOTHING RETURNING id`,
        [p.id, p.name, p.slug, p.shortDescription, p.description, p.price == null ? null : toPesewas(p.price), p.oldPrice == null ? null : toPesewas(p.oldPrice), p.packSize, p.form, p.ingredients, p.specifications, p.usage, p.cautions, p.manufacturer, p.registrationNumber, p.published !== false, p.featured, p.bestseller, p.newArrival, p.adminNotes ?? '', p.sourceImage ?? '']);
      if (row) {
        added++;
        for (const [i, slug] of p.categories.entries()) await db.query('INSERT INTO product_categories VALUES ($1,$2,$3)', [row.id, ids[slug], i === 0]);
        const stock = p.price == null ? 0 : testStock;
        await db.query('INSERT INTO inventory (product_id, on_hand) VALUES ($1,$2)', [row.id, stock]);
        if (stock) await db.query("INSERT INTO inventory_movements (product_id, kind, quantity, balance_after, note) VALUES ($1,'opening',$2,$2,'TEST stock. Replace with your real count.')", [row.id, stock]);
      }
      if (p.image) {
        const { rows: [bare] } = await db.query("UPDATE products p SET source_image_url = '' WHERE sku = $1 AND deleted_at IS NULL AND source_image_url <> '' RETURNING id, name, EXISTS (SELECT 1 FROM product_images WHERE product_id = p.id) AS has", [p.id]);
        if (bare && !bare.has) await db.query('INSERT INTO product_images (product_id, url, alt) VALUES ($1,$2,$3)', [bare.id, p.image, bare.name]);
      }
    }
  });
  console.log(`Catalogue ready. ${added} products added.${testStock ? ` TEST stock of ${testStock} was set on priced products.` : ''}`);
} catch (err) { console.error('Seeding failed:', err.message); process.exitCode = 1; } finally { await pool.end(); }
