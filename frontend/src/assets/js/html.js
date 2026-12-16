/* Safe HTML templates. Everything put inside html`...` is escaped unless it is itself html`...`. */
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);
const part = (v) => (v == null || v === false || v === true ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : escape(v));
export const html = (strings, ...values) => new Safe(strings.reduce((out, s, i) => out + part(values[i - 1]) + s));
export const trusted = (s) => new Safe(s); // only for markup this code made itself
export const paragraphs = (text) => String(text ?? '').split(/\n{2,}/).filter(Boolean).map((p) => html`<p>${p}</p>`);
export const money = (n) => `GHS ${Number(n).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const icon = (name, root, cls = '') => html`<svg class="icon ${cls}" aria-hidden="true"><use href="${root}assets/images/icons.svg#${name}"></use></svg>`;
