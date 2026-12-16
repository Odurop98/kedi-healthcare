import { html, money, icon } from '../html.js';
import { $, api, date, render, root, signedIn, store, toast } from '../core.js';
const q = new URLSearchParams(location.search), reference = q.get('order') ?? '', payment = q.get('trxref') || q.get('reference');
const headers = { 'x-order-token': store.get('orders', {})[reference] ?? '' };
const box = $('#order');
const load = () => api(`/orders/${encodeURIComponent(reference)}`, { headers });
const HEAD = { PAID: ['Payment received', 'Thank you. We are preparing your order.'], PENDING: ['We have your order', 'We will contact you to confirm payment and delivery.'], FAILED: ['Payment did not go through', 'No money was taken for this order. You can place it again.'], ABANDONED: ['This order has expired', 'We did not receive a payment in time. You can place it again.'], CANCELLED: ['Order cancelled', 'This order has been cancelled.'], REFUNDED: ['Payment refunded', 'Your payment for this order was refunded.'] };
function draw(o) {
  const [title, text] = o.canPay ? ['Finish your payment', 'Your items are held for you. Pay now to complete the order.'] : HEAD[o.status];
  const how = o.status === 'PENDING' && (o.paymentMethod === 'momo' || o.paymentMethod === 'bank_transfer') ? o.paymentInstructions : '';
  render(box, html`<div class="receipt panel"><div class="receipt-head ${o.status === 'PAID' ? 'is-paid' : ''}">${icon(o.status === 'PAID' ? 'circle-check' : 'package', root)}<div><h1>${title}</h1><p>${text}</p></div></div>
    <p class="ref">Order reference <strong>${o.reference}</strong><br><small>${date(o.createdAt)}. Keep this reference to track your order.</small></p>
    ${how ? html`<div class="care"><p><strong>How to pay</strong><br>${how}<br>Use ${o.reference} as the payment reference.</p></div>` : ''}
    <ul class="mini">${o.items.map((i) => html`<li><span>${i.quantity} x ${i.name}</span><span>${money(i.lineTotal)}</span></li>`)}</ul>
    <dl class="totals"><div><dt>Subtotal</dt><dd>${money(o.subtotal)}</dd></div>${o.discount ? html`<div><dt>Discount</dt><dd>&minus;${money(o.discount)}</dd></div>` : ''}<div><dt>Delivery</dt><dd>${o.deliveryFee == null ? 'We will confirm the fee' : o.deliveryFee ? money(o.deliveryFee) : 'Free'}</dd></div><div class="grand"><dt>Total</dt><dd>${money(o.total)}</dd></div></dl>
    <p>${o.delivery.name}${o.delivery.address ? html`<br>${[o.delivery.address, o.delivery.city, o.delivery.region].filter(Boolean).join(', ')}` : ''}</p>
    <div class="actions">${o.canPay ? html`<button class="btn btn-gold" id="pay" type="button">Pay ${money(o.total)}</button>` : ''}<a class="btn btn-wa" id="wa" href="${o.whatsappUrl}">${icon('whatsapp', root)} ${o.paymentMethod === 'whatsapp' && o.status === 'PENDING' ? 'Send order on WhatsApp' : 'Ask about this order'}</a><a class="btn btn-plain" href="${root}shop.html">Continue shopping</a></div></div>`);
  $('#pay')?.addEventListener('click', async (e) => { e.target.disabled = true; try { location.href = (await api(`/orders/${encodeURIComponent(reference)}/pay`, { method: 'POST', headers })).checkoutUrl; } catch (err) { toast(err.message, { error: true }); e.target.disabled = false; } });
}
try {
  if (payment) {
    render(box, html`<div class="empty" role="status"><span class="spinner"></span><h1>Checking your payment</h1><p>This takes a few seconds. Please keep this page open.</p></div>`);
    for (let i = 0; i < 6; i++) { // Mobile Money can take a moment to settle
      const { status } = await api(`/payments/${encodeURIComponent(payment)}/verify`, { method: 'POST' }).catch(() => ({ status: 'pending' }));
      if (status !== 'pending') break;
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
  const { order } = await load();
  draw(order);
  let auto = null; try { auto = sessionStorage.getItem('kedi.openWhatsApp'); sessionStorage.removeItem('kedi.openWhatsApp'); } catch { /* the button is there */ }
  if (auto === order.reference) setTimeout(() => { location.href = order.whatsappUrl; }, 900);
} catch (err) {
  render(box, html`<div class="empty"><h1>We could not open this order</h1><p>${err.message}</p><a class="btn btn-buy" href="${root}track.html?reference=${encodeURIComponent(reference)}">Track with your phone number</a>${signedIn() ? '' : html` <a class="btn btn-plain" href="${root}account/login.html">Sign in</a>`}</div>`);
}
