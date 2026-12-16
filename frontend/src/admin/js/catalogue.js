import { html, trusted, money, $, $$, render, root, ico, call, can, act, toast, chip, table, head, field, check, dialog, confirmBox, when, date } from './lib.js';
import { packArt } from '../../assets/js/pack-art.js';
import { imageUrl } from '../../assets/js/views.js';
const numOrNull = (v) => (String(v ?? '').trim() === '' ? null : Number(v));
const FORMS = [['capsule', 'Bottle of capsules'], ['tea', 'Box of tea'], ['tablet', 'Tube of tablets'], ['coffee', 'Pouch of coffee'], ['toothpaste', 'Tube of paste'], ['pad', 'Soft pack'], ['device', 'Device'], ['other', 'Box']];

export async function products(view) {
  let [{ products: list }, { categories: cats }] = await Promise.all([call('/products'), call('/categories')]);
  const edit = can('products.write');
  render(view, html`${head('Products', edit ? html`<button class="btn btn-buy" id="add" type="button">${ico('plus')} Add product</button>` : '')}
    <div class="filters-row"><label class="grow">Search<input id="q" type="search"></label><label>Category<select id="cat"><option value="">All</option>${cats.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select></label><label>Show<select id="show"><option value="">All products</option><option value="noprice">No price yet</option><option value="hidden">Hidden</option><option value="nophoto">No photo</option><option value="low">Low or out of stock</option></select></label></div><div id="list"></div>`);
  const draw = () => {
    const q = $('#q', view).value.toLowerCase(), cat = Number($('#cat', view).value), show = $('#show', view).value;
    const rows = list.filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(q) && (!cat || p.categories.some((c) => c.id === cat)) && (!show || { noprice: p.price == null, hidden: !p.published, nophoto: !p.images.length, low: ['low_stock', 'out_of_stock'].includes(p.stockStatus) }[show]));
    const toggle = (p, key, label) => html`<button class="switch" type="button" data-id="${p.id}" data-key="${key}" aria-pressed="${String(p[key])}" aria-label="${label}: ${p.name}" ${edit ? '' : 'disabled'}></button>`;
    render($('#list', view), table(rows, [['', (p) => html`<div class="thumb">${p.images[0] ? html`<img src="${imageUrl(p.images[0].url, root)}" alt="" loading="lazy">` : trusted(packArt(p))}</div>`], ['Product', (p) => html`<strong>${p.name}</strong><small>${p.sku}${p.packSize ? `, ${p.packSize}` : ''}</small>`], ['Price (GHS)', (p) => html`<input class="price-edit" type="number" min="0" step="0.01" inputmode="decimal" data-price="${p.id}" value="${p.price ?? ''}" placeholder="None" aria-label="Price of ${p.name}" ${edit ? '' : 'disabled'}>`], ['Stock', (p) => html`${chip(p.stockStatus)}<small>${p.onHand - p.reserved} available</small>`], ['On website', (p) => toggle(p, 'published', 'Show on website')], ['Featured', (p) => toggle(p, 'featured', 'Featured')], ['', (p) => edit ? html`<button class="btn btn-plain" type="button" data-edit="${p.id}">Edit</button>` : '', 'num']], 'No products match.'));
    $$('[data-key]', view).forEach((b) => b.addEventListener('click', act(() => patch(b.dataset.id, { [b.dataset.key]: b.getAttribute('aria-pressed') !== 'true' }))));
    $$('[data-price]', view).forEach((i) => i.addEventListener('change', async () => { try { await patch(i.dataset.price, { price: numOrNull(i.value) }); toast('Price saved.'); } catch (err) { toast(err.message, { error: true }); draw(); } }));
    $$('[data-edit]', view).forEach((b) => b.addEventListener('click', () => editor(list.find((p) => p.id === b.dataset.edit))));
  };
  const put = (p) => { const i = list.findIndex((x) => x.id === p.id); if (i < 0) list.unshift(p); else list[i] = p; draw(); };
  const patch = async (id, body) => put((await call(`/products/${id}`, { method: 'PATCH', body })).product);
  ['q', 'cat', 'show'].forEach((id) => $(`#${id}`, view).addEventListener('input', draw));
  $('#add', view)?.addEventListener('click', () => editor(null));
  draw();

  function editor(p) {
    const own = new Set(p?.categories.map((c) => c.id)), main = p?.categories.find((c) => c.primary)?.id;
    const el = dialog(p ? `Edit ${p.name}` : 'Add a product', html`
      ${p ? html`<h2>Photos</h2><div class="shots" id="shots"></div><label class="drop">Add JPG, PNG or WebP photos, up to 5 MB each<input id="files" type="file" accept="image/jpeg,image/png,image/webp" multiple></label><br>` : html`<div class="care"><p>Save the product first. You can then open it again to add photos and stock.</p></div>`}
      <div class="fields">${field('name', 'Name', { value: p?.name, required: true, full: true })}${field('sku', 'Product code', { value: p?.sku ?? `KEDI${String(Math.max(0, ...list.map((x) => Number(/^KEDI(\d+)$/.exec(x.sku)?.[1] ?? 0))) + 1).padStart(3, '0')}`, required: true })}${field('packSize', 'Pack size', { value: p?.packSize, attrs: { placeholder: '60 capsules' } })}
      ${field('price', 'Price (GHS)', { type: 'number', value: p?.price, hint: 'Leave empty to show "Ask for price".', attrs: { min: 0, step: 0.01 } })}${field('oldPrice', 'Old price (GHS)', { type: 'number', value: p?.oldPrice, hint: 'Shown crossed out, for a promotion.', attrs: { min: 0, step: 0.01 } })}
      ${field('shortDescription', 'Short description', { value: p?.shortDescription, full: true, attrs: { maxlength: 300 } })}${field('description', 'Full description', { value: p?.description, rows: 4, full: true, hint: 'Do not promise to cure or treat a disease.' })}</div>
      <fieldset><legend>Categories</legend><div class="checks-2">${cats.map((c) => check('categoryIds', c.name, own.has(c.id), c.id))}</div></fieldset>
      <div class="fields">${field('mainCategory', 'Main category', { value: main, options: cats.map((c) => [c.id, c.name]), full: true })}</div>
      <fieldset><legend>Show</legend><div class="checks">${check('published', 'On the website', p ? p.published : true)}${check('featured', 'Featured', p?.featured)}${check('bestseller', 'Bestseller', p?.bestseller)}${check('newArrival', 'New arrival', p?.newArrival)}</div></fieldset>
      <div class="fields">${field('ingredients', 'Ingredients, one on each line', { value: p?.ingredients.join('\n'), rows: 4, full: true })}${field('usage', 'How to use', { value: p?.usage, rows: 2, full: true })}${field('cautions', 'Cautions', { value: p?.cautions, rows: 3, full: true })}${field('specifications', 'Other details, one on each line', { value: Object.entries(p?.specifications ?? {}).map(([k, v]) => `${k}: ${v}`).join('\n'), rows: 3, full: true, hint: 'For example: Strength: 250 mg per capsule' })}
      ${field('manufacturer', 'Manufacturer', { value: p?.manufacturer ?? 'KEDI Healthcare' })}${field('registrationNumber', 'FDA registration number', { value: p?.registrationNumber, hint: 'Copy it from the pack.' })}${field('form', 'Drawing to use without a photo', { value: p?.form, options: FORMS })}${field('threshold', 'Warn me when stock falls to', { type: 'number', value: p?.threshold ?? 5, attrs: { min: 0 } })}
      ${field('slug', 'Web address name', { value: p?.slug, full: true, hint: 'Leave empty to make it from the name. Changing it breaks old links.' })}${field('adminNotes', 'Private notes', { value: p?.adminNotes, rows: 2, full: true, hint: 'Customers never see this.' })}</div>
      ${p ? html`<button class="btn btn-danger-soft" type="button" id="del">${ico('trash-2')} Delete product</button>` : ''}`, {
      async onSave(f) {
        const ids = f.getAll('categoryIds').map(Number), first = Number(f.get('mainCategory')), lines = (k) => f.get(k).split('\n').map((s) => s.trim()).filter(Boolean);
        const body = { ...Object.fromEntries(['name', 'sku', 'packSize', 'shortDescription', 'description', 'usage', 'cautions', 'manufacturer', 'registrationNumber', 'form', 'slug', 'adminNotes'].map((k) => [k, f.get(k)])), price: numOrNull(f.get('price')), oldPrice: numOrNull(f.get('oldPrice')), threshold: Number(f.get('threshold')), ingredients: lines('ingredients'),
          specifications: Object.fromEntries(lines('specifications').map((l) => { const i = l.indexOf(':'); return i < 1 ? [l, ''] : [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })), categoryIds: [first, ...ids.filter((i) => i !== first)], published: !!f.get('published'), featured: !!f.get('featured'), bestseller: !!f.get('bestseller'), newArrival: !!f.get('newArrival') };
        put((await call(p ? `/products/${p.id}` : '/products', { method: p ? 'PUT' : 'POST', body })).product);
        toast('Product saved.');
      } });
    if (!p) return;
    const shots = () => {
      render($('#shots', el), p.images.map((im, i) => html`<div class="shot"><img src="${imageUrl(im.url, root)}" alt="${im.alt}"><div><button type="button" data-left="${i}" aria-label="Move photo ${i + 1} earlier" ${i ? '' : 'disabled'}>${ico('chevron-left')}</button><button type="button" data-drop="${im.id}" aria-label="Delete photo ${i + 1}">${ico('trash-2')}</button></div></div>`).join('') || html`<p class="small">No photos yet.</p>`);
      $$('[data-left]', el).forEach((b) => b.addEventListener('click', act(async () => { const i = Number(b.dataset.left), o = [...p.images]; [o[i - 1], o[i]] = [o[i], o[i - 1]]; p = (await call(`/products/${p.id}/images`, { method: 'PUT', body: { images: o } })).product; put(p); shots(); })));
      $$('[data-drop]', el).forEach((b) => b.addEventListener('click', act(async () => { p = (await call(`/products/${p.id}/images/${b.dataset.drop}`, { method: 'DELETE' })).product; put(p); shots(); })));
    };
    shots();
    $('#files', el).addEventListener('change', async (e) => {
      const form = new FormData(); for (const x of e.target.files) form.append('images', x);
      e.target.disabled = true;
      try { p = (await call(`/products/${p.id}/images`, { method: 'POST', body: form })).product; put(p); shots(); toast('Photos added.'); } catch (err) { toast(err.message, { error: true }); } finally { e.target.disabled = false; e.target.value = ''; }
    });
    $('#del', el).addEventListener('click', () => confirmBox(`Delete ${p.name}?`, 'It leaves the shop for good. Old orders and reports keep its name. To take it off the website for a while, switch off "On website" instead.', 'Delete product', async () => { await call(`/products/${p.id}`, { method: 'DELETE' }); list = list.filter((x) => x.id !== p.id); draw(); toast('Product deleted.'); }));
  }
}

export async function categories(view) {
  const { categories: list } = await call('/categories'), edit = can('products.write');
  render(view, html`${head('Categories', edit ? html`<button class="btn btn-buy" id="add" type="button">${ico('plus')} Add category</button>` : '')}${table(list, [['Category', (c) => html`<strong>${c.name}</strong><small>${c.description}</small>`], ['Products', (c) => c.products, 'num'], ['Order', (c) => c.sort_order, 'num'], ['Shown', (c) => (c.is_active ? 'Yes' : 'Hidden')], ['', (c) => edit ? html`<button class="btn btn-plain" type="button" data-edit="${c.id}">Edit</button>` : '', 'num']])}<p class="small"><br>A category with no products is not shown on the website.</p>`);
  const open = (c) => {
    const el = dialog(c ? `Edit ${c.name}` : 'Add a category', html`<div class="fields">${field('name', 'Name', { value: c?.name, required: true, full: true })}${field('description', 'Description', { value: c?.description, full: true })}${field('icon', 'Icon', { value: c?.icon ?? 'leaf', options: ['leaf', 'pill', 'coffee', 'sparkles', 'activity', 'flower', 'user', 'soup', 'heart-pulse', 'bone', 'gem', 'package', 'heart'].map((i) => [i, i.replace('-', ' ')]) })}${field('sort_order', 'Position', { type: 'number', value: c?.sort_order ?? list.length, attrs: { min: 0 } })}</div>${check('is_active', 'Show on the website', c ? c.is_active : true)}${c ? html`<br><button class="btn btn-danger-soft" type="button" id="del">Delete category</button>` : ''}`,
      { async onSave(f) { await call(c ? `/categories/${c.id}` : '/categories', { method: c ? 'PUT' : 'POST', body: { name: f.get('name'), slug: c?.slug ?? '', description: f.get('description'), icon: f.get('icon'), sort_order: f.get('sort_order'), is_active: !!f.get('is_active') } }); toast('Category saved.'); categories(view); } });
    $('#del', el)?.addEventListener('click', act(async () => { await call(`/categories/${c.id}`, { method: 'DELETE' }); bootstrap.Modal.getInstance('#dialog').hide(); toast('Category deleted.'); categories(view); }));
  };
  $('#add', view)?.addEventListener('click', () => open(null));
  $$('[data-edit]', view).forEach((b) => b.addEventListener('click', () => open(list.find((c) => c.id === Number(b.dataset.edit)))));
}

const KIND = { opening: 'Opening count', restock: 'New stock', sale: 'Sale', return: 'Returned', correction: 'Correction', damaged: 'Damaged or expired' };
export async function inventory(view) {
  const [{ items }, { movements }] = await Promise.all([call('/inventory'), call('/inventory/movements')]), edit = can('inventory.write');
  const move = (list) => table(list, [['When', (m) => when(m.created_at), 'nowrap'], ['Product', (m) => m.product], ['Reason', (m) => html`${KIND[m.kind]}${m.note ? html`<small>${m.note}</small>` : ''}`], ['Change', (m) => (m.quantity > 0 ? `+${m.quantity}` : m.quantity), 'num'], ['Left', (m) => m.balance_after, 'num'], ['By', (m) => m.admin ?? 'Shop']], 'No stock changes yet.');
  render(view, html`${head('Inventory')}<div class="filters-row"><label class="grow">Search<input id="q" type="search"></label><label>Show<select id="show"><option value="">All products</option><option value="low">Low or out of stock</option></select></label></div><div id="list"></div><br><h2>Latest stock changes</h2>${move(movements)}`);
  const draw = () => {
    const q = $('#q', view).value.toLowerCase(), low = $('#show', view).value;
    render($('#list', view), table(items.filter((i) => `${i.name} ${i.sku}`.toLowerCase().includes(q) && (!low || i.available <= i.threshold)), [['Product', (i) => html`<strong>${i.name}</strong><small>${i.sku}</small>`], ['Counted', (i) => i.on_hand, 'num'], ['Held by orders', (i) => i.reserved, 'num'], ['Available', (i) => html`<strong>${i.available}</strong>`, 'num'], ['Status', (i) => chip(i.available <= 0 ? 'out_of_stock' : i.available <= i.threshold ? 'low_stock' : 'in_stock')], ['Warn at', (i) => i.threshold, 'num'], ['', (i) => html`<button class="btn btn-plain" type="button" data-history="${i.id}">History</button> ${edit ? html`<button class="btn btn-buy" type="button" data-adjust="${i.id}">Change stock</button>` : ''}`, 'num']], 'Nothing matches.'));
    $$('[data-history]', view).forEach((b) => b.addEventListener('click', act(async () => { const i = items.find((x) => x.id === b.dataset.history); dialog(`${i.name}: stock history`, move((await call(`/inventory/movements?product=${i.id}`)).movements)); })));
    $$('[data-adjust]', view).forEach((b) => b.addEventListener('click', () => {
      const i = items.find((x) => x.id === b.dataset.adjust);
      dialog(`Change stock: ${i.name}`, html`<p>Counted now: <strong>${i.on_hand}</strong>. Held by unpaid orders: ${i.reserved}.</p><div class="fields">${field('kind', 'Reason', { options: ['restock', 'opening', 'correction', 'damaged', 'return'].map((k) => [k, KIND[k]]) })}${field('quantity', 'How many to add', { type: 'number', required: true, hint: 'To take away with "Correction", type a minus sign, for example -3.' })}${field('note', 'Note', { full: true, attrs: { maxlength: 300 } })}${field('threshold', 'Warn me when stock falls to', { type: 'number', value: i.threshold, attrs: { min: 0 } })}</div>`,
        { async onSave(f) { await call(`/inventory/${i.id}/adjust`, { method: 'POST', body: { kind: f.get('kind'), quantity: f.get('quantity'), note: f.get('note') } }); if (Number(f.get('threshold')) !== i.threshold) await call(`/inventory/${i.id}/threshold`, { method: 'PUT', body: { threshold: f.get('threshold') } }); toast('Stock updated.'); inventory(view); } });
    }));
  };
  $('#q', view).addEventListener('input', draw); $('#show', view).addEventListener('input', draw); draw();
}

export async function promotions(view) {
  const { discounts: list } = await call('/discounts'), edit = can('promotions.write');
  const worth = (d) => (d.kind === 'percent' ? `${d.percent}% off` : d.kind === 'fixed' ? `${money(d.amount)} off` : 'Free delivery');
  const state = (d) => (!d.active ? 'Off' : d.endsAt && new Date(d.endsAt) < new Date() ? 'Ended' : d.startsAt && new Date(d.startsAt) > new Date() ? 'Starts later' : d.maxUses && d.uses >= d.maxUses ? 'Used up' : 'Running');
  render(view, html`${head('Promotions', edit ? html`<button class="btn btn-buy" id="add" type="button">${ico('plus')} Add discount code</button>` : '')}${table(list, [['Code', (d) => html`<strong>${d.code}</strong><small>${d.description}</small>`], ['Discount', worth], ['Status', state], ['Used', (d) => `${d.uses}${d.maxUses ? ` of ${d.maxUses}` : ''}`, 'num'], ['Given so far', (d) => money(d.given), 'num'], ['Ends', (d) => (d.endsAt ? date(d.endsAt) : 'No end'), 'nowrap'], ['', (d) => edit ? html`<button class="btn btn-plain" type="button" data-edit="${d.id}">Edit</button>` : '', 'num']], 'No discount codes yet.')}
    <div class="care"><p>To mark one product down, open it under Products and enter an old price above the new price. To put an offer on the home page, add a banner under Website content.</p></div>`);
  const open = (d) => {
    const el = dialog(d ? `Edit ${d.code}` : 'Add a discount code', html`<div class="fields">${field('code', 'Code', { value: d?.code, required: true, attrs: { autocapitalize: 'characters' } })}${field('kind', 'Type', { value: d?.kind, options: [['percent', 'Percent off'], ['fixed', 'Amount off'], ['free_delivery', 'Free delivery']] })}${field('percent', 'Percent', { type: 'number', value: d?.percent, attrs: { min: 1, max: 100 } })}${field('amount', 'Amount off (GHS)', { type: 'number', value: d?.amount, attrs: { min: 0, step: 0.01 } })}${field('minSubtotal', 'Smallest order (GHS)', { type: 'number', value: d?.minSubtotal ?? 0, attrs: { min: 0, step: 0.01 } })}${field('maxUses', 'Total uses', { type: 'number', value: d?.maxUses, hint: 'Empty means no limit.', attrs: { min: 1 } })}${field('maxUsesPerCustomer', 'Uses for each phone number', { type: 'number', value: d?.maxUsesPerCustomer, hint: 'Empty means no limit.', attrs: { min: 1 } })}${field('description', 'Note', { value: d?.description })}${field('startsAt', 'Starts', { type: 'date', value: d?.startsAt?.slice(0, 10) })}${field('endsAt', 'Last day', { type: 'date', value: d?.endsAt?.slice(0, 10) })}</div>${check('active', 'Customers can use this code', d ? d.active : true)}${d ? html`<br><button class="btn btn-danger-soft" type="button" id="del">Delete code</button>` : ''}`,
      { async onSave(f) { await call(d ? `/discounts/${d.id}` : '/discounts', { method: d ? 'PUT' : 'POST', body: { ...Object.fromEntries(f), amount: numOrNull(f.get('amount')), active: !!f.get('active') } }); toast('Discount saved.'); promotions(view); } });
    const kind = $('[name=kind]', el), swap = () => { $('[name=percent]', el).closest('.field').hidden = kind.value !== 'percent'; $('[name=amount]', el).closest('.field').hidden = kind.value !== 'fixed'; };
    kind.addEventListener('change', swap); swap();
    $('#del', el)?.addEventListener('click', act(async () => { await call(`/discounts/${d.id}`, { method: 'DELETE' }); bootstrap.Modal.getInstance('#dialog').hide(); toast('Discount deleted.'); promotions(view); }));
  };
  $('#add', view)?.addEventListener('click', () => open(null));
  $$('[data-edit]', view).forEach((b) => b.addEventListener('click', () => open(list.find((d) => d.id === b.dataset.edit))));
}
