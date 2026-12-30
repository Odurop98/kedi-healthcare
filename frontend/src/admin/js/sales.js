import { html, money, $, $$, render, ico, call, can, act, toast, chip, table, head, pager, field, check, dialog, confirmBox, when, date, today, download, barChart, METHOD, onSubmit, showErrors } from './lib.js';
const short = (d) => new Date(d).toLocaleDateString('en-GH', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export async function overview(view) {
  const o = await call('/overview'), t = o.totals;
  const tile = (label, value, href) => href ? html`<a class="tile" href="${href}"><span>${label}</span><strong>${value}</strong></a>` : html`<div class="tile"><span>${label}</span><strong>${value}</strong></div>`;
  const setup = [o.paymentMode === 'off' && 'Online payment is off. Customers order on WhatsApp until a Paystack key is added to the server.', o.paymentMode === 'test' && 'Paystack is in TEST mode. No real money is collected.', !o.emailReady && 'Email is not set up, so customers do not get confirmations yet.'].filter(Boolean);
  render(view, html`${head('Overview')}${setup.length ? html`<div class="care"><div>${setup.map((s) => html`<p>${s}</p>`)}</div></div>` : ''}
    ${o.attention.length ? html`<div class="panel warn"><h2>Orders that need you</h2>${o.attention.map((a) => html`<p><a href="#/orders/${a.id}">${a.reference}</a> ${a.needs_attention}</p>`)}</div>` : ''}
    <div class="tiles">${tile("Today's sales", money(t.today_sales))}${tile('Sales this month', money(t.month_sales))}${tile('Total sales', money(t.total_sales))}${tile('Total orders', t.orders, '#/orders')}${tile('Pending orders', t.pending, '#/orders/status=PENDING')}${tile('Paid orders', t.paid, '#/orders/status=PAID')}${tile('Cancelled orders', t.cancelled, '#/orders/status=CANCELLED')}${tile('Low-stock products', o.lowStock.length >= 10 ? '10 or more' : o.lowStock.length, '#/inventory')}</div>
    <div class="cols cols-2"><section class="panel"><h2>Sales in the last 30 days (GHS)</h2><div id="chart"></div></section><section class="panel"><h2>Bestselling products</h2>${o.bestsellers.length ? table(o.bestsellers, [['Product', (b) => b.name], ['Sold', (b) => b.quantity, 'num'], ['Sales', (b) => money(b.revenue), 'num']]) : html`<p>Your first paid order will start this list.</p>`}</section></div>
    <section class="panel"><h2>Low stock</h2>${o.lowStock.length ? table(o.lowStock, [['Product', (p) => p.name], ['Available', (p) => p.available, 'num'], ['Warn at', (p) => p.threshold, 'num'], ['', () => html`<a href="#/inventory">Add stock</a>`, 'num']]) : html`<p>Every priced product has enough stock.</p>`}</section>`);
  barChart($('#chart', view), o.daily.map((d) => ({ label: short(d.period), value: d.sales, note: `${d.orders} ${d.orders === 1 ? 'order' : 'orders'}` })), { label: 'Daily sales for the last 30 days', format: money, name: 'Sales' });
}

const PAY = ['PENDING', 'PAID', 'FAILED', 'ABANDONED', 'CANCELLED', 'REFUNDED'], SHIP = [['unfulfilled', 'Not started'], ['processing', 'Preparing'], ['ready_for_pickup', 'Ready to collect'], ['dispatched', 'Sent out'], ['delivered', 'Delivered'], ['returned', 'Returned']];
const orderCols = [['Order', (o) => html`<a href="#/orders/${o.id}"><strong>${o.reference}</strong></a><small>${when(o.createdAt)}</small>`, 'nowrap'], ['Customer', (o) => html`${o.customer}<small>+${o.phone}</small>`], ['Payment', (o) => html`${chip(o.status)}<small>${METHOD[o.method]}</small>`], ['Delivery', (o) => chip(o.fulfilment)], ['Total', (o) => money(o.total), 'num'], ['', (o) => (o.attention ? html`<span class="chip chip-bad">Needs you</span>` : '')]];
export async function orders(view, id) {
  if (/^[0-9a-f-]{36}$/.test(id)) return orderPage(view, id);
  const start = new URLSearchParams(id);
  render(view, html`${head('Orders', html`<button class="btn btn-plain" id="csv" type="button">${ico('download')} Export CSV</button>`)}<form class="filters-row" id="f"><label class="grow">Search<input name="q" type="search" placeholder="Reference, name, phone or payment reference"></label><label>Payment<select name="status"><option value="">All</option><option value="attention">Needs you</option>${PAY.map((s) => html`<option value="${s}">${s[0] + s.slice(1).toLowerCase()}</option>`)}</select></label><label>Delivery<select name="fulfilment"><option value="">All</option>${SHIP.map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select></label><label>From<input name="from" type="date"></label><label>To<input name="to" type="date"></label></form><div id="list"></div>`);
  const form = $('#f', view); if (start.get('status')) form.elements.status.value = start.get('status');
  let page = 1, turn = 0, timer;
  const query = () => new URLSearchParams(new FormData(form)).toString();
  const draw = async () => { const mine = ++turn, r = await call(`/orders?${query()}&page=${page}`); if (mine !== turn) return; render($('#list', view), html`${table(r.orders, orderCols, 'No orders match.')}${pager(page, r.total, r.perPage)}`); $$('[data-page]', view).forEach((b) => b.addEventListener('click', () => { page = Number(b.dataset.page); draw(); })); };
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { page = 1; draw().catch((e) => toast(e.message, { error: true })); }, 250); });
  $('#csv', view).addEventListener('click', act(() => download(`/orders.csv?${query()}`, 'orders.csv')));
  await draw();
}

async function orderPage(view, id) {
  const { order } = await call(`/orders/${id}`);
  const draw = (o) => {
    const closed = ['CANCELLED', 'REFUNDED'].includes(o.status), write = can('orders.write'), pay = can('payments.write');
    const address = [o.address, o.city, o.region].filter(Boolean).join(', ');
    render(view, html`${head(o.reference, html`<a class="btn btn-plain" href="#/orders">${ico('arrow-left')} All orders</a>`, html`<button class="btn btn-plain" id="print" type="button">${ico('printer')} Print invoice</button>`)}
      ${o.attention ? html`<div class="panel warn"><h2>This order needs you</h2><p>${o.attention}</p>${write ? html`<button class="btn btn-plain" id="clear" type="button">I have dealt with this</button>` : ''}</div>` : ''}
      <div class="cols cols-2"><div><section class="panel"><h2>Items</h2>${table(o.items, [['Product', (i) => html`${i.name}<small>${i.sku}</small>`], ['Price', (i) => money(i.price), 'num'], ['Quantity', (i) => i.quantity, 'num'], ['Total', (i) => money(i.total), 'num']])}<br>
        <dl class="totals"><div><dt>Subtotal</dt><dd>${money(o.subtotal)}</dd></div>${o.discount ? html`<div><dt>Discount ${o.discountCode}</dt><dd>&minus;${money(o.discount)}</dd></div>` : ''}<div><dt>Delivery</dt><dd>${o.deliveryFee == null ? 'Not agreed yet' : money(o.deliveryFee)} ${write && o.status === 'PENDING' ? html`<button class="link-btn" type="button" id="fee">Set fee</button>` : ''}</dd></div><div class="grand"><dt>Total</dt><dd>${money(o.total)}</dd></div></dl></section><br>
        <section class="panel"><h2>Payments</h2>${o.payments.length ? table(o.payments, [['Reference', (p) => html`${p.reference}<small>${when(p.paidAt ?? p.createdAt)}</small>`], ['Through', (p) => html`${METHOD[p.provider]}${p.mode === 'test' ? ' (test)' : ''}<small>${(p.channel ?? '').replace('_', ' ')}${p.note ? `, ${p.note}` : ''}</small>`], ['Status', (p) => html`${chip(p.status)}${p.reason ? html`<small>${p.reason}</small>` : ''}`], ['Amount', (p) => money(p.amount), 'num']]) : html`<p>No payment has been recorded.</p>`}</section><br>
        <section class="panel"><h2>History</h2><ol class="timeline">${o.events.map((e) => html`<li>${e.message}<time>${when(e.at)}${e.admin ? `, ${e.admin}` : ''}</time></li>`)}</ol></section></div>
      <div><section class="panel"><h2>Status</h2><dl class="dl"><div><dt>Payment</dt><dd>${chip(o.status)}</dd></div><div><dt>Method</dt><dd>${METHOD[o.method]}</dd></div><div><dt>Stock</dt><dd>${{ reserved: 'Held for this order', committed: 'Taken out of stock', released: 'Back on the shelf' }[o.stockState]}</dd></div>${o.expiresAt ? html`<div><dt>Held until</dt><dd>${when(o.expiresAt)}</dd></div>` : ''}</dl><br>
        ${write && !closed ? html`<form id="ship">${field('status', 'Delivery status', { value: o.fulfilment, options: SHIP })}<button class="btn btn-buy" type="submit">Update delivery status</button></form>` : html`<p>Delivery: ${chip(o.fulfilment)}</p>`}
        <div class="actions">${pay && !closed && o.status !== 'PAID' ? html`<button class="btn btn-gold" id="record" type="button">Record payment</button>` : ''}${pay && o.payments.some((p) => p.status === 'successful') ? html`<button class="btn btn-plain" id="refund" type="button">Mark refunded</button>` : ''}${write && !closed ? html`<button class="btn btn-danger-soft" id="cancel" type="button">Cancel order</button>` : ''}</div></section><br>
        <section class="panel"><h2>Customer</h2><dl class="dl"><div><dt>Name</dt><dd>${o.customer}${o.customerId && can('customers.read') ? html` <a href="#/customers/${o.customerId}">All orders</a>` : ''}</dd></div><div><dt>Phone</dt><dd><a href="tel:+${o.phone}">+${o.phone}</a></dd></div><div><dt>WhatsApp</dt><dd><a href="https://wa.me/${o.whatsapp || o.phone}?text=${encodeURIComponent(`Hello ${o.customer}, this is KEDI Healthcare Ghana about your order ${o.reference}.`)}" target="_blank" rel="noopener">Message customer</a></dd></div>${o.email ? html`<div><dt>Email</dt><dd><a href="mailto:${o.email}">${o.email}</a></dd></div>` : ''}<div><dt>Delivery</dt><dd>${o.deliveryName}${address ? html`<br>${address}` : ''}</dd></div>${o.instructions ? html`<div><dt>Instructions</dt><dd>${o.instructions}</dd></div>` : ''}</dl></section><br>
        <section class="panel"><h2>Private notes</h2><form id="notes">${field('adminNotes', 'Only your team sees these', { value: o.adminNotes, rows: 3 })}${write ? html`<button class="btn btn-plain" type="submit">Save notes</button>` : ''}</form></section></div></div>`);
    const post = async (path, body, message, method = 'POST') => { draw((await call(`/orders/${id}/${path}`, { method, body })).order); toast(message); };
    const on = (sel, fn) => $(sel, view)?.addEventListener('click', fn);
    onSubmit($('#ship', view), (f) => post('fulfilment', { status: f.get('status') }, 'Delivery status updated.'));
    onSubmit($('#notes', view), (f) => post('notes', { adminNotes: f.get('adminNotes') }, 'Notes saved.', 'PUT'));
    on('#clear', act(() => post('notes', { adminNotes: o.adminNotes, clearAttention: true }, 'Cleared.', 'PUT')));
    on('#fee', () => dialog('Set the delivery fee', html`${field('fee', 'Delivery fee (GHS)', { type: 'number', value: o.deliveryFee, required: true, hint: 'Enter 0 for free delivery. The order total changes.', attrs: { min: 0, step: 0.01 } })}`, { save: 'Set fee', onSave: (f) => post('delivery-fee', { fee: f.get('fee') }, 'Delivery fee set.') }));
    on('#record', () => dialog('Record a payment', html`<p>Use this only after you have seen the money arrive. The order becomes paid and its items leave your stock.</p><div class="fields">${field('channel', 'Paid by', { options: [['mobile_money', 'Mobile Money'], ['cash', 'Cash'], ['bank_transfer', 'Bank transfer'], ['card', 'Card']] })}${field('amount', 'Amount received (GHS)', { type: 'number', value: o.total, required: true, attrs: { min: 0, step: 0.01 } })}${field('note', 'Transaction number or note', { full: true })}</div>`, { save: 'Record payment', onSave: (f) => post('record-payment', Object.fromEntries(f), 'Payment recorded.') }));
    on('#refund', () => confirmBox('Mark this order refunded?', 'This does not send money. First refund the customer in your Paystack dashboard, or by the method they paid with. Then record it here.', 'Mark refunded', (f) => post('refunded', { note: f.get('note') }, 'Refund recorded.'), field('note', 'Refund reference or note', {})));
    on('#cancel', () => confirmBox('Cancel this order?', 'The customer gets an email if they gave one. This cannot be undone.', 'Cancel order', (f) => post('cancel', { restock: !!f.get('restock') }, 'Order cancelled.'), o.stockState === 'committed' ? check('restock', 'Put the items back into stock', true) : ''));
    on('#print', () => {
      render($('#invoice'), html`<header><div><h1>KEDI Healthcare Ghana</h1><p>Affiliated with Kayibue Herbal and Alternative Hospital<br>Kaneshie Zongo Junction Stretch, opposite St. Andrews Anglican Church<br>Abossey Okai, Accra, Ghana<br>024 193 4402, 024 480 9511, kayibuehospital@gmail.com</p></div><div><h2>Invoice</h2><p>${o.reference}<br>${date(o.createdAt)}<br>${o.status === 'PAID' ? `Paid ${date(o.paidAt)}` : `Payment: ${o.status.toLowerCase()}`}</p></div></header><p><strong>${o.customer}</strong><br>+${o.phone}<br>${address || o.deliveryName}</p><table><thead><tr><th>Item</th><th class="num">Price</th><th class="num">Quantity</th><th class="num">Total</th></tr></thead><tbody>${o.items.map((i) => html`<tr><td>${i.name}</td><td class="num">${money(i.price)}</td><td class="num">${i.quantity}</td><td class="num">${money(i.total)}</td></tr>`)}</tbody></table><dl class="totals"><div><dt>Subtotal</dt><dd>${money(o.subtotal)}</dd></div>${o.discount ? html`<div><dt>Discount</dt><dd>&minus;${money(o.discount)}</dd></div>` : ''}<div><dt>Delivery</dt><dd>${o.deliveryFee == null ? 'To be confirmed' : money(o.deliveryFee)}</dd></div><div class="grand"><dt>Total</dt><dd>${money(o.total)}</dd></div></dl><p>Payment references: ${o.payments.map((p) => p.reference).join(', ') || 'none'}</p>`);
      print();
    });
  };
  draw(order);
}

export async function payments(view) {
  render(view, html`${head('Payments')}<form class="filters-row" id="f"><label class="grow">Search<input name="q" type="search" placeholder="Payment reference or customer"></label><label>Status<select name="status"><option value="">All</option>${['pending', 'successful', 'failed', 'abandoned', 'mismatch', 'refunded'].map((s) => html`<option value="${s}">${s === 'mismatch' ? 'Wrong amount' : s[0].toUpperCase() + s.slice(1)}</option>`)}</select></label></form><div id="list"></div>`);
  const form = $('#f', view); let page = 1, timer, turn = 0;
  const draw = async () => {
    const mine = ++turn, r = await call(`/payments?${new URLSearchParams(new FormData(form))}&page=${page}`); if (mine !== turn) return;
    render($('#list', view), html`${table(r.payments, [['Payment', (p) => html`<strong>${p.reference}</strong><small>${when(p.createdAt)}</small>`, 'nowrap'], ['Order', (p) => html`<a href="#/orders/${p.orderId}">${p.orderReference}</a><small>${p.customer}</small>`], ['Through', (p) => html`${METHOD[p.provider]}${p.mode === 'test' ? ' (test)' : ''}<small>${(p.channel ?? '').replace('_', ' ')}</small>`], ['Status', (p) => html`${chip(p.status)}${p.reason ? html`<small>${p.reason}</small>` : ''}`], ['Amount', (p) => money(p.amount), 'num'], ['', (p) => p.provider !== 'manual' && ['pending', 'failed', 'abandoned'].includes(p.status) ? html`<button class="btn btn-plain" type="button" data-verify="${p.reference}">Check again</button>` : '', 'num']], 'No payments yet.')}${pager(page, r.total, r.perPage)}
      <br><h2>Latest messages from the payment company</h2>${table(r.webhooks, [['Received', (w) => when(w.received_at), 'nowrap'], ['Event', (w) => w.event], ['Payment', (w) => w.reference], ['Times sent', (w) => w.attempts, 'num'], ['Result', (w) => (w.error ? html`<span class="chip chip-bad">${w.error}</span>` : w.processed_at ? html`<span class="chip chip-good">Handled</span>` : html`<span class="chip chip-wait">Waiting</span>`)]], 'None yet. They arrive after the first online payment.')}`);
    $$('[data-page]', view).forEach((b) => b.addEventListener('click', () => { page = Number(b.dataset.page); draw(); }));
    $$('[data-verify]', view).forEach((b) => b.addEventListener('click', act(async () => { const x = await call(`/payments/${encodeURIComponent(b.dataset.verify)}/verify`, { method: 'POST' }); toast(`The payment company says: ${x.status}.`); await draw(); })));
  };
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { page = 1; draw().catch((e) => toast(e.message, { error: true })); }, 250); });
  await draw();
}

export async function customers(view, id) {
  if (id) {
    const { customer: c, orders: list, spent } = await call(`/customers/${id}`);
    return render(view, html`${head(c.name, html`<a class="btn btn-plain" href="#/customers">${ico('arrow-left')} All customers</a>`)}<div class="tiles"><div class="tile"><span>Spent</span><strong>${money(spent)}</strong></div><div class="tile"><span>Orders</span><strong>${list.length}</strong></div></div><section class="panel"><h2>Contact details</h2><dl class="dl"><div><dt>Phone</dt><dd>${c.phone ? html`<a href="tel:+${c.phone}">+${c.phone}</a>` : 'Not given'}</dd></div><div><dt>WhatsApp</dt><dd>${c.whatsapp || c.phone ? html`<a href="https://wa.me/${c.whatsapp || c.phone}" target="_blank" rel="noopener">Message</a>` : 'Not given'}</dd></div><div><dt>Email</dt><dd>${c.email ? html`<a href="mailto:${c.email}">${c.email}</a>` : 'Not given'}</dd></div><div><dt>Address</dt><dd>${[c.address, c.city, c.region].filter(Boolean).join(', ') || 'Not given'}</dd></div><div><dt>Account</dt><dd>${c.registered ? `Registered${c.verified ? ', email confirmed' : ''}` : 'Guest'}, since ${date(c.created_at)}</dd></div></dl></section><h2>Orders</h2>${table(list, orderCols, 'No orders yet.')}`);
  }
  render(view, html`${head('Customers', html`<button class="btn btn-plain" id="subs" type="button">${ico('download')} Newsletter emails</button>`)}<form class="filters-row" id="f"><label class="grow">Search<input name="q" type="search" placeholder="Name, phone or email"></label></form><div id="list"></div>`);
  const form = $('#f', view); let page = 1, timer, turn = 0;
  const draw = async () => { const mine = ++turn, r = await call(`/customers?${new URLSearchParams(new FormData(form))}&page=${page}`); if (mine !== turn) return; render($('#list', view), html`${table(r.customers, [['Customer', (c) => html`<a href="#/customers/${c.id}"><strong>${c.name}</strong></a><small>${c.registered ? 'Registered' : 'Guest'}</small>`], ['Contact', (c) => html`${c.phone ? `+${c.phone}` : ''}<small>${c.email}</small>`], ['Place', (c) => [c.city, c.region].filter(Boolean).join(', ')], ['Orders', (c) => c.orders, 'num'], ['Spent', (c) => money(c.spent), 'num'], ['Last order', (c) => (c.last_order ? date(c.last_order) : 'None'), 'nowrap']], 'No customers match.')}${pager(page, r.total, r.perPage)}`); $$('[data-page]', view).forEach((b) => b.addEventListener('click', () => { page = Number(b.dataset.page); draw(); })); };
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { page = 1; draw().catch((e) => toast(e.message, { error: true })); }, 250); });
  $('#subs', view).addEventListener('click', act(() => download('/subscribers.csv', 'subscribers.csv')));
  await draw();
}

export async function reports(view) {
  const R = {
    day: ['Daily sales', 'sales', 'day'], week: ['Weekly sales', 'sales', 'week'], month: ['Monthly sales', 'sales', 'month'], products: ['Product performance', 'products'], payments: ['Payments', 'payments'], inventory: ['Inventory', 'inventory'] };
  let now = 'day';
  render(view, html`${head('Reports', html`<button class="btn btn-plain" id="csv" type="button">${ico('download')} Export CSV</button>`)}<div class="tabs" role="tablist">${Object.entries(R).map(([k, [l]]) => html`<button type="button" role="tab" data-tab="${k}" aria-selected="${String(k === now)}">${l}</button>`)}</div><form class="filters-row" id="f"><label>From<input name="from" type="date" value="${today(-29)}" required></label><label>To<input name="to" type="date" value="${today()}" required></label></form><div id="out"></div>`);
  const form = $('#f', view), url = (format) => `/reports/${R[now][1]}?${new URLSearchParams({ ...Object.fromEntries(new FormData(form)), unit: R[now][2] ?? 'day', format })}`;
  const COLS = { sales: [['Starting', (r) => date(r.period)], ['Paid orders', (r) => r.orders, 'num'], ['Discounts', (r) => money(r.discounts), 'num'], ['Delivery', (r) => money(r.delivery), 'num'], ['Sales', (r) => money(r.sales), 'num']], products: [['Product', (r) => html`${r.name}<small>${r.sku}</small>`], ['Orders', (r) => r.orders, 'num'], ['Sold', (r) => r.quantity, 'num'], ['Sales', (r) => money(r.revenue), 'num']], payments: [['Through', (r) => `${METHOD[r.provider]}${r.mode === 'test' ? ' (test)' : ''}`], ['Status', (r) => chip(r.status)], ['Payments', (r) => r.payments, 'num'], ['Amount', (r) => money(r.amount), 'num']],
    inventory: [['Product', (r) => html`${r.name}<small>${r.sku}</small>`], ['Counted', (r) => r.on_hand, 'num'], ['Held', (r) => r.reserved, 'num'], ['Available', (r) => r.available, 'num'], ['Sold in 30 days', (r) => r.sold_30_days, 'num'], ['Value at selling price', (r) => money(r.value), 'num']] };
  let turn = 0;
  const draw = async () => {
    const mine = ++turn, { rows } = await call(url('json')); if (mine !== turn) return;
    $$('[data-tab]', view).forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === now)); form.hidden = now === 'inventory';
    const kind = R[now][1], out = $('#out', view);
    if (kind === 'sales') {
      render(out, html`<div class="tiles"><div class="tile"><span>Sales</span><strong>${money(rows.reduce((n, r) => n + r.sales, 0))}</strong></div><div class="tile"><span>Paid orders</span><strong>${rows.reduce((n, r) => n + r.orders, 0)}</strong></div></div><section class="panel"><h2>${R[now][0]} (GHS)</h2><div id="chart"></div></section>${table([...rows].reverse(), COLS.sales)}`);
      barChart($('#chart', view), rows.map((r) => ({ label: now === 'month' ? new Date(r.period).toLocaleDateString('en-GH', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : short(r.period), value: r.sales, note: `${r.orders} ${r.orders === 1 ? 'order' : 'orders'}` })), { label: R[now][0], format: money, name: 'Sales' });
    } else render(out, table(rows, COLS[kind], 'Nothing in these dates.'));
  };
  const safe = () => draw().catch((e) => { if (!showErrors(form, e.fields)) toast(e.message, { error: true }); });
  $$('[data-tab]', view).forEach((b) => b.addEventListener('click', () => { now = b.dataset.tab; if (now === 'month') form.elements.from.value = today(-364); safe(); }));
  form.addEventListener('change', safe); form.addEventListener('submit', (e) => e.preventDefault());
  $('#csv', view).addEventListener('click', act(() => download(url('csv'), 'report.csv')));
  await draw();
}
