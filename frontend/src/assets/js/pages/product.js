import { html, icon } from '../html.js';
import { $, $$, api, ApiError, date, onSubmit, recent, render, root, shop, signedIn, toast } from '../core.js';
import { card, productDetails } from '../views.js';
import { markWishes } from '../layout.js';
const slug = document.body.dataset.slug || new URLSearchParams(location.search).get('slug') || '';
const s = await shop();
const p = s.products.find((x) => x.slug === slug);
if (!p) {
  document.title = 'Product not found | KEDI Healthcare Ghana';
  render($('#product'), html`<div class="empty"><h1>This product is not in the shop</h1><p>It may have been removed or renamed.</p><a class="btn btn-buy" href="${root}shop.html">Browse all products</a></div>`);
  $('#after').hidden = true;
} else {
  const draw = () => { render($('#product'), productDetails(p, root, s.catName)); markWishes(); };
  if (!document.body.dataset.slug) document.title = `${p.name} | KEDI Healthcare Ghana`;
  draw();
  recent.add(p.id);
  const related = s.products.filter((x) => x.id !== p.id).map((x) => [x, x.categories.filter((c) => p.categories.includes(c)).length + (x.price != null) * 0.5]).filter(([, n]) => n >= 1).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([x]) => x);
  const fill = (id, list) => { $(id).closest('section').hidden = !list.length; render($(id), list.map((x) => card(x, root)).join('')); };
  fill('#related', related);
  fill('#recent', recent.ids().filter((id) => id !== p.id).map((id) => s.byId.get(id)).filter(Boolean).slice(0, 4));
  markWishes();

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-shot]');
    if (t) { const img = $('.shelf-big img'); if (img) img.src = t.dataset.shot; $$('[data-shot]').forEach((b) => b.setAttribute('aria-pressed', b === t)); }
  });
  // Picture zoom: follows the pointer on a computer, toggles on tap.
  const zoom = $('[data-zoom]');
  const point = (e) => { const r = zoom.getBoundingClientRect(); zoom.style.setProperty('--x', `${((e.clientX - r.left) / r.width) * 100}%`); zoom.style.setProperty('--y', `${((e.clientY - r.top) / r.height) * 100}%`); };
  zoom.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { point(e); zoom.classList.add('zoomed'); } });
  zoom.addEventListener('pointerleave', () => zoom.classList.remove('zoomed'));
  zoom.addEventListener('click', (e) => { if (!matchMedia('(hover: hover)').matches) { point(e); zoom.classList.toggle('zoomed'); } });

  const box = $('#reviews');
  try {
    const { reviews } = await api(`/products/${slug}`);
    render(box, html`${reviews.length ? reviews.map((r) => html`<figure class="quote"><blockquote>${r.body}</blockquote><figcaption>${r.name}, ${date(r.date)}<span class="stars" aria-label="${r.rating} out of 5">${'★'.repeat(r.rating)}</span></figcaption></figure>`) : html`<p>No reviews yet.</p>`}
      ${signedIn() ? html`<form id="review" class="panel"><h3>Write a review</h3><div class="field"><label for="rating">Rating</label><select id="rating" name="rating" required><option value="5">5, excellent</option><option value="4">4, good</option><option value="3">3, fair</option><option value="2">2, poor</option><option value="1">1, bad</option></select></div><div class="field"><label for="body">Your review</label><textarea id="body" name="body" rows="3" minlength="10" maxlength="1000" required></textarea></div><button class="btn btn-buy" type="submit">Send review</button></form>` : html`<p class="small"><a href="${root}account/login.html">Sign in</a> to review a product that you bought here.</p>`}`);
    onSubmit($('#review'), async (f) => { const r = await api(`/products/${slug}/reviews`, { method: 'POST', body: Object.fromEntries(f) }); $('#review').reset(); toast(r.message); });
  } catch (err) { if (!(err instanceof ApiError)) throw err; box.closest('section').hidden = true; }
}
