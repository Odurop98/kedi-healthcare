import { config } from './config.js';
export const root = document.documentElement.dataset.root || './';
export const API = config.apiUrl;

/* ---- Browser storage. It can be blocked or full, so every use is guarded. ---- */
export const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(`kedi.${key}`)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(`kedi.${key}`, JSON.stringify(value)); } catch { /* the page still works without it */ } },
  remove(key) { try { localStorage.removeItem(`kedi.${key}`); } catch { /* same */ } },
};

/* ---- API ---- */
export class ApiError extends Error { constructor(status, error = {}) { super(error.message || 'Something went wrong. Please try again.'); Object.assign(this, { status, code: error.code, fields: error.fields, items: error.items }); } }
export const isOffline = (err) => err.status === 0;
export async function api(path, { method = 'GET', body, headers = {}, timeout = 25000 } = {}) {
  if (!API) throw new ApiError(0, { code: 'offline', message: 'Online ordering is not switched on yet. Please order on WhatsApp.' });
  const token = store.get('token', null);
  let res;
  try {
    res = await fetch(`${API}/api${path}`, { method, signal: AbortSignal.timeout(timeout), body: body ? JSON.stringify(body) : undefined,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers } });
  } catch { throw new ApiError(0, { code: 'offline', message: 'We cannot reach the shop right now. Check your connection, or order on WhatsApp.' }); }
  if (res.status === 204) return null;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && json.error?.code === 'sign_in_required') store.remove('token');
    throw new ApiError(res.status, json.error);
  }
  return json;
}

/* ---- Catalogue and shop settings: live from the API, or from the files published with the site ---- */
let loading;
export function shop() {
  return (loading ??= (async () => {
    const file = (f) => fetch(`${root}data/${f}`).then((r) => r.json());
    let info, list, live = true;
    try { [info, list] = await Promise.all([api('/store', { timeout: 9000 }), api('/products', { timeout: 9000 })]); }
    catch { live = false; [info, list] = await Promise.all([file('store.json'), file('products.json')]); }
    const byId = new Map(list.products.map((p) => [p.id, p]));
    return { ...info, live, products: list.products, byId, catName: (slug) => info.categories.find((c) => c.slug === slug)?.name ?? '' };
  })());
}

/* ---- Cart, favourites, recently viewed. Only product codes and quantities are stored, never prices. ---- */
const changed = (name) => dispatchEvent(new CustomEvent(`kedi:${name}`));
export const cart = {
  lines: () => store.get('cart', []).filter((l) => l && typeof l.id === 'string' && l.quantity > 0),
  save(lines) { store.set('cart', lines); changed('cart'); },
  count: () => cart.lines().reduce((n, l) => n + l.quantity, 0),
  add(p, quantity = 1) {
    const lines = cart.lines(), line = lines.find((l) => l.id === p.id), max = p.maxQuantity;
    const next = Math.min(max, (line?.quantity ?? 0) + quantity);
    const added = next - (line?.quantity ?? 0);
    if (line) line.quantity = next; else if (next > 0) lines.push({ id: p.id, quantity: next });
    cart.save(lines);
    return added;
  },
  set(id, quantity, max = 50) { cart.save(cart.lines().map((l) => (l.id === id ? { ...l, quantity: Math.max(1, Math.min(max, Math.trunc(quantity) || 1)) } : l))); },
  remove(id) { cart.save(cart.lines().filter((l) => l.id !== id)); },
  clear() { cart.save([]); store.remove('discount'); },
  /** Matches the cart with the current catalogue and drops or reduces what is no longer available. */
  async view() {
    const s = await shop(), notes = [], lines = [];
    for (const l of cart.lines()) {
      const p = s.byId.get(l.id);
      if (!p || p.price == null || p.maxQuantity < 1) { notes.push(`${p?.name ?? 'A product'} is no longer available, so we took it out of your cart.`); continue; }
      const quantity = Math.min(l.quantity, p.maxQuantity);
      if (quantity < l.quantity) notes.push(`Only ${quantity} of ${p.name} left, so we changed the quantity.`);
      lines.push({ p, quantity, total: Math.round(p.price * 100) * quantity / 100 });
    }
    if (notes.length) cart.save(lines.map((l) => ({ id: l.p.id, quantity: l.quantity })));
    return { lines, notes, subtotal: Math.round(lines.reduce((n, l) => n + l.total * 100, 0)) / 100 };
  },
};
export const signedIn = () => Boolean(store.get('token', null));
export const wishlist = {
  ids: () => store.get('wishlist', []),
  has: (id) => wishlist.ids().includes(id),
  toggle(id) {
    const on = !wishlist.has(id);
    store.set('wishlist', on ? [id, ...wishlist.ids()] : wishlist.ids().filter((x) => x !== id));
    changed('wishlist');
    if (signedIn()) (on ? api('/account/wishlist', { method: 'POST', body: { ids: [id] } }) : api(`/account/wishlist/${encodeURIComponent(id)}`, { method: 'DELETE' })).catch(() => {});
    return on;
  },
  async sync() {
    if (!signedIn()) return;
    try { const r = await api('/account/wishlist', { method: 'POST', body: { ids: wishlist.ids() } }); store.set('wishlist', r.products.map((p) => p.id)); changed('wishlist'); } catch { /* stays local */ }
  },
};
export const recent = { ids: () => store.get('recent', []), add: (id) => store.set('recent', [id, ...recent.ids().filter((x) => x !== id)].slice(0, 8)) };

/* ---- Small helpers ---- */
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const render = (el, markup) => { if (el) el.innerHTML = String(markup); return el; };
export const waLink = (number, text) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
export const date = (d) => new Date(d).toLocaleDateString('en-GH', { day: 'numeric', month: 'long', year: 'numeric' });

export function toast(message, { error = false, link } = {}) {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.append(box); }
  const t = document.createElement('div');
  t.className = `shop-toast${error ? ' is-error' : ''}`;
  t.append(Object.assign(document.createElement('span'), { textContent: message }));
  if (link) t.append(Object.assign(document.createElement('a'), { href: link.href, textContent: link.text }));
  box.replaceChildren(t);
  setTimeout(() => t.remove(), error ? 7000 : 4000);
}

/** Puts server and browser errors beside the right fields. Field names match the API, such as customer.phone. */
export function showErrors(form, fields = {}) {
  $$('.field-error', form).forEach((e) => e.remove());
  $$('[aria-invalid]', form).forEach((e) => { e.removeAttribute('aria-invalid'); e.removeAttribute('aria-describedby'); });
  let first;
  for (const [name, message] of Object.entries(fields)) {
    const input = form.elements[name], el = input instanceof RadioNodeList ? input[0] : input;
    if (!el) continue;
    const note = Object.assign(document.createElement('p'), { className: 'field-error', id: `err-${name.replace(/\W/g, '-')}`, textContent: message });
    (el.closest('.field, fieldset') ?? el.parentElement).append(note);
    el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', note.id);
    first ??= el;
  }
  first?.focus();
  return Boolean(first);
}
/** Sends a form once, with a busy button and errors in place. */
export function onSubmit(form, send) {
  form?.setAttribute('novalidate', '');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = e.submitter ?? $('[type=submit]', form), label = button.innerHTML;
    if (button.disabled) return;
    const missing = {};
    for (const el of form.elements) if (el.name && !el.disabled && !el.validity.valid) missing[el.name] ??= el.validity.valueMissing ? 'Please fill this in.' : el.type === 'email' ? 'Please enter a valid email address.' : el.validity.tooShort ? `Use at least ${el.minLength} characters.` : el.validationMessage;
    if (showErrors(form, missing)) return;
    button.disabled = true; button.textContent = 'Please wait…';
    try { await send(new FormData(form), button); }
    catch (err) { if (!showErrors(form, err.fields)) toast(err.message, { error: true }); if (!(err instanceof ApiError)) console.error(err); }
    finally { button.disabled = false; button.innerHTML = label; }
  });
}
