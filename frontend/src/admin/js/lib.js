import { html, trusted, money, icon } from '../../assets/js/html.js';
import { $, $$, ApiError, API, render, toast, onSubmit, showErrors, date } from '../../assets/js/core.js';
export { html, trusted, money, $, $$, render, toast, onSubmit, showErrors, date, ApiError };
export const root = '../', ico = (n) => icon(n, root);

/* The dashboard session lives only in this tab and ends when the tab closes. */
const KEY = 'kedi.admin';
export const session = { get token() { try { return sessionStorage.getItem(KEY); } catch { return this.memory ?? null; } }, set token(v) { this.memory = v; try { v ? sessionStorage.setItem(KEY, v) : sessionStorage.removeItem(KEY); } catch { /* kept in memory */ } }, admin: null };
export const can = (p) => session.admin?.permissions.some((x) => x === '*' || x === p);
export async function call(path, { method = 'GET', body, raw = false } = {}) {
  if (!API) throw new ApiError(0, { message: 'The website was built without an API address, so the dashboard cannot connect. See docs/DEPLOYMENT.md.' });
  const form = body instanceof FormData;
  let res;
  try { res = await fetch(`${API}/api/admin${path}`, { method, body: form ? body : body && JSON.stringify(body), headers: { ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}), ...(body && !form ? { 'Content-Type': 'application/json' } : {}) } }); }
  catch { throw new ApiError(0, { message: 'The server cannot be reached. Check your internet connection and try again.' }); }
  if (raw && res.ok) return res;
  if (res.status === 204) return null;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && json.error?.code === 'sign_in_required') { session.token = null; dispatchEvent(new Event('admin:signed-out')); }
    throw new ApiError(res.status, json.error);
  }
  return json;
}
export async function download(path, fallback) {
  const res = await call(path, { raw: true }), name = /filename="(.+?)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallback;
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await res.blob()), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
/** Runs an action from a button and shows any problem as a message. */
export const act = (fn) => async (e) => { const b = e.currentTarget; b.disabled = true; try { await fn(b, e); } catch (err) { toast(err.message, { error: true }); if (!(err instanceof ApiError)) console.error(err); } finally { b.disabled = false; } };

export const when = (d) => (d ? new Date(d).toLocaleString('en-GH', { dateStyle: 'medium', timeStyle: 'short' }) : '');
export const today = (offset = 0) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const CHIP = { PAID: ['Paid', 'good'], PENDING: ['Pending', 'wait'], FAILED: ['Failed', 'bad'], ABANDONED: ['Abandoned', ''], CANCELLED: ['Cancelled', 'bad'], REFUNDED: ['Refunded', 'info'], unfulfilled: ['Not started', ''], processing: ['Preparing', 'wait'], ready_for_pickup: ['Ready to collect', 'info'], dispatched: ['Sent out', 'info'], delivered: ['Delivered', 'good'], returned: ['Returned', 'bad'],
  pending: ['Pending', 'wait'], successful: ['Successful', 'good'], failed: ['Failed', 'bad'], abandoned: ['Abandoned', ''], mismatch: ['Wrong amount', 'bad'], refunded: ['Refunded', 'info'], approved: ['Approved', 'good'], rejected: ['Rejected', 'bad'], in_stock: ['In stock', 'good'], low_stock: ['Low stock', 'wait'], out_of_stock: ['Out of stock', 'bad'], price_on_request: ['No price yet', ''] };
export const chip = (s) => { const [t, c] = CHIP[s] ?? [s, '']; return html`<span class="chip chip-${c}">${t}</span>`; };
export const METHOD = { paystack: 'Paystack', hubtel: 'Hubtel', whatsapp: 'WhatsApp', momo: 'Mobile Money', bank_transfer: 'Bank transfer', cod: 'Pay on delivery', manual: 'Recorded by hand' };

/** A table. Columns are [heading, cell(row), class]. */
export const table = (rows, cols, empty = 'Nothing here yet.') => rows.length ? html`<div class="tbl-box"><table class="tbl"><thead><tr>${cols.map(([h, , c]) => html`<th class="${c ?? ''}">${h}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${cols.map(([, f, c]) => html`<td class="${c ?? ''}">${f(r)}</td>`)}</tr>`)}</tbody></table></div>` : html`<div class="empty"><p>${empty}</p></div>`;
export const head = (title, ...actions) => html`<div class="view-head"><h1>${title}</h1><div class="actions">${actions}</div></div>`;
export const pager = (page, total, per) => total > per ? html`<div class="pager"><button class="btn btn-plain" type="button" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Previous</button><span>Page ${page} of ${Math.ceil(total / per)}</span><button class="btn btn-plain" type="button" data-page="${page + 1}" ${page * per >= total ? 'disabled' : ''}>Next</button></div>` : '';

export const field = (name, label, { type = 'text', value = '', hint, full, rows, options, required, attrs = {} } = {}) => {
  const id = `f-${name}`, extra = trusted(Object.entries(attrs).map(([k, v]) => String(html`${k}="${v}"`)).join(' ') + (required ? ' required' : ''));
  return html`<div class="field ${full ? 'full' : ''}"><label for="${id}">${label}</label>${options ? html`<select id="${id}" name="${name}" ${extra}>${options.map(([v, t]) => html`<option value="${v}" ${String(v) === String(value ?? '') ? trusted('selected') : ''}>${t}</option>`)}</select>` : rows ? html`<textarea id="${id}" name="${name}" rows="${rows}" ${extra}>${value ?? ''}</textarea>` : html`<input id="${id}" name="${name}" type="${type}" value="${value ?? ''}" ${extra}>`}${hint ? html`<p class="hint">${hint}</p>` : ''}</div>`;
};
export const check = (name, label, on, value = '1') => html`<label class="pick"><input type="checkbox" name="${name}" value="${value}" ${on ? trusted('checked') : ''}> <span>${label}</span></label>`;

export function dialog(title, body, { save = 'Save', onSave } = {}) {
  const el = $('#dialog'), modal = bootstrap.Modal.getOrCreateInstance(el);
  render($('#dialog-body'), html`<form><div class="modal-head"><h2 id="dialog-title">${title}</h2><button class="round" type="button" data-bs-dismiss="modal" aria-label="Close">${ico('x')}</button></div><div class="modal-body">${body}</div>${onSave ? html`<div class="modal-foot"><button class="btn btn-plain" type="button" data-bs-dismiss="modal">Close</button><button class="btn btn-buy" type="submit">${save}</button></div>` : ''}</form>`);
  if (onSave) onSubmit($('form', el), async (f) => { if ((await onSave(f)) !== false) modal.hide(); });
  modal.show();
  return el;
}
export const confirmBox = (title, text, save, onSave, extra = '') => dialog(title, html`<p>${text}</p>${extra}`, { save, onSave });

/** One-series bar chart with hover, keyboard focus and a table of the same numbers. */
export function barChart(el, data, { label, format = (n) => n, name }) {
  const W = 760, H = 230, L = 56, B = 26, T = 10, max = Math.max(...data.map((d) => d.value), 1), step = 10 ** Math.floor(Math.log10(max)), top = [1, 2, 2.5, 5, 10].map((m) => m * step).find((v) => v >= max);
  const w = (W - L) / data.length, bw = Math.min(24, w - 2), y = (v) => T + (H - T - B) * (1 - v / top), every = Math.ceil(data.length / 8);
  const bar = (d, i) => { const x = L + i * w + (w - bw) / 2, h = H - B - y(d.value), r = Math.min(4, h, bw / 2); return h > 0 ? `M${x} ${H - B}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}Z` : ''; };
  render(el, html`<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${[0, 0.5, 1].map((t) => html`<line class="grid-line" x1="${L}" x2="${W}" y1="${y(top * t)}" y2="${y(top * t)}"/><text x="${L - 8}" y="${y(top * t) + 4}" text-anchor="end">${(top * t).toLocaleString('en-GH')}</text>`)}
    ${data.map((d, i) => html`<rect class="hit" data-i="${i}" tabindex="0" aria-label="${d.label}: ${format(d.value)}" x="${L + i * w}" y="${T}" width="${w}" height="${H - T - B}"/><path class="bar" d="${bar(d, i)}" pointer-events="none"/>${i % every === 0 ? html`<text x="${L + i * w + w / 2}" y="${H - 8}" text-anchor="middle">${d.label}</text>` : ''}`)}</svg><div class="tip" hidden></div></div>
    <details><summary class="small">Show as a table</summary>${table(data, [['Period', (d) => d.label], [name, (d) => format(d.value), 'num']])}</details>`);
  const tip = $('.tip', el), box = $('.chart', el);
  const show = (e) => { const i = e.target.dataset?.i; if (i == null) return hide(); const d = data[i], s = box.clientWidth / W; tip.hidden = false; render(tip, html`<strong>${format(d.value)}</strong>${d.label}${d.note ? `, ${d.note}` : ''}`); tip.style.left = `${Math.max(60, Math.min(box.clientWidth - 60, (L + i * w + w / 2) * s))}px`; tip.style.top = `${Math.max(34, y(d.value) * s)}px`; };
  const hide = () => { tip.hidden = true; };
  box.addEventListener('pointermove', show); box.addEventListener('pointerleave', hide); box.addEventListener('focusin', show); box.addEventListener('focusout', hide);
}
