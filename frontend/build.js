/*
 * Builds the website into frontend/dist. Settings come from site.config.json, and each can be replaced by an
 * environment variable: SITE_URL, API_URL, CUSTOM_DOMAIN, GITHUB_REPOSITORY, GITHUB_REF_NAME.
 * Products come from the live API when API_URL is set and answers; otherwise from data/products.json.
 */
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { html, trusted, icon, money, paragraphs, escape } from './src/assets/js/html.js';
import { card, picture, productDetails, productUrl } from './src/assets/js/views.js';
import { packArt } from './src/assets/js/pack-art.js';

const here = new URL('./', import.meta.url), at = (p) => new URL(p, here);
const text = (p) => readFile(at(p), 'utf8'), json = async (p) => JSON.parse(await text(p));
const file = await json('site.config.json'), env = process.env;
const domain = (env.CUSTOM_DOMAIN ?? file.customDomain).trim();
const siteUrl = (domain ? `https://${domain}` : env.SITE_URL || file.siteUrl).replace(/\/$/, '');
const apiUrl = (env.API_URL || file.apiUrl).replace(/\/$/, '');
const base = `${new URL(siteUrl).pathname.replace(/\/$/, '')}/`;
if (siteUrl.startsWith('https:') && apiUrl && !apiUrl.startsWith('https:')) throw new Error('API_URL must use https:// when the website uses https://.');

/* ---------- Data ---------- */
const { categories: localCats } = await json('data/categories.json');
const localProducts = async () => (await json('data/products.json')).products.filter((p) => p.published !== false).map(({ adminNotes, sourceImage, published, ...p }) => {
  const status = p.price == null ? 'price_on_request' : p.stockStatus === 'price_on_request' ? 'in_stock' : p.stockStatus;
  return { ...p, gallery: p.image ? [{ url: p.image, alt: p.name }, ...p.gallery] : p.gallery, stockStatus: status, maxQuantity: status === 'in_stock' || status === 'low_stock' ? 50 : 0, sold: 0, rating: null };
});
let products, shop;
if (apiUrl) {
  try {
    const get = async (p) => { const r = await fetch(`${apiUrl}/api${p}`, { signal: AbortSignal.timeout(90_000) }); if (!r.ok) throw new Error(`${p} answered ${r.status}`); return r.json(); };
    [shop, { products }] = await Promise.all([get('/store'), get('/products')]);
    console.log(`Using ${products.length} products from ${apiUrl}`);
  } catch (err) { console.warn(`WARNING: the API could not be read (${err.message}). Using data/products.json.`); }
}
products ??= await localProducts();
shop ??= { settings: { contact: await json('data/contact.json'), announcement: { enabled: true, text: 'Order online or on WhatsApp. Delivery across Ghana.', link: '' }, banners: [], about: {}, faq: [] },
  categories: localCats, regions: ['Ahafo', 'Ashanti', 'Bono', 'Bono East', 'Central', 'Eastern', 'Greater Accra', 'North East', 'Northern', 'Oti', 'Savannah', 'Upper East', 'Upper West', 'Volta', 'Western', 'Western North'],
  deliveryZones: [{ id: 1, name: 'Pick up at Kayibue Herbal and Alternative Hospital', kind: 'pickup', regions: [], fee: 0, freeOver: null, eta: '', instructions: 'Please wait for our message before you come.' }, { id: 2, name: 'Delivery in Ghana', kind: 'delivery', regions: [], fee: null, freeOver: null, eta: '', instructions: '' }] };
const cats = shop.categories.map((c) => ({ ...c, count: products.filter((p) => p.categories.includes(c.slug)).length })).filter((c) => c.count);
const catName = (slug) => shop.categories.find((c) => c.slug === slug)?.name ?? '';
const [home, about, hospital, wellness, faq] = await Promise.all(['home', 'about', 'hospital', 'wellness', 'faq'].map((n) => json(`content/${n}.json`)));
Object.assign(about, Object.fromEntries(Object.entries(shop.settings.about ?? {}).filter(([, v]) => v)));
if (shop.settings.faq?.length) faq.items = shop.settings.faq;
const contact = shop.settings.contact, content = { home, about, hospital, wellness };

/* ---------- Small pieces ---------- */
/** A small, safe Markdown reader: headings, lists, bold, links and paragraphs. Raw HTML is shown as text. */
function markdown(src) {
  const inline = (s) => escape(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\((https?:[^\s)]+|[\w./-]+)\)/g, '<a href="$2">$1</a>');
  return src.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/\r/g, '').split(/\n{2,}|\n(?=[-*] )|(?<=^#.*)\n/m).reduce((out, part) => {
    const b = part.trim(); if (!b) return out;
    const h = /^(#{1,3}) (.+)$/.exec(b), li = /^[-*] ([\s\S]+)$/.exec(b);
    if (li) { if (out.at(-1)?.endsWith('</ul>')) out[out.length - 1] = `${out.at(-1).slice(0, -5)}<li>${inline(li[1])}</li></ul>`; else out.push(`<ul><li>${inline(li[1])}</li></ul>`); }
    else out.push(h ? `<h${Math.max(2, h[1].length)}>${inline(h[2])}</h${Math.max(2, h[1].length)}>` : `<p>${inline(b.replace(/\n/g, ' '))}</p>`);
    return out;
  }, []).join('\n');
}
const NAV = [['index.html', 'Home'], ['shop.html', 'Shop'], ['categories.html', 'Categories'], ['about.html', 'About us'], ['hospital.html', 'Kayibue Hospital'], ['wellness.html', 'Wellness Centre'], ['contact.html', 'Contact']];
const logo = (root) => html`<span class="brand"><img src="${root}assets/images/brand/icon.svg" alt="" width="44" height="44"><span><b>KEDI</b><small>Healthcare Ghana</small></span></span>`;
const reasons = (list, root) => html`${list.map((r) => html`<div class="reason">${icon(r.icon, root)}<div><h3>${r.title}</h3><p>${r.text}</p></div></div>`)}`;
const catCard = (full) => (root) => html`${cats.map((c) => html`<a class="cat" href="${root}shop.html?category=${c.slug}">${icon(c.icon, root)}<span>${c.name}<small>${full ? html`${c.description}<br>` : ''}${c.count} ${c.count === 1 ? 'product' : 'products'}</small></span></a>`)}`;
const questions = (n) => html`${faq.items.slice(0, n).map((f) => html`<details><summary>${f.question}</summary>${paragraphs(f.answer)}</details>`)}`;
const cards = (list) => (root) => html`${list.map((p) => card(p, root))}`;
const popular = [...products].sort((a, b) => (b.sold ?? 0) - (a.sold ?? 0) || b.bestseller - a.bestseller || (b.price != null) - (a.price != null) || b.featured - a.featured);
const heroShelf = (root) => {
  const list = [...home.shelf.map((s) => products.find((p) => p.slug === s)), ...popular].filter((p, i, a) => p && a.indexOf(p) === i).slice(0, 5);
  return html`<ul>${list.map((p) => html`<li><a href="${productUrl(p, root)}" aria-label="${p.name}${p.price == null ? '' : `, ${money(p.price)}`}"><span class="tagged" aria-hidden="true">${p.name}${p.price == null ? '' : ` ${money(p.price)}`}</span>${picture(p, root, { eager: true })}</a></li>`)}</ul><div class="board"></div>`;
};
const PIECES = {
  heroShelf, 'cards.featured': cards(products.filter((p) => p.featured).slice(0, 8)), 'cards.bestsellers': cards(popular.filter((p) => p.sold || p.bestseller).slice(0, 4)), 'cards.arrivals': cards(products.filter((p) => p.newArrival).slice(0, 4)), 'cards.all': cards(popular.slice(0, 12)),
  categories: catCard(false), categoriesFull: catCard(true), reasons: (r) => reasons(home.reasons, r), wellnessItems: (r) => reasons(wellness.items, r), services: () => html`${hospital.services.map((s) => html`<li>${s}</li>`)}`,
  'faq.all': () => questions(99), 'faq.short': () => questions(4), total: () => products.length, logo, logoLight: logo, year: () => new Date().getUTCFullYear(),
  phones: () => html`${contact.phones.map((p) => html`<a href="tel:${p.replace(/\s/g, '').replace(/^0/, '+233')}">${p}</a>`)}`, email: () => contact.email, address: () => contact.address, announcement: () => shop.settings.announcement?.text ?? '',
  wa: () => `https://wa.me/${contact.whatsapp}?text=${encodeURIComponent('Hello KEDI Healthcare Ghana, I would like some help.')}`,
  directions: () => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`Kayibue Herbal and Alternative Hospital, ${contact.address}`)}`, map: () => `https://www.google.com/maps?q=${encodeURIComponent(`Kayibue Herbal and Alternative Hospital, ${contact.address}`)}&output=embed`,
};
const policies = Object.fromEntries(await Promise.all(['privacy', 'terms', 'delivery', 'returns', 'disclaimer'].map(async (n) => [n, markdown(await text(`content/policies/${n}.md`))])));
const business = { '@type': 'MedicalBusiness', name: 'Kayibue Herbal and Alternative Hospital', address: { '@type': 'PostalAddress', streetAddress: 'Kaneshie Zongo Junction Stretch, opposite St. Andrews Anglican Church', addressLocality: 'Abossey Okai, Accra', addressCountry: 'GH' }, telephone: contact.phones.map((p) => p.replace(/\s/g, '').replace(/^0/, '+233')), email: contact.email };
const LD = {
  store: () => ({ '@context': 'https://schema.org', '@type': 'OnlineStore', name: 'KEDI Healthcare Ghana', url: `${siteUrl}/`, logo: `${siteUrl}/assets/images/brand/icon.svg`, currenciesAccepted: 'GHS', areaServed: 'GH', contactPoint: { '@type': 'ContactPoint', telephone: business.telephone[0], contactType: 'customer service' } }),
  hospital: () => ({ '@context': 'https://schema.org', ...business, url: 'https://kayibuehospital.com/' }),
  faq: () => ({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.items.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })) }),
};
const absolute = (u) => (/^https?:/.test(u) ? u : `${siteUrl}/${u.replace(/^\//, '')}`);
const productLd = (p) => [{ '@context': 'https://schema.org', '@type': 'Product', name: p.name, sku: p.id, description: p.shortDescription, brand: { '@type': 'Brand', name: 'KEDI' }, url: `${siteUrl}/products/${p.slug}/`, image: p.image ? p.gallery.map((g) => absolute(g.url)) : undefined,
  offers: p.price == null ? undefined : { '@type': 'Offer', price: p.price.toFixed(2), priceCurrency: 'GHS', availability: `https://schema.org/${p.maxQuantity > 0 ? 'InStock' : 'OutOfStock'}`, url: `${siteUrl}/products/${p.slug}/` }, aggregateRating: p.rating ? { '@type': 'AggregateRating', ratingValue: p.rating.average, reviewCount: p.rating.count } : undefined },
{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['Home', '/'], ['Shop', '/shop.html'], [p.name, `/products/${p.slug}/`]].map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: siteUrl + path })) }];

/* ---------- Pages ---------- */
const layout = await text('src/partials/layout.html');
// Pictures may come from Cloudinary, from the API while testing on your own computer, or from this site.
const csp = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", `img-src 'self' data: https://res.cloudinary.com ${apiUrl}`.trim(), `connect-src 'self' ${apiUrl}`.trim(), "font-src 'self'", 'frame-src https://www.google.com', "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join('; ');
const write = async (path, body) => { const u = at(`dist/${path}`); await mkdir(dirname(u.pathname), { recursive: true }); await writeFile(u, body); };
const sitemap = [];
async function page(out, meta, body, extra = {}) {
  const depth = out.split('/').length - 1, root = out === '404.html' ? base : depth ? '../'.repeat(depth) : './';
  const path = out === 'index.html' ? '/' : `/${out.replace(/index\.html$/, '')}`, canonical = siteUrl + path;
  const nav = html`${NAV.map(([href, label]) => html`<a href="${root}${href}" ${out === href || (href === 'shop.html' && out.startsWith('products/')) ? trusted('aria-current="page"') : ''}>${label}</a>`)}`;
  const ld = extra.ld ?? (meta.jsonld ? [LD[meta.jsonld]()] : []);
  const vars = { root, csp: escape(csp), title: escape(meta.title), description: escape(meta.description), canonical: escape(canonical), ogType: extra.ogType ?? 'website', ogImage: escape(extra.ogImage ?? `${siteUrl}/assets/images/brand/share.png`), nav,
    robots: meta.noindex ? '<meta name="robots" content="noindex">\n' : '', jsonld: ld.map((x) => `<script type="application/ld+json">${JSON.stringify(x).replaceAll('<', '\\u003c')}</script>`).join('\n'),
    bodyAttrs: [meta.account && `data-account="${meta.account}"`, extra.slug && `data-slug="${extra.slug}"`].filter(Boolean).join(' '), script: meta.script ? `<script type="module" src="${root}assets/js/pages/${meta.script}.js"></script>` : '' };
  const fill = (tpl) => tpl.replace(/\{\{([\w.:-]+)\}\}/g, (all, key) => {
    if (key === 'content') return fill(body);
    if (key in vars) return vars[key];
    if (key in PIECES) return String(html`${PIECES[key](root)}`);
    const [kind, name] = key.split(':');
    if (kind === 'icon') return icon(name, root);
    if (kind === 'md') return policies[name];
    const value = (name ?? kind).split('.').reduce((o, k) => o?.[k], content);
    if (value === undefined) throw new Error(`Unknown placeholder ${all} in ${out}`);
    return kind === 'p' ? paragraphs(value).join('') : escape(value);
  });
  await write(out, fill(layout));
  if (!meta.noindex) sitemap.push(`<url><loc>${escape(canonical)}</loc></url>`);
}
await rm(at('dist'), { recursive: true, force: true });
await cp(at('src/assets'), at('dist/assets'), { recursive: true });
await cp(at('src/admin'), at('dist/admin'), { recursive: true });
const sources = (await readdir(at('src/pages'), { recursive: true })).filter((f) => f.endsWith('.html')).sort();
for (const f of sources) { const [head, body] = (await text(`src/pages/${f}`)).split(/\n---\n/); await page(f, JSON.parse(head), body); }
const productBody = (await text('src/pages/product.html')).split(/\n---\n/)[1];
for (const p of products) {
  const depth = '../../', view = String(html`<div id="product">${productDetails(p, depth, catName)}</div>`);
  await page(`products/${p.slug}/index.html`, { title: `${p.name}${p.price == null ? '' : ` ${money(p.price)}`} | KEDI Healthcare Ghana`, description: `${p.shortDescription}${p.packSize ? ` ${p.packSize}.` : ''} Order online in Ghana.`, script: 'product' },
    productBody.replace(/<div id="product">[\s\S]*?<\/div><\/div>/, () => view), { slug: p.slug, ld: productLd(p), ogType: 'product', ogImage: p.image ? absolute(p.image) : undefined });
}

/* ---------- Other files ---------- */
await write('assets/js/config.js', `// Written by build.js. Nothing secret belongs here: everyone can read this file.\nexport const config = ${JSON.stringify({ apiUrl, siteUrl })};\n`);
await write('data/products.json', JSON.stringify({ products }));
await write('data/store.json', JSON.stringify({ ...shop, paymentMethods: [] }));
await write('data/faq.json', JSON.stringify(faq));
await write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap.join('\n')}\n</urlset>\n`);
await write('robots.txt', `User-agent: *\nAllow: /\nDisallow: ${base}admin/\nDisallow: ${base}cms/\nSitemap: ${siteUrl}/sitemap.xml\n`);
await write('.nojekyll', '');
if (domain) await write('CNAME', `${domain}\n`);
const decap = await json('src/cms/decap.json');
const put = (s, v) => s.replace(/\{\{(repo|branch|apiUrl|siteUrl|decapVersion|decapSri)\}\}/g, (_, k) => v[k]);
const cmsVars = { repo: env.GITHUB_REPOSITORY || file.repository, branch: env.GITHUB_REF_NAME || file.branch, apiUrl: apiUrl || 'https://api.example.com', siteUrl, decapVersion: decap.version, decapSri: decap.integrity };
for (const f of ['index.html', 'config.yml']) await write(`cms/${f}`, put(await text(`src/cms/${f}`), cmsVars));
console.log(`Built ${sources.length} pages and ${products.length} product pages for ${siteUrl}${apiUrl ? `, API ${apiUrl}` : '. No API set: customers order on WhatsApp.'}`);
