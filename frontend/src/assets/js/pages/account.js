import { html, money, icon } from '../html.js';
import { $, $$, api, cart, date, onSubmit, render, root, shop, signedIn, store, toast, wishlist } from '../core.js';
const STATUS = { PENDING: 'Waiting for payment', PAID: 'Paid', FAILED: 'Payment failed', ABANDONED: 'Expired', CANCELLED: 'Cancelled', REFUNDED: 'Refunded', unfulfilled: 'not sent yet', processing: 'being prepared', ready_for_pickup: 'ready to collect', dispatched: 'on the way', delivered: 'delivered', returned: 'returned' };
const page = document.body.dataset.account, hash = new URLSearchParams(location.hash.slice(1));
const enter = async (r) => { store.set('token', r.token); await wishlist.sync(); const next = new URLSearchParams(location.search).get('next'); location.href = root + (/^[a-z]+\.html$/.test(next ?? '') ? next : 'account/index.html'); };
const post = (path, f) => api(`/account/${path}`, { method: 'POST', body: f instanceof FormData ? Object.fromEntries(f) : f });
const say = (title, text, link = ['account/login.html', 'Sign in']) => render($('#account'), html`<div class="empty"><h1>${title}</h1><p>${text}</p><a class="btn btn-buy" href="${root}${link[0]}">${link[1]}</a></div>`);

if ((page === 'login' || page === 'register') && signedIn()) location.replace(`${root}account/index.html`);
if (page === 'login') onSubmit($('form', $('#account')), async (f) => enter(await post('login', f)));
if (page === 'register') onSubmit($('form', $('#account')), async (f) => enter(await post('register', f)));
if (page === 'forgot') onSubmit($('form', $('#account')), async (f) => { const r = await post('forgot-password', f); say('Check your email', r.message); });
if (page === 'reset') {
  if (!hash.get('token')) say('This link is not complete', 'Please ask for a new reset link.', ['account/forgot.html', 'Get a new link']);
  else onSubmit($('form', $('#account')), async (f) => { const r = await post('reset-password', { token: hash.get('token'), password: f.get('password') }); store.remove('token'); say('Password changed', r.message); });
}
if (page === 'verify') post('verify-email', { token: hash.get('token') ?? '' }).then((r) => say('Email confirmed', r.message, ['account/index.html', 'Go to your account']), (err) => say('This link did not work', err.message, ['account/index.html', 'Go to your account']));
if (page === 'unsubscribe') api('/newsletter/unsubscribe', { method: 'POST', body: { token: hash.get('token') ?? '' } }).then((r) => say('You are unsubscribed', r.message, ['shop.html', 'Back to the shop']), (err) => say('That did not work', err.message, ['contact.html', 'Contact us']));

if (page === 'home') {
  if (!signedIn()) location.replace(`${root}account/login.html`);
  else try { await home(); } catch (err) { if (err.status === 401) location.replace(`${root}account/login.html`); else say('We could not open your account', err.message, ['index.html', 'Go to the home page']); }
}
async function home() {
  const [{ customer: c }, { orders }, s] = await Promise.all([api('/account/me'), api('/account/orders'), shop()]);
  $('#hello').textContent = `Hello, ${c.fullName.split(' ')[0]}`;
  $('#verify-note').hidden = c.emailVerified;
  $('#resend').addEventListener('click', async () => toast((await post('resend-verification', {})).message));
  render($('#orders'), orders.length ? html`<div class="table-wrap"><table class="orders"><thead><tr><th>Order</th><th>Date</th><th>Status</th><th class="num">Total</th><th><span class="visually-hidden">Open</span></th></tr></thead><tbody>${orders.map((o) => html`<tr><td><strong>${o.reference}</strong><br><small>${o.items} ${o.items === 1 ? 'item' : 'items'}</small></td><td>${date(o.createdAt)}</td><td>${STATUS[o.status]}${o.status === 'PAID' ? `, ${STATUS[o.fulfilmentStatus]}` : ''}</td><td class="num">${money(o.total)}</td><td><a href="${root}order.html?order=${o.reference}">View</a></td></tr>`)}</tbody></table></div>` : html`<div class="empty"><p>You have not ordered anything yet.</p><a class="btn btn-buy" href="${root}shop.html">Browse products</a></div>`);
  const form = $('#profile');
  render(form.elements.region, html`<option value="">Choose a region</option>${s.regions.map((r) => html`<option>${r}</option>`)}`);
  for (const k of ['fullName', 'phone', 'whatsapp', 'address', 'city', 'region']) form.elements[k].value = c[k];
  form.elements.email.value = c.email;
  onSubmit(form, async (f) => { const b = Object.fromEntries(f); delete b.email; await api('/account/me', { method: 'PUT', body: b }); toast('Details saved.'); });
  onSubmit($('#password'), async (f) => { const r = await post('change-password', f); store.set('token', r.token); $('#password').reset(); toast(r.message); });
  $('#sign-out').addEventListener('click', async () => { await post('logout', {}).catch(() => {}); store.remove('token'); store.remove('wishlist'); store.remove('details'); location.href = `${root}index.html`; });
}
