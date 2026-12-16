import { html, $, $$, render, root, ico, session, call, can, onSubmit, toast, act, when } from './lib.js';
import { API } from '../../assets/js/core.js';
import * as catalogue from './catalogue.js';
import * as sales from './sales.js';
import * as site from './site.js';

const NAV = [['overview', 'Overview', 'layout-dashboard', 'dashboard.read', sales.overview], ['orders', 'Orders', 'shopping-bag', 'orders.read', sales.orders], ['products', 'Products', 'package', 'products.read', catalogue.products], ['categories', 'Categories', 'tag', 'products.read', catalogue.categories], ['inventory', 'Inventory', 'boxes', 'inventory.read', catalogue.inventory],
  ['payments', 'Payments', 'credit-card', 'payments.read', sales.payments], ['customers', 'Customers', 'users', 'customers.read', sales.customers], ['promotions', 'Promotions', 'megaphone', 'promotions.read', catalogue.promotions], ['reports', 'Reports', 'bar-chart-3', 'reports.read', sales.reports],
  ['reviews', 'Reviews', 'star', 'content.read', site.reviews], ['messages', 'Messages', 'mail', 'customers.read', site.messages], ['content', 'Website content', 'file-text', 'content.read', site.content], ['settings', 'Settings', 'settings', 'settings.read', site.settings], ['team', 'Team', 'lock', 'team.manage', site.team]];
const app = $('#app'), logo = html`<div class="brand"><img src="${root}assets/images/brand/icon.svg" alt="" width="40" height="40"><span><b>KEDI</b><small>Healthcare Ghana</small></span></div>`;
const email = html`<div class="field"><label for="em">Email</label><input id="em" name="email" type="email" required autocomplete="username"></div>`;
const pass = (name, label, auto) => html`<div class="field"><label for="${name}">${label}</label><input id="${name}" name="${name}" type="password" required ${auto === 'new-password' ? 'minlength=10' : ''} autocomplete="${auto}"></div>`;
const gate = (title, body, send) => { render(app, html`<main class="login"><form class="panel">${logo}<h1>${title}</h1><br>${body}</form></main>`); onSubmit($('form', app), send); };
const enter = (r) => { session.token = r.token; session.admin = r.admin; if (r.admin.mustChangePassword) return newPassword(); if (/reset|login|forgot/.test(location.hash)) location.hash = '#/'; draw(); };

function login() {
  gate('Sign in to the dashboard', html`${API ? '' : html`<div class="care"><p>This website was built without an API address, so the dashboard cannot connect yet. See docs/DEPLOYMENT.md.</p></div>`}${email}${pass('password', 'Password', 'current-password')}<button class="btn btn-buy w-100" type="submit">Sign in</button><p class="small"><br><a href="#/forgot">Forgot your password?</a></p>`,
    async (f) => enter(await call('/auth/login', { method: 'POST', body: Object.fromEntries(f) })));
}
const forgot = () => gate('Reset your password', html`${email}<button class="btn btn-buy w-100" type="submit">Send reset link</button><p class="small"><br><a href="#/">Back to sign in</a></p>`, async (f) => { toast((await call('/auth/forgot-password', { method: 'POST', body: Object.fromEntries(f) })).message); });
const reset = (token) => gate('Choose a new password', html`${pass('password', 'New password', 'new-password')}<button class="btn btn-buy w-100" type="submit">Save password</button>`, async (f) => { const r = await call('/auth/reset-password', { method: 'POST', body: { token, password: f.get('password') } }); toast(r.message); location.hash = '#/'; });
const newPassword = () => gate('Choose your own password', html`<p>You signed in with a starting password. Choose a new one that only you know.</p>${pass('current', 'Starting password', 'current-password')}${pass('password', 'New password', 'new-password')}<p class="hint">Use at least 10 characters.</p><br><button class="btn btn-buy w-100" type="submit">Save and continue</button>`, async (f) => enter(await call('/auth/change-password', { method: 'POST', body: Object.fromEntries(f) })));

async function alerts(open = false) {
  const { alerts: list, unread } = await call('/alerts'), b = $('#bell b');
  if (b) { b.textContent = unread; b.hidden = !unread; }
  if (open) { render($('#alert-list'), list.length ? list.map((a) => html`<a class="alert-row ${a.read_at ? '' : 'new'}" href="${a.link || '#/'}" data-bs-dismiss="offcanvas"><span>${a.message}</span><time>${when(a.created_at)}</time></a>`).join('') : html`<p>No notifications yet.</p>`); await call('/alerts/read', { method: 'POST' }); if (b) b.hidden = true; }
}
let shown = 0;
async function draw() {
  const [, name = '', id = ''] = location.hash.split('/');
  if (name === 'reset') return reset(id);
  if (!session.token) return name === 'forgot' ? forgot() : login();
  if (!session.admin) { try { session.admin = (await call('/auth/me')).admin; } catch (err) { if (!session.token) return login(); return render(app, html`<main class="login"><div class="empty"><h1>The dashboard could not open</h1><p>${err.message}</p><a class="btn btn-buy" href="">Try again</a></div></main>`); } }
  if (session.admin.mustChangePassword) return newPassword();
  const mine = NAV.filter(([, , , p]) => can(p)), item = mine.find(([n]) => n === name) ?? mine[0], turn = ++shown;
  if (!$('.shell')) {
    render(app, html`<div class="shell"><aside class="side">${logo}<nav aria-label="Dashboard">${mine.map(([n, l, i]) => html`<a href="#/${n}" data-nav="${n}">${ico(i)}<span>${l}</span></a>`)}</nav></aside><div><div class="top"><span>${session.admin.name}, ${session.admin.role}</span><a class="btn btn-plain" href="${root}index.html" target="_blank" rel="noopener">View website</a><button class="round" id="bell" type="button" data-bs-toggle="offcanvas" data-bs-target="#alerts" aria-label="Notifications">${ico('bell')}<b class="count" hidden></b></button><button class="round" id="out" type="button" aria-label="Sign out">${ico('log-out')}</button></div><main class="view" id="view"></main></div></div>
      <div class="offcanvas offcanvas-end" id="alerts" tabindex="-1" aria-labelledby="alerts-title"><div class="offcanvas-header"><h2 id="alerts-title">Notifications</h2><button class="round" type="button" data-bs-dismiss="offcanvas" aria-label="Close">${ico('x')}</button></div><div class="offcanvas-body" id="alert-list"></div></div><div class="invoice" id="invoice"></div>`);
    $('#out').addEventListener('click', async () => { await call('/auth/logout', { method: 'POST' }).catch(() => {}); session.token = null; session.admin = null; location.hash = '#/'; login(); });
    $('#alerts').addEventListener('show.bs.offcanvas', () => alerts(true).catch((e) => toast(e.message, { error: true })));
  }
  $$('[data-nav]').forEach((a) => a.toggleAttribute('aria-current', a.dataset.nav === item[0]));
  alerts().catch(() => {});
  // Each screen draws into its own box, so a slow screen cannot overwrite the one opened after it.
  const box = document.createElement('div');
  render(box, html`<div class="empty"><span class="spinner"></span></div>`);
  $('#view').replaceChildren(box);
  scrollTo(0, 0);
  try { await item[4](box, id); } catch (err) { if (session.token && turn === shown) render(box, html`<div class="empty"><h1>This screen could not open</h1><p>${err.message}</p></div>`); if (!err.status && err.status !== 0) console.error(err); }
}
addEventListener('hashchange', draw);
addEventListener('admin:signed-out', () => { if (!$('.shell')) return; session.admin = null; bootstrap.Modal.getInstance('#dialog')?.hide(); login(); toast('You were signed out. Please sign in again.'); });
setInterval(() => { if (session.admin && $('.shell') && !document.hidden) alerts().catch(() => {}); }, 60_000);
draw();
