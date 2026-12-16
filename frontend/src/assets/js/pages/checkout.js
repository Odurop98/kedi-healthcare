import { html, money, icon } from '../html.js';
import { $, $$, api, ApiError, cart, isOffline, onSubmit, render, root, shop, signedIn, store, toast, waLink } from '../core.js';
import { orderMessage } from '../whatsapp.js';
let turn = 0;
const s = await shop(), form = $('#checkout');
const view = await cart.view();
view.notes.forEach((n) => toast(n, { error: true }));
const methods = s.live ? s.paymentMethods : [{ id: 'whatsapp', label: 'Order on WhatsApp', detail: 'Agree payment with our team in chat' }];
const ICONS = { paystack: 'credit-card', hubtel: 'smartphone', momo: 'smartphone', bank_transfer: 'landmark', cod: 'banknote', whatsapp: 'whatsapp' };

if (!view.lines.length) { form.hidden = true; $('#nothing').hidden = false; } else setup();
async function setup() {
  render($('#zones'), html`${s.deliveryZones.map((z) => html`<label class="choice"><input type="radio" name="delivery.zoneId" value="${z.id}" data-kind="${z.kind}" required><span><strong>${z.name}</strong><small>${[z.fee == null ? (z.kind === 'pickup' ? 'Free' : 'We will confirm the fee with you') : z.fee ? money(z.fee) : 'Free', z.freeOver ? `free over ${money(z.freeOver)}` : '', z.eta].filter(Boolean).join(', ')}</small></span></label>`)}`);
  render($('#methods'), html`${methods.map((m) => html`<label class="choice"><input type="radio" name="paymentMethod" value="${m.id}" required>${icon(ICONS[m.id], root)}<span><strong>${m.label}</strong><small>${m.detail}${m.testMode ? ' (test mode, no real money moves)' : ''}</small></span></label>`)}`);
  if (!methods.length) render($('#methods'), html`<p>Ordering is paused right now. Please call us to place an order.</p>`);
  render($('#region'), html`<option value="">Choose a region</option>${s.regions.map((r) => html`<option>${r}</option>`)}`);
  const saved = store.get('details', {});
  if (signedIn()) try { const { customer: c } = await api('/account/me'); Object.assign(saved, { 'customer.fullName': c.fullName, 'customer.phone': c.phone, 'customer.whatsapp': c.whatsapp, 'customer.email': c.email, 'delivery.address': c.address || saved['delivery.address'], 'delivery.city': c.city || saved['delivery.city'], 'delivery.region': c.region || saved['delivery.region'] }); } catch { /* fill in by hand */ }
  for (const [k, v] of Object.entries(saved)) if (v && form.elements[k]) form.elements[k].value = v;
  const zone = store.get('zone', null);
  const choice = zone && $(`[name="delivery.zoneId"][value="${Number(zone)}"]`, form);
  if (choice) choice.checked = true;
  if (methods.length === 1) $('#methods input').checked = true;
  form.elements.discountCode.value = store.get('discount', '');
  $('#code-field').hidden = !s.live;
  form.addEventListener('change', refresh);
  refresh();
}
async function refresh() {
  const mine = ++turn, chosen = $('[name="delivery.zoneId"]:checked', form), zone = s.deliveryZones.find((z) => z.id === Number(chosen?.value));
  const method = $('[name=paymentMethod]:checked', form)?.value, online = method === 'paystack' || method === 'hubtel';
  $('#address').hidden = zone?.kind === 'pickup';
  for (const n of ['address', 'city', 'region']) { const el = form.elements[`delivery.${n}`]; el.disabled = zone?.kind === 'pickup'; el.required = zone?.kind !== 'pickup'; }
  // Choosing a region outside the delivery option switches to the option that covers it.
  const region = form.elements['delivery.region'].value;
  if (region && (!zone || (zone.kind === 'delivery' && zone.regions.length && !zone.regions.includes(region)))) {
    const right = s.deliveryZones.find((z) => z.kind === 'delivery' && (!z.regions.length || z.regions.includes(region)));
    if (right) { $(`[name="delivery.zoneId"][value="${right.id}"]`, form).checked = true; return refresh(); }
  }
  $('#pickup-note').hidden = zone?.kind !== 'pickup'; $('#pickup-note').textContent = zone?.instructions ?? '';
  form.elements['customer.email'].required = online;
  $('#email-hint').textContent = online ? 'Needed for your payment receipt.' : 'Optional. We will send your order details here.';
  render($('#place'), method === 'whatsapp' ? html`${icon('whatsapp', root)} Checkout with WhatsApp` : online ? html`${icon('lock', root)} Pay now` : 'Place order');
  $('#place').classList.toggle('btn-wa', method === 'whatsapp');
  const code = form.elements.discountCode.value.trim();
  let q = { subtotal: view.subtotal, discount: 0, delivery: zone?.kind === 'pickup' ? 0 : null, total: view.subtotal };
  if (s.live) try { q = await api('/cart/quote', { method: 'POST', body: { items: cart.lines(), discountCode: code, zoneId: zone?.id ?? null, phone: form.elements['customer.phone'].value } }); } catch { /* checked again when the order is placed */ }
  if (mine !== turn) return;
  render($('#summary'), html`<ul class="mini">${view.lines.map((l) => html`<li><span>${l.quantity} x ${l.p.name}</span><span>${money(l.total)}</span></li>`)}</ul><dl class="totals"><div><dt>Subtotal</dt><dd>${money(q.subtotal)}</dd></div>${q.discount ? html`<div><dt>Discount</dt><dd>&minus;${money(q.discount)}</dd></div>` : ''}<div><dt>Delivery</dt><dd>${!zone ? 'Choose an option' : q.delivery == null ? 'We will confirm the fee' : q.delivery ? money(q.delivery) : 'Free'}</dd></div><div class="grand"><dt>Total</dt><dd>${money(q.total)}</dd></div></dl>${zone && q.delivery == null ? html`<p class="small">The delivery fee is not in this total. Our team will agree it with you before sending your order.</p>` : ''}${q.discountError ? html`<p class="field-error">${q.discountError}</p>` : ''}`);
}

onSubmit(form, async (f) => {
  const g = (k) => String(f.get(k) ?? '').trim();
  const body = { items: cart.lines(), discountCode: g('discountCode'), paymentMethod: g('paymentMethod'), customer: { fullName: g('customer.fullName'), phone: g('customer.phone'), whatsapp: g('customer.whatsapp'), email: g('customer.email') },
    delivery: { zoneId: Number(g('delivery.zoneId')), address: g('delivery.address'), city: g('delivery.city'), region: g('delivery.region'), instructions: g('delivery.instructions') } };
  if (f.get('remember')) store.set('details', Object.fromEntries(['customer.fullName', 'customer.phone', 'customer.whatsapp', 'customer.email', 'delivery.address', 'delivery.city', 'delivery.region'].map((k) => [k, g(k)]))); else store.remove('details');
  // The same details always send the same key, so pressing the button twice cannot make two orders.
  const print = JSON.stringify(body), last = store.get('attempt', {});
  const key = last.print === print ? last.key : [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('');
  store.set('attempt', { print, key });
  let r;
  try { r = await api('/orders', { method: 'POST', body: { ...body, idempotencyKey: key }, timeout: 60000 }); }
  catch (err) {
    if (err.code === 'out_of_stock' || err.code === 'product_unavailable') { toast(err.message, { error: true }); setTimeout(() => { location.href = `${root}cart.html`; }, 2500); return; }
    if (!(err instanceof ApiError) || !isOffline(err) || body.paymentMethod !== 'whatsapp') throw err;
    // The shop's server is unreachable: the order still goes through in WhatsApp, with a temporary reference.
    if (!/^\+?[\d\s()-]{9,20}$/.test(body.customer.phone)) throw new ApiError(400, { message: 'Please check the highlighted details.', fields: { 'customer.phone': 'Please enter a valid phone number, for example 024 123 4567.' } });
    const reference = `WEB-${key.slice(0, 6).toUpperCase()}`, zone = s.deliveryZones.find((z) => z.id === body.delivery.zoneId);
    location.href = waLink(s.settings.contact.whatsapp, orderMessage({ reference, customer: body.customer, lines: view.lines, subtotal: view.subtotal, zone, delivery: body.delivery }));
    return;
  }
  store.set('orders', { ...store.get('orders', {}), [r.reference]: r.accessToken });
  store.remove('attempt'); cart.clear();
  if (r.checkoutUrl) { location.href = r.checkoutUrl; return; }
  if (body.paymentMethod === 'whatsapp') try { sessionStorage.setItem('kedi.openWhatsApp', r.reference); } catch { /* the button on the next page does the same */ }
  location.href = `${root}order.html?order=${encodeURIComponent(r.reference)}`;
});
