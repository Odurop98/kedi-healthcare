/* Runs on every page: header, search, cart drawer, quick look, favourites, newsletter. */
import { html, money, icon } from './html.js';
import { $, $$, api, cart, render, root, shop, signedIn, toast, waLink, wishlist, onSubmit } from './core.js';
import { picture, productUrl, productDetails, stockBadge, quantity, action, buyable } from './views.js';
import { packArt } from './pack-art.js';

const go = (page) => { location.href = root + page; };

/* ---- Counters ---- */
function counts() {
  const n = cart.count();
  $$('[data-cart-count]').forEach((e) => { e.textContent = n; e.hidden = !n; });
  $$('[data-wish-count]').forEach((e) => { const w = wishlist.ids().length; e.textContent = w; e.hidden = !w; });
}
export function markWishes(el = document) {
  $$('[data-wish]', el).forEach((b) => { const on = wishlist.has(b.dataset.wish); b.setAttribute('aria-pressed', on); const t = $('span', b); if (t) t.textContent = on ? 'Saved to favourites' : 'Save to favourites'; });
}

/* ---- Cart drawer ---- */
export const cartLine = ({ p, quantity: q, total }) => html`<li class="line" data-line="${p.id}"><a class="line-pic" href="${productUrl(p, root)}" tabindex="-1" aria-hidden="true">${picture(p, root)}</a>
  <div class="line-main"><a class="line-name" href="${productUrl(p, root)}">${p.name}</a><span class="line-each">${money(p.price)} each</span>${quantity(q, p.maxQuantity, p.id)}</div>
  <div class="line-end"><strong>${money(total)}</strong><button class="link-btn" type="button" data-remove="${p.id}" aria-label="Remove ${p.name}">Remove</button></div></li>`;
async function drawer() {
  const body = $('#cart-body');
  if (!body) return;
  const v = await cart.view();
  v.notes.forEach((n) => toast(n, { error: true }));
  render(body, v.lines.length ? html`<ul class="lines">${v.lines.map(cartLine)}</ul>` : html`<div class="empty"><p>Your cart is empty.</p><a class="btn btn-buy" href="${root}shop.html">Browse products</a></div>`);
  render($('#cart-foot'), v.lines.length ? html`<div class="sum"><span>Subtotal</span><strong>${money(v.subtotal)}</strong></div><p class="small">Delivery is worked out at checkout.</p><a class="btn btn-gold w-100" href="${root}checkout.html">Go to checkout</a><a class="btn btn-plain w-100" href="${root}cart.html">View cart</a>` : '');
}
const openDrawer = () => bootstrap.Offcanvas.getOrCreateInstance('#cart-drawer').show();

/* ---- Quick look ---- */
async function preview(id) {
  const s = await shop(), p = s.byId.get(id);
  if (!p) return;
  render($('#preview-body'), html`<div class="preview"><div class="shelf">${picture(p, root, { eager: true })}</div><div><h2 id="preview-title">${p.name}</h2>${p.packSize ? html`<p class="pack-size">${p.packSize}</p>` : ''}
    <div class="detail-price">${p.price == null ? html`<span class="price price-ask">Price on request</span>` : html`<span class="price">${money(p.price)}</span>`} ${stockBadge(p)}</div><p>${p.description}</p>
    <div class="detail-buy">${buyable(p) ? quantity(1, p.maxQuantity) : ''}${buyable(p) ? html`<button class="btn btn-buy" type="button" data-add="${p.id}" data-from-qty>Add to cart</button>` : action(p, root)}</div><a href="${productUrl(p, root)}">See full details</a></div></div>`);
  bootstrap.Modal.getOrCreateInstance('#preview').show();
}

/* ---- Clicks anywhere on the page ---- */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button, [data-ask]');
  if (!b) return;
  const d = b.dataset;
  if (d.step) {
    const box = b.closest('.qty'), input = $('input', box);
    input.value = Math.max(1, Math.min(Number(input.max), Number(input.value) + Number(d.step)));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (d.add || d.buyNow) {
    const p = (await shop()).byId.get(d.add || d.buyNow);
    const input = ('fromQty' in d || d.buyNow) && $('.qty input', b.parentElement);
    const want = input ? Math.max(1, Math.trunc(Number(input.value)) || 1) : 1, added = p ? cart.add(p, want) : 0;
    if (d.buyNow) return go('checkout.html');
    if (!p) return toast('This product is not available right now.', { error: true });
    if (added < want) toast(added ? `Only ${added} more could be added.` : `You already have all ${p.maxQuantity} of ${p.name} that we have left.`, { error: true });
    if (added) { bootstrap.Modal.getInstance('#preview')?.hide(); $('#cart-drawer') ? openDrawer() : toast(`${p.name} added to your cart.`); }
  } else if (d.remove) { cart.remove(d.remove);
  } else if (d.wish) { const on = wishlist.toggle(d.wish); toast(on ? 'Saved to favourites.' : 'Removed from favourites.', on ? { link: { href: `${root}wishlist.html`, text: 'View' } } : {});
  } else if (d.preview) { preview(d.preview);
  } else if (d.ask) {
    const s = await shop(), p = s.byId.get(d.ask);
    location.href = waLink(s.settings.contact.whatsapp, `Hello KEDI Healthcare Ghana. Please tell me the price and availability of ${p?.name ?? 'a product'} (${d.ask}).`);
  }
});
document.addEventListener('change', async (e) => {
  const box = e.target.closest('.qty[data-qty]');
  if (box?.dataset.qty) cart.set(box.dataset.qty, Number(e.target.value), Number(e.target.max));
});
// A picture that fails to load is replaced by the drawn pack, so there is never a broken image.
document.addEventListener('error', async (e) => {
  const id = e.target instanceof HTMLImageElement && e.target.dataset.fallback;
  if (!id) return;
  const p = (await shop()).byId.get(id);
  if (p) { const s = document.createElement('span'); s.className = 'art'; s.innerHTML = packArt(p); e.target.replaceWith(s); }
}, true);

/* ---- Search suggestions ---- */
function search() {
  $$('form[data-search]').forEach((form) => {
    const input = $('input', form), list = $('.suggest', form);
    let at = -1, timer;
    const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); at = -1; };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const q = input.value.trim().toLowerCase();
        if (q.length < 2) return close();
        const { products } = await shop();
        const hits = products.filter((p) => [p.name, p.shortDescription, ...(p.ingredients ?? [])].join(' ').toLowerCase().includes(q)).sort((a, b) => b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)).slice(0, 6);
        render(list, hits.length ? hits.map((p, i) => html`<a role="option" id="${list.id}-${i}" href="${productUrl(p, root)}">${picture(p, root)}<span>${p.name}</span><em>${p.price == null ? 'Ask for price' : money(p.price)}</em></a>`).join('') : html`<p>No product matches "${input.value.trim()}". Press Enter to see everything.</p>`);
        list.hidden = false; input.setAttribute('aria-expanded', 'true'); at = -1;
      }, 120);
    });
    input.addEventListener('keydown', (e) => {
      const o = $$('a', list);
      if (e.key === 'Escape') close();
      if (!list.hidden && o.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + o.length) % o.length; o.forEach((a, i) => a.classList.toggle('on', i === at)); input.setAttribute('aria-activedescendant', o[at].id); }
      if (e.key === 'Enter' && at >= 0) { e.preventDefault(); location.href = o[at].href; }
    });
    document.addEventListener('click', (e) => { if (!form.contains(e.target)) close(); });
  });
}

/* ---- Settings saved in the dashboard replace the text published with the page ---- */
async function liveDetails() {
  const { settings: s } = await shop(), c = s.contact;
  const bar = $('#announcement');
  if (bar) { const a = s.announcement; bar.hidden = !a?.enabled || !a.text; if (!bar.hidden) render(bar, a.link ? html`<a href="${/^https:/.test(a.link) ? a.link : root + a.link}">${a.text}</a>` : html`<span>${a.text}</span>`); }
  $$('[data-wa]').forEach((a) => { a.href = waLink(c.whatsapp, a.dataset.wa || 'Hello KEDI Healthcare Ghana, I would like some help.'); });
  $$('[data-phones]').forEach((el) => render(el, c.phones.map((p) => html`<a href="tel:${p.replace(/\s/g, '').replace(/^0/, '+233')}">${p}</a>`).join('')));
  $$('[data-email]').forEach((el) => { el.href = `mailto:${c.email}`; el.textContent = c.email; });
  $$('[data-address]').forEach((el) => { el.textContent = c.address; });
  $$('[data-hours]').forEach((el) => { el.textContent = c.openingHours || 'Please call us before you visit.'; });
}

onSubmit($('#newsletter'), async (f) => {
  const r = await api('/newsletter', { method: 'POST', body: { email: f.get('email') } });
  $('#newsletter').reset(); toast(r.message);
});
$$('[data-account-link]').forEach((a) => { if (signedIn()) { a.href = `${root}account/index.html`; a.setAttribute('aria-label', 'Your account'); } });
const up = $('#to-top');
if (up) { addEventListener('scroll', () => { up.classList.toggle('show', scrollY > 700); }, { passive: true }); up.addEventListener('click', () => scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })); }
addEventListener('kedi:cart', () => { counts(); drawer(); });
addEventListener('kedi:wishlist', () => { counts(); markWishes(); });
addEventListener('storage', (e) => { if (e.key === 'kedi.cart') { counts(); drawer(); } });
counts(); markWishes(); search(); drawer(); liveDetails().catch(() => {});
export { productDetails };
