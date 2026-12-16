import { html, money } from '../html.js';
import { $, api, onSubmit, render } from '../core.js';
const form = $('#track');
form.elements.reference.value = new URLSearchParams(location.search).get('reference') ?? '';
const PAY = { PENDING: 'Waiting for payment', PAID: 'Paid', FAILED: 'Payment failed', ABANDONED: 'Expired', CANCELLED: 'Cancelled', REFUNDED: 'Refunded' };
const SHIP = { unfulfilled: 'Not started', processing: 'Being prepared', ready_for_pickup: 'Ready to collect', dispatched: 'On the way', delivered: 'Delivered', returned: 'Returned' };
onSubmit(form, async (f) => {
  const { order: o } = await api('/orders/track', { method: 'POST', body: Object.fromEntries(f) });
  render($('#result'), html`<div class="panel"><h2>${o.reference}</h2><dl class="totals"><div><dt>Payment</dt><dd>${PAY[o.status]}</dd></div><div><dt>Delivery</dt><dd>${SHIP[o.fulfilmentStatus]}</dd></div><div><dt>Total</dt><dd>${money(o.total)}</dd></div></dl><p>${o.items.map((i) => `${i.quantity} x ${i.name}`).join(', ')}</p>
    <ol class="timeline">${o.events.map((e) => html`<li><strong>${e.message}</strong><time>${new Date(e.created_at).toLocaleString('en-GH', { dateStyle: 'medium', timeStyle: 'short' })}</time></li>`)}</ol></div>`);
  $('#result').scrollIntoView({ block: 'nearest' });
});
