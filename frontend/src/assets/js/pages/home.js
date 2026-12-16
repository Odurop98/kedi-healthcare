import { html } from '../html.js';
import { $, $$, api, render, root, shop, recent } from '../core.js';
import { card, imageUrl } from '../views.js';
import { markWishes } from '../layout.js';
const s = await shop();
const fill = (id, list) => { const el = $(id); if (!el) return; el.closest('section').hidden = !list.length; if (list.length) render(el, list.map((p) => card(p, root)).join('')); };
fill('#featured', s.products.filter((p) => p.featured).slice(0, 8));
fill('#bestsellers', [...s.products].filter((p) => p.sold > 0 || p.bestseller).sort((a, b) => (b.sold ?? 0) - (a.sold ?? 0)).slice(0, 4));
fill('#arrivals', s.products.filter((p) => p.newArrival).slice(0, 4));
fill('#recent', recent.ids().map((id) => s.byId.get(id)).filter(Boolean).slice(0, 4));
markWishes();
const banners = (s.settings.banners ?? []).filter((b) => b.enabled);
if (banners.length) {
  render($('#banners'), html`${banners.map((b) => html`<div class="banner"><div><h2>${b.title}</h2><p>${b.text}</p></div>${b.link && b.buttonLabel ? html`<a class="btn btn-gold" href="${/^https:/.test(b.link) ? b.link : imageUrl(b.link, root)}">${b.buttonLabel}</a>` : ''}</div>`)}`);
  $('#banners').hidden = false;
}
api('/reviews').then(({ reviews }) => {
  if (!reviews.length) return;
  render($('#reviews'), reviews.map((r) => html`<figure class="quote"><blockquote>${r.body}</blockquote><figcaption>${r.name}, about ${r.product}<span class="stars" aria-label="${r.rating} out of 5">${'★'.repeat(r.rating)}</span></figcaption></figure>`).join(''));
}).catch(() => {});
