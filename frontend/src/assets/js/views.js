/* Shared markup. The build uses it to write real HTML for search engines; the browser uses it to refresh that HTML. */
import { html, trusted, money, icon, paragraphs } from './html.js';
import { packArt } from './pack-art.js';

const STOCK = { in_stock: ['In stock', 'ok'], low_stock: ['Only a few left', 'low'], out_of_stock: ['Out of stock', 'out'], price_on_request: ['Ask for price', 'ask'] };
export const buyable = (p) => p.price != null && p.maxQuantity > 0;
export const productUrl = (p, root) => `${root}products/${p.slug}/`;
export const imageUrl = (url, root) => (/^(https?:|data:)/.test(url) ? url : root + url.replace(/^\//, ''));
export const stockBadge = (p) => { const [text, cls] = STOCK[p.stockStatus] ?? STOCK.out_of_stock; return html`<span class="stock stock-${cls}">${text}</span>`; };
export function picture(p, root, { eager = false, url = p.image, alt = p.name } = {}) {
  return url ? html`<img src="${imageUrl(url, root)}" alt="${alt}" loading="${eager ? 'eager' : 'lazy'}" decoding="async" width="480" height="480" data-fallback="${p.id}">` : html`<span class="art">${trusted(packArt(p))}</span>`;
}
const price = (p) => p.price == null ? html`<span class="price price-ask">Price on request</span>` : html`<span class="price">${money(p.price)}</span>${p.oldPrice ? html` <s class="old-price">${money(p.oldPrice)}</s>` : ''}`;

export function card(p, root) {
  const flag = p.oldPrice ? `Save ${money(p.oldPrice - p.price)}` : p.newArrival ? 'New' : p.bestseller ? 'Bestseller' : '';
  return html`<article class="product-card" data-product="${p.id}">
    <div class="shelf"><a class="pack" href="${productUrl(p, root)}" tabindex="-1" aria-hidden="true">${picture(p, root)}</a>
      ${flag ? html`<span class="flag">${flag}</span>` : ''}
      <button class="round wish" type="button" data-wish="${p.id}" aria-pressed="false" aria-label="Save ${p.name} to favourites">${icon('heart', root)}</button>
      <button class="round peek" type="button" data-preview="${p.id}" aria-label="Quick look at ${p.name}">${icon('eye', root)}</button></div>
    <div class="card-text"><p class="card-cat">${p.category}</p><h3><a href="${productUrl(p, root)}">${p.name}</a></h3><p class="card-desc">${p.shortDescription}</p>
      <div class="card-meta"><div>${price(p)}</div>${stockBadge(p)}</div>
      <div class="card-actions">${action(p, root)}<a class="btn btn-plain" href="${productUrl(p, root)}" aria-label="View details of ${p.name}">View details</a></div></div></article>`;
}
export const action = (p, root) => p.price == null ? html`<button class="btn btn-ask" type="button" data-ask="${p.id}">${icon('whatsapp', root)} Ask for price</button>`
  : buyable(p) ? html`<button class="btn btn-buy" type="button" data-add="${p.id}">Add to cart</button>` : html`<button class="btn btn-buy" type="button" disabled>Out of stock</button>`;
export const quantity = (value, max, id = '') => html`<div class="qty" data-qty="${id}"><button type="button" data-step="-1" aria-label="One less">&minus;</button><input type="number" inputmode="numeric" min="1" max="${max}" value="${value}" aria-label="Quantity"><button type="button" data-step="1" aria-label="One more">+</button></div>`;

export function productDetails(p, root, catName) {
  const shots = p.gallery?.length ? p.gallery : p.image ? [{ url: p.image, alt: p.name }] : [];
  const specs = Object.entries(p.specifications ?? {});
  const row = (k, v) => v ? html`<tr><th scope="row">${k}</th><td>${v}</td></tr>` : '';
  return html`<nav class="crumbs" aria-label="Breadcrumb"><a href="${root}index.html">Home</a> <span>/</span> <a href="${root}shop.html">Shop</a> <span>/</span> <a href="${root}shop.html?category=${p.categories[0]}">${p.category}</a></nav>
  <div class="detail">
    <div class="detail-media"><div class="shelf shelf-big" data-zoom>${picture(p, root, { eager: true, url: shots[0]?.url ?? '', alt: shots[0]?.alt })}</div>
      ${shots.length > 1 ? html`<div class="thumbs">${shots.map((s, i) => html`<button type="button" data-shot="${imageUrl(s.url, root)}" aria-pressed="${String(i === 0)}" aria-label="Picture ${i + 1}"><img src="${imageUrl(s.url, root)}" alt="" loading="lazy" width="72" height="72"></button>`)}</div>` : ''}
      ${shots.length ? '' : html`<p class="art-note">Illustration only. The real pack looks different.</p>`}</div>
    <div class="detail-info"><h1>${p.name}</h1>${p.packSize ? html`<p class="pack-size">${p.packSize}</p>` : ''}
      ${p.rating ? html`<p class="rating">${icon('star', root)} ${p.rating.average} from ${p.rating.count} ${p.rating.count === 1 ? 'review' : 'reviews'}</p>` : ''}
      <p class="detail-lead">${p.shortDescription}</p>
      <div class="detail-price">${price(p)} ${stockBadge(p)}</div>
      ${p.price == null ? html`<div class="detail-buy">${action(p, root)}</div>` : buyable(p) ? html`<div class="detail-buy">${quantity(1, p.maxQuantity)}<button class="btn btn-buy btn-lg" type="button" data-add="${p.id}" data-from-qty>Add to cart</button><button class="btn btn-gold btn-lg" type="button" data-buy-now="${p.id}">Buy now</button></div>` : html`<div class="detail-buy">${action(p, root)}<button class="btn btn-ask btn-lg" type="button" data-ask="${p.id}">${icon('whatsapp', root)} Ask when it is back</button></div>`}
      <button class="link-btn" type="button" data-wish="${p.id}" aria-pressed="false">${icon('heart', root)} <span>Save to favourites</span></button>
      </div></div>
  <div class="detail-tabs">
    <div class="nav tabs-row" role="tablist">${[['overview', 'Overview'], ...(p.ingredients?.length ? [['ingredients', 'Ingredients']] : []), ...(p.usage || p.cautions ? [['use', 'How to use']] : []), ['info', 'Product information']].map(([k, l], i) => html`<button class="${i ? '' : 'active'}" id="tab-${k}" type="button" role="tab" data-bs-toggle="tab" data-bs-target="#pane-${k}" aria-controls="pane-${k}" aria-selected="${String(!i)}">${l}</button>`)}</div>
    <div class="tab-content">
    <section class="tab-pane fade show active" id="pane-overview" role="tabpanel" aria-labelledby="tab-overview" tabindex="0"><h2 class="visually-hidden">Overview</h2>${paragraphs(p.description)}</section>
    ${p.ingredients?.length ? html`<section class="tab-pane fade" id="pane-ingredients" role="tabpanel" aria-labelledby="tab-ingredients" tabindex="0"><h2 class="visually-hidden">Ingredients</h2><ul class="ingredients">${p.ingredients.map((i) => html`<li>${i}</li>`)}</ul></section>` : ''}
    ${p.usage || p.cautions ? html`<section class="tab-pane fade" id="pane-use" role="tabpanel" aria-labelledby="tab-use" tabindex="0"><h2 class="visually-hidden">How to use</h2>${p.usage ? html`<p>${p.usage} Always follow the label on your pack, or the advice of a healthcare professional.</p>` : ''}${p.cautions ? html`<h3>Who should take care</h3><p>${p.cautions}</p>` : ''}</section>` : ''}
    <section class="tab-pane fade" id="pane-info" role="tabpanel" aria-labelledby="tab-info" tabindex="0"><h2 class="visually-hidden">Product information</h2><table class="specs"><tbody>${row('Product code', p.id)}${row('Pack size', p.packSize)}${row('Manufacturer', p.manufacturer)}${row('Registration number', p.registrationNumber || 'Being confirmed. Ask us before you buy.')}${specs.filter(([k]) => k !== 'Contents').map(([k, v]) => row(k, v))}${row('Categories', p.categories.map((c) => catName(c)).filter(Boolean).join(', '))}</tbody></table></section></div>
    <p class="fine-print">This product is a food supplement, not a medicine. It is not intended to diagnose, treat, cure or prevent any disease. Talk to a qualified healthcare professional before you use it. <a href="${root}disclaimer.html">Medical disclaimer</a></p></div>`;
}
