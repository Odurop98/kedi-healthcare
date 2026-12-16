import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startShop } from './helpers.js';

let s, owner;
before(async () => { s = await startShop(); owner = await s.admin(); });
after(() => s.stop());
const ref = (o) => `${o.reference}-P1`;
const paid = (reference, amount, extra = {}) => ({ event: 'charge.success', data: { id: crypto.randomInt(1e9), reference, amount, currency: 'GHS', status: 'success', channel: 'mobile_money', ...extra } });
const orderRow = (o) => s.one('SELECT * FROM orders WHERE reference = $1', [o.reference]);

test('the catalogue hides admin notes and unpublished products', async () => {
  const { body, raw } = await s.call('GET', '/products');
  assert.equal(body.total, 36);
  assert.ok(!body.products.some((p) => p.name === 'Qinghao'));
  assert.ok(!raw.includes('kedighana.com') && !raw.includes('adminNotes'));
});
test('search, category and price filters', async () => {
  const names = async (q) => (await s.call('GET', `/products?${q}`)).body.products.map((p) => p.name);
  assert.deepEqual(await names('q=chamomile'), ['Refresh Tea']);
  assert.ok((await names('category=healthy-drinks')).includes('Colon Cleanser Tea'));
  assert.deepEqual((await names('min=600')), ['Golden Hypha']);
  assert.deepEqual(await names("q=%25'%3B DROP TABLE products"), []);
});

test('a full Paystack order: pending, reserved, verified by webhook, paid once', async () => {
  const before = await s.stock('KEDI012');
  const r = await s.call('POST', '/orders', s.order());
  assert.equal(r.status, 201);
  assert.match(r.body.checkoutUrl, /^https:\/\/checkout\.paystack\.com\//);
  const init = s.paystack.calls.findLast((c) => c.url === '/transaction/initialize');
  assert.equal(init.body.amount, '36200'); // 2 x GHS 181.00, in pesewas
  assert.equal(init.body.currency, 'GHS');
  assert.deepEqual(await s.stock('KEDI012'), { on_hand: before.on_hand, reserved: before.reserved + 2 });
  assert.equal((await orderRow(r.body)).status, 'PENDING');

  const hook = paid(ref(r.body), 36200);
  assert.equal((await s.webhook(hook)).status, 200);
  assert.equal((await s.webhook(hook)).status, 200); // Paystack sends it again
  await Promise.all([s.webhook(hook), s.webhook(hook), s.webhook(paid(ref(r.body), 36200))]); // and again, at the same time
  const o = await orderRow(r.body);
  assert.equal(o.status, 'PAID');
  assert.equal(o.needs_attention, null);
  assert.deepEqual(await s.stock('KEDI012'), { on_hand: before.on_hand - 2, reserved: before.reserved });
  assert.equal((await s.rows('SELECT 1 FROM inventory_movements WHERE order_id = $1', [o.id])).length, 1);
  const mails = await s.rows("SELECT kind FROM notifications WHERE subject LIKE '%' || $1 || '%' ORDER BY kind", [o.reference]);
  assert.deepEqual(mails.map((m) => m.kind), ['admin_order_paid', 'order_paid']);
});
test('a forged webhook is refused and changes nothing', async () => {
  const r = await s.call('POST', '/orders', s.order());
  assert.equal((await s.webhook(paid(ref(r.body), 36200), 'sk_test_wrong')).status, 401);
  assert.equal((await s.call('POST', '/webhooks/paystack', paid(ref(r.body), 36200))).status, 401);
  assert.equal((await orderRow(r.body)).status, 'PENDING');
});
test('a wrong amount or currency never marks an order paid', async () => {
  const a = await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI011', quantity: 1 }] }));
  await s.webhook(paid(ref(a.body), 100));
  const o = await orderRow(a.body);
  assert.equal(o.status, 'PENDING');
  assert.match(o.needs_attention, /Amount mismatch/);
  const b = await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI011', quantity: 1 }] }));
  await s.webhook(paid(ref(b.body), 19600, { currency: 'NGN' }));
  assert.equal((await orderRow(b.body)).status, 'PENDING');
});
test('the browser cannot claim success; only Paystack can', async () => {
  const r = await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI013', quantity: 1 }] }));
  await s.call('POST', `/payments/${ref(r.body)}/verify`, { status: 'success' });
  assert.equal((await orderRow(r.body)).status, 'PENDING');
  s.paystack.transactions.get(ref(r.body)).status = 'success';
  assert.equal((await s.call('POST', `/payments/${ref(r.body)}/verify`)).body.status, 'successful');
  assert.equal((await orderRow(r.body)).status, 'PAID');
});
test('prices sent by the browser are ignored', async () => {
  const r = await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI013', quantity: 1, price: 0.01 }], total: 1 }));
  assert.equal(r.body.total, 346);
});
test('a double click makes one order', async () => {
  const body = s.order({ items: [{ id: 'KEDI001', quantity: 1 }] });
  const all = await Promise.all([1, 2, 3].map(() => s.call('POST', '/orders', body)));
  assert.equal(new Set(all.map((r) => r.body.reference)).size, 1);
  assert.equal((await s.stock('KEDI001')).reserved, 1);
});
test('busy customers cannot oversell the last items', async () => {
  const all = await Promise.all(Array.from({ length: 15 }, () => s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI015', quantity: 1 }, { id: 'KEDI014', quantity: 1 }], paymentMethod: 'whatsapp' }))));
  assert.equal(all.filter((r) => r.status === 201).length, 10);
  assert.ok(all.filter((r) => r.status !== 201).every((r) => r.body.error.code === 'out_of_stock'));
  assert.deepEqual(await s.stock('KEDI015'), { on_hand: 10, reserved: 10 });
});
test('a price-on-request or hidden product cannot be ordered', async () => {
  for (const id of ['KEDI016', 'KEDI020', 'NOPE']) assert.equal((await s.call('POST', '/orders', s.order({ items: [{ id, quantity: 1 }] }))).body.error.code, 'product_unavailable');
});

test('abandoned orders give stock back, and a late payment is still honoured', async () => {
  const r = await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI003', quantity: 4 }] }));
  await s.query("UPDATE orders SET expires_at = now() - interval '1 minute' WHERE reference = $1", [r.body.reference]);
  await s.expireOrders();
  assert.equal((await orderRow(r.body)).status, 'ABANDONED');
  assert.deepEqual(await s.stock('KEDI003'), { on_hand: 10, reserved: 0 });
  assert.equal((await s.one('SELECT status FROM payments WHERE reference = $1', [ref(r.body)])).status, 'abandoned');
  await s.webhook(paid(ref(r.body), 242400));
  assert.equal((await orderRow(r.body)).status, 'PAID');
  assert.deepEqual(await s.stock('KEDI003'), { on_hand: 6, reserved: 0 });
});
test('expiry checks with Paystack first, so a missed webhook does not lose a paid order', async () => {
  const r = await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI003', quantity: 1 }] }));
  s.paystack.transactions.get(ref(r.body)).status = 'success';
  await s.query("UPDATE orders SET expires_at = now() - interval '1 minute' WHERE reference = $1", [r.body.reference]);
  await s.expireOrders();
  assert.equal((await orderRow(r.body)).status, 'PAID');
});
test('a late payment for sold-out stock is flagged for the shop', async () => {
  const r = await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI002', quantity: 8 }] }));
  await s.query("UPDATE orders SET expires_at = now() - interval '1 minute' WHERE reference = $1", [r.body.reference]);
  await s.expireOrders();
  await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI002', quantity: 5 }], paymentMethod: 'whatsapp' }));
  await s.webhook(paid(ref(r.body), 230400));
  const o = await orderRow(r.body);
  assert.equal(o.status, 'PAID');
  assert.match(o.needs_attention, /out of stock/);
  assert.deepEqual(await s.stock('KEDI002'), { on_hand: 10, reserved: 5 });
});
test('a failed payment can be retried without a second order', async () => {
  s.paystack.down = true;
  const r = await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI004', quantity: 1 }] }));
  s.paystack.down = false;
  assert.equal(r.status, 201);
  assert.ok(r.body.paymentError && !r.body.checkoutUrl);
  const again = await s.call('POST', `/orders/${r.body.reference}/pay`, null, { 'x-order-token': r.body.accessToken });
  assert.equal(again.body.reference, `${r.body.reference}-P2`);
  await s.webhook({ event: 'charge.failed', data: { id: 5, reference: again.body.reference, amount: 44400, currency: 'GHS', status: 'failed', gateway_response: 'Insufficient funds' } });
  assert.equal((await s.one('SELECT status FROM payments WHERE reference = $1', [again.body.reference])).status, 'failed');
  assert.equal((await orderRow(r.body)).status, 'PENDING');
});

test('WhatsApp orders are saved with a ready message', async () => {
  const r = await s.call('POST', '/orders', s.order({ paymentMethod: 'whatsapp', customer: { fullName: 'Kofi Boateng', phone: '+233 20 333 4444' }, delivery: { zoneId: s.zones[2], address: 'Osu', region: 'Greater Accra', city: 'Accra', instructions: 'Call first' } }));
  const text = decodeURIComponent(r.body.whatsappUrl.split('text=')[1]);
  assert.ok(r.body.whatsappUrl.startsWith('https://wa.me/233244809511?'));
  for (const part of [r.body.reference, 'Kofi Boateng', '+233203334444', '2 x Refresh Tea @ GHS 181.00 = GHS 362.00', '*Total: GHS 362.00* plus delivery', 'Osu, Accra, Greater Accra', 'Call first']) assert.ok(text.includes(part), part);
  const o = await orderRow(r.body);
  const done = await s.call('POST', `/admin/orders/${o.id}/record-payment`, { channel: 'cash', amount: 362 }, owner);
  assert.equal(done.body.order.status, 'PAID');
});
test('delivery fees come only from the administrator', async () => {
  const q = { items: [{ id: 'KEDI012', quantity: 1 }], zoneId: s.zones[2] };
  assert.equal((await s.call('POST', '/cart/quote', q)).body.delivery, null);
  await s.call('PUT', `/admin/delivery-zones/${s.zones[2]}`, { name: 'Greater Accra delivery', kind: 'delivery', regions: ['Greater Accra'], fee: 30, freeOver: 500, active: true }, owner);
  assert.equal((await s.call('POST', '/cart/quote', q)).body.total, 211);
  assert.equal((await s.call('POST', '/cart/quote', { ...q, items: [{ id: 'KEDI012', quantity: 3 }] })).body.delivery, 0);
  const wrong = await s.call('POST', '/orders', s.order({ delivery: { zoneId: s.zones[2], address: 'x', region: 'Ashanti', city: 'Kumasi' } }));
  assert.ok(wrong.body.error.fields['delivery.region']);
});
test('discount limits hold when people race for the last use', async () => {
  await s.call('POST', '/admin/discounts', { code: 'save10', kind: 'percent', percent: 10, maxUses: 2, active: true }, owner);
  const make = (i) => s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI008', quantity: 1 }], discountCode: 'SAVE10', paymentMethod: 'whatsapp', delivery: { zoneId: s.zones[1] }, customer: { fullName: 'Buyer Test', phone: `02411100${10 + i}` } }));
  const all = await Promise.all([0, 1, 2, 3, 4].map(make));
  const ok = all.filter((r) => r.status === 201);
  assert.equal(ok.length, 2);
  assert.equal(ok[0].body.total, 170.1);
});

test('guests see their order with the private link; strangers do not', async () => {
  const r = (await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI009', quantity: 1 }], paymentMethod: 'whatsapp' }))).body;
  assert.equal((await s.call('GET', `/orders/${r.reference}`)).status, 404);
  assert.equal((await s.call('GET', `/orders/${r.reference}`, null, { 'x-order-token': 'x'.repeat(40) })).status, 404);
  assert.equal((await s.call('GET', `/orders/${r.reference}`, null, { 'x-order-token': r.accessToken })).body.order.total, r.total);
  assert.equal((await s.call('POST', '/orders/track', { reference: r.reference, phone: '0209999999' })).status, 404);
  const t = await s.call('POST', '/orders/track', { reference: r.reference, phone: '0241112222' });
  assert.equal(t.status, 200);
  assert.ok(!t.raw.includes('Ring Road') && !t.raw.includes('Ama Mensah'));
});
test('accounts: register, claim guest orders only after the email is proven, reset password', async () => {
  const reg = await s.call('POST', '/account/register', { fullName: 'Ama Mensah', email: 'AMA@test.example', phone: '0241112222', password: 'a-good-password' });
  assert.equal(reg.status, 201);
  const auth = { Authorization: `Bearer ${reg.body.token}` };
  assert.equal((await s.call('GET', '/account/orders', null, auth)).body.orders.length, 0);
  const link = async (kind) => /token=([\w-]+)/.exec((await s.one('SELECT body FROM notifications WHERE kind = $1 ORDER BY id DESC LIMIT 1', [kind])).body)[1];
  assert.equal((await s.call('POST', '/account/verify-email', { token: await link('account_verify') })).status, 200);
  assert.ok((await s.call('GET', '/account/orders', null, auth)).body.orders.length > 3);
  assert.equal((await s.call('POST', '/account/register', { fullName: 'Other', email: 'ama@test.example', phone: '0241112222', password: 'a-good-password' })).status, 409);

  await s.call('POST', '/account/forgot-password', { email: 'ama@test.example' });
  const token = await link('account_reset');
  assert.equal((await s.call('POST', '/account/reset-password', { token, password: 'another-password' })).status, 200);
  assert.equal((await s.call('POST', '/account/reset-password', { token, password: 'third-password-x' })).status, 400); // one use only
  assert.equal((await s.call('GET', '/account/me', null, auth)).status, 401); // old sessions end
  assert.equal((await s.call('POST', '/account/login', { email: 'ama@test.example', password: 'a-good-password' })).status, 401);
  const login = await s.call('POST', '/account/login', { email: 'ama@test.example', password: 'another-password' });
  const again = { Authorization: `Bearer ${login.body.token}` };
  assert.equal((await s.call('POST', '/account/wishlist', { ids: ['KEDI001', 'KEDI004'] }, again)).body.products.length, 2);
  assert.equal((await s.call('POST', '/products/refresh-tea/reviews', { rating: 5, body: 'Lovely calm evening tea.' }, again)).status, 201);
  assert.equal((await s.call('POST', '/products/golden-six/reviews', { rating: 5, body: 'Never bought this one.' }, again)).status, 400);
  assert.equal((await s.call('GET', '/reviews')).body.reviews.length, 0); // waits for approval
});
test('five wrong passwords lock an account', async () => {
  await s.call('POST', '/account/register', { fullName: 'Lock Test', email: 'lock@test.example', phone: '0241112229', password: 'a-good-password' });
  for (let i = 0; i < 5; i++) await s.call('POST', '/account/login', { email: 'lock@test.example', password: 'wrong' });
  assert.equal((await s.call('POST', '/account/login', { email: 'lock@test.example', password: 'a-good-password' })).status, 429);
});

test('every admin address refuses visitors and customers', async () => {
  const login = await s.call('POST', '/account/login', { email: 'ama@test.example', password: 'another-password' });
  for (const p of ['overview', 'products', 'orders', 'orders.csv', 'payments', 'customers', 'reports/sales', 'settings', 'team', 'inventory', 'discounts'])
    for (const h of [{}, { Authorization: `Bearer ${login.body.token}` }]) assert.equal((await s.call('GET', `/admin/${p}`, null, h)).status, 401, p);
});
test('roles limit what each administrator can do', async () => {
  const staff = await s.admin('fulfilment'), editor = await s.admin('editor');
  assert.equal((await s.call('GET', '/admin/orders', null, staff)).status, 200);
  assert.equal((await s.call('GET', '/admin/reports/sales?from=2026-01-01&to=2026-01-02', null, staff)).status, 403);
  assert.equal((await s.call('GET', '/admin/team', null, staff)).status, 403);
  assert.equal((await s.call('GET', '/admin/customers', null, editor)).status, 403);
  assert.equal((await s.call('PUT', '/admin/settings/contact', { value: {} }, editor)).status, 404);
  assert.equal((await s.call('PUT', '/admin/settings/announcement', { value: { enabled: true, text: 'Hello' } }, editor)).status, 200);
});
test('admin can add, edit, photograph, publish and delete a product', async () => {
  const cat = (await s.call('GET', '/admin/categories', null, owner)).body.categories[0].id;
  const body = { sku: 'new-1', name: 'Test Product', price: 99.99, categoryIds: [cat], published: true, description: '<script>alert(1)</script>' };
  const made = await s.call('POST', '/admin/products', body, owner);
  assert.equal(made.status, 201);
  const id = made.body.product.id;
  assert.equal((await s.call('POST', '/admin/products', body, owner)).body.error.fields.sku, 'Another product already uses this code.');
  assert.equal((await s.call('GET', '/products/test-product')).body.product.stockStatus, 'out_of_stock');
  await s.call('POST', `/admin/inventory/${id}/adjust`, { kind: 'restock', quantity: 7 }, owner);
  assert.equal((await s.call('GET', '/products/test-product')).body.product.maxQuantity, 7);
  assert.equal((await s.call('POST', `/admin/inventory/${id}/adjust`, { kind: 'correction', quantity: -9 }, owner)).status, 409);
  const send = (bytes, name) => { const f = new FormData(); f.append('images', new Blob([bytes], { type: 'image/png' }), name); return s.call('POST', `/admin/products/${id}/images`, f, owner); };
  assert.equal((await send(Buffer.from('<svg onload=alert(1)>not a picture'), 'a.png')).body.error.code, 'bad_image');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  assert.equal((await send(png, 'ok.png')).body.product.images.length, 1);
  assert.equal((await s.call('PATCH', `/admin/products/${id}`, { price: 120 }, owner)).body.product.price, 120);
  assert.equal((await s.call('DELETE', `/admin/products/${id}`, null, owner)).status, 204);
  assert.equal((await s.call('GET', '/products/test-product')).status, 404);
  assert.equal((await s.call('POST', '/admin/products', body, owner)).status, 201); // the code is free again
});
test('cancel, restock and refund keep stock and reports right', async () => {
  const before = await s.stock('KEDI005');
  const r = (await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI005', quantity: 2 }], paymentMethod: 'whatsapp' }))).body;
  const o = await orderRow(r);
  await s.call('POST', `/admin/orders/${o.id}/record-payment`, { channel: 'mobile_money', amount: r.total }, owner);
  assert.equal((await s.stock('KEDI005')).on_hand, before.on_hand - 2);
  await s.call('POST', `/admin/orders/${o.id}/cancel`, { restock: true }, owner);
  assert.deepEqual(await s.stock('KEDI005'), before);
  const done = await s.call('POST', `/admin/orders/${o.id}/refunded`, {}, owner);
  assert.equal(done.body.order.status, 'REFUNDED');
});
test('overview, reports and CSV agree with the orders table', async () => {
  const { total } = await s.one("SELECT sum(total_pesewas) AS total FROM orders WHERE status = 'PAID'");
  assert.equal((await s.call('GET', '/admin/overview', null, owner)).body.totals.total_sales, total / 100);
  const day = new Date().toISOString().slice(0, 10);
  for (const unit of ['day', 'week', 'month']) {
    const { rows } = (await s.call('GET', `/admin/reports/sales?from=${day}&to=${day}&unit=${unit}`, null, owner)).body;
    assert.equal(rows.reduce((n, x) => n + x.sales, 0).toFixed(2), (total / 100).toFixed(2), unit);
  }
  for (const n of ['products', 'payments', 'inventory']) assert.ok((await s.call('GET', `/admin/reports/${n}?from=${day}&to=${day}`, null, owner)).body.rows.length, n);
  await s.call('POST', '/orders', s.order({ items: [{ id: 'KEDI006', quantity: 1 }], paymentMethod: 'whatsapp', customer: { fullName: '=HYPERLINK("http://bad")', phone: '0241112222' } }));
  const csv = await s.call('GET', '/admin/orders.csv', null, owner);
  assert.ok(csv.raw.includes(`"'=HYPERLINK`)); // cannot run as a spreadsheet formula
});
test('admin searches by phone, name and payment reference', async () => {
  const find = async (q) => (await s.call('GET', `/admin/orders?q=${encodeURIComponent(q)}`, null, owner)).body.total;
  assert.ok(await find('024 111 2222') > 3);
  assert.equal(await find('kofi boa'), 1);
  const p = await s.one('SELECT reference FROM payments LIMIT 1');
  assert.equal(await find(p.reference), 1);
  assert.ok((await s.call('GET', '/admin/customers?q=kofi', null, owner)).body.total === 1);
});
test('only the shop website may call the API from a browser', async () => {
  assert.equal((await s.call('GET', '/store', null, { Origin: 'http://localhost:8080' })).headers.get('access-control-allow-origin'), 'http://localhost:8080');
  assert.equal((await s.call('GET', '/store', null, { Origin: 'https://evil.example' })).headers.get('access-control-allow-origin'), null);
});
