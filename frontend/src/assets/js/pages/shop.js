import { html, icon } from '../html.js';
import { $, render, root, shop } from '../core.js';
import { card, buyable } from '../views.js';
import { markWishes } from '../layout.js';
const s = await shop(), form = $('#filters'), grid = $('#grid'), PER = 12;
let shown = PER;
const q = new URLSearchParams(location.search);
const cats = s.categories.filter((c) => c.count !== 0 && s.products.some((p) => p.categories.includes(c.slug)));
render($('#cat-options'), html`<label class="pick"><input type="radio" name="category" value=""> <span>All products</span><em>${s.products.length}</em></label>${cats.map((c) => html`<label class="pick"><input type="radio" name="category" value="${c.slug}"> <span>${c.name}</span><em>${s.products.filter((p) => p.categories.includes(c.slug)).length}</em></label>`)}`);
for (const el of form.elements) { if (!el.name || !q.has(el.name) && el.type !== 'radio') continue; if (el.type === 'checkbox') el.checked = q.get(el.name) === '1'; else if (el.type === 'radio') el.checked = el.value === (q.get(el.name) ?? ''); else el.value = q.get(el.name); }
if (!form.elements.category.value) form.elements.category.value = '';
const SORT = { popular: (a, b) => (b.sold ?? 0) - (a.sold ?? 0) || b.bestseller - a.bestseller || (b.price != null) - (a.price != null) || b.featured - a.featured, newest: (a, b) => b.newArrival - a.newArrival || b.dateAdded.localeCompare(a.dateAdded),
  price_asc: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity), price_desc: (a, b) => (b.price ?? -1) - (a.price ?? -1), name: (a, b) => a.name.localeCompare(b.name) };
function update(push = true) {
  const f = Object.fromEntries(new FormData(form)), words = (f.q || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  const list = s.products.filter((p) => {
    const text = [p.name, p.category, p.shortDescription, ...(p.ingredients ?? [])].join(' ').toLowerCase();
    return words.every((w) => text.includes(w)) && (!f.category || p.categories.includes(f.category)) && (!f.min || (p.price ?? -1) >= Number(f.min)) && (!f.max || (p.price ?? Infinity) <= Number(f.max)) && (!f.featured || p.featured) && (!f.available || buyable(p));
  }).sort(SORT[f.sort] ?? SORT.popular);
  $('#title').textContent = f.category ? s.catName(f.category) : 'All products';
  $('#count').textContent = `${list.length} ${list.length === 1 ? 'product' : 'products'}${f.q ? ` for "${f.q}"` : ''}`;
  render(grid, list.length ? html`${list.slice(0, shown).map((p) => card(p, root))}` : html`<div class="empty wide"><p>No products match these choices.</p><button class="btn btn-buy" type="button" id="clear">Clear all filters</button></div>`);
  $('#more').hidden = list.length <= shown;
  $('#more').textContent = `Show ${Math.min(PER, list.length - shown)} more`;
  markWishes(grid);
  $('#clear')?.addEventListener('click', clear);
  if (push) { const p = new URLSearchParams(); for (const [k, v] of Object.entries(f)) if (v && !(k === 'sort' && v === 'popular')) p.set(k, v); history.replaceState(null, '', p.size ? `?${p}` : location.pathname); }
}
const clear = () => { form.reset(); form.elements.category.value = ''; shown = PER; update(); };
$('#clear-filters').addEventListener('click', clear);
form.addEventListener('input', () => { shown = PER; update(); });
form.addEventListener('submit', (e) => { e.preventDefault(); update(); });
$('#more').addEventListener('click', () => { shown += PER; update(); });
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { grid.classList.toggle('as-list', b.dataset.view === 'list'); document.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', x === b)); }));
update(false);
