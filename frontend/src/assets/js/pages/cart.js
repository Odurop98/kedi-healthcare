import { html, money } from '../html.js';
import { $, api, cart, onSubmit, render, root, shop, store, toast } from '../core.js';
import { cartLine } from '../layout.js';
const s = await shop();
let zoneId = store.get('zone', null), turn = 0;
async function draw() {
  const mine = ++turn, v = await cart.view(), box = $('#cart-page');
  if (!v.lines.length) return render(box, html`<div class="empty"><h2>Your cart is empty</h2><p>Add a product and it will show up here.</p><a class="btn btn-buy" href="${root}shop.html">Browse products</a></div>`);
  const code = store.get('discount', '');
  let q = { subtotal: v.subtotal, discount: 0, delivery: null, total: v.subtotal };
  if (s.live) try { q = await api('/cart/quote', { method: 'POST', body: { items: cart.lines(), discountCode: code, zoneId } }); } catch { /* the local sum still shows */ }
  if (mine !== turn) return;
  const zone = s.deliveryZones.find((z) => z.id === zoneId);
  render(box, html`<div class="cart-grid"><div><ul class="lines lines-page">${v.lines.map(cartLine)}</ul><a href="${root}shop.html">Continue shopping</a></div>
    <aside class="panel summary"><h2>Order summary</h2>
      <div class="field"><label for="zone">Estimate delivery</label><select id="zone"><option value="">Choose an option</option>${s.deliveryZones.map((z) => html`<option value="${z.id}" ${z.id === zoneId ? 'selected' : ''}>${z.name}</option>`)}</select></div>
      ${s.live ? html`<form id="code" class="inline-form"><div class="field"><label for="discountCode">Discount code</label><input id="discountCode" name="discountCode" value="${code}" maxlength="40" autocomplete="off"></div><button class="btn btn-plain" type="submit">Apply</button></form>${q.discountError ? html`<p class="field-error">${q.discountError}</p>` : ''}` : ''}
      <dl class="totals"><div><dt>Subtotal</dt><dd>${money(q.subtotal)}</dd></div>${q.discount ? html`<div><dt>Discount</dt><dd>&minus;${money(q.discount)}</dd></div>` : ''}<div><dt>Delivery</dt><dd>${!zone ? 'Choose an option' : q.delivery == null ? (zone.kind === 'pickup' ? 'Free' : 'We will confirm the fee') : q.delivery ? money(q.delivery) : 'Free'}</dd></div><div class="grand"><dt>Total</dt><dd>${money(q.total)}</dd></div></dl>
      <a class="btn btn-gold w-100" href="${root}checkout.html">Go to checkout</a></aside></div>`);
  $('#zone').addEventListener('change', (e) => { zoneId = Number(e.target.value) || null; store.set('zone', zoneId); draw(); });
  onSubmit($('#code'), async (f) => { store.set('discount', f.get('discountCode').trim().toUpperCase()); await draw(); if (store.get('discount', '') && !$('#cart-page .field-error')) toast('Discount applied.'); });
}
addEventListener('kedi:cart', draw);
draw();
