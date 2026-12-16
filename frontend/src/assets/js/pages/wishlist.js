import { html } from '../html.js';
import { $, render, root, shop, signedIn, wishlist } from '../core.js';
import { card } from '../views.js';
import { markWishes } from '../layout.js';
await wishlist.sync();
const s = await shop();
function draw() {
  const list = wishlist.ids().map((id) => s.byId.get(id)).filter(Boolean);
  render($('#list'), list.length ? html`${list.map((p) => card(p, root))}` : html`<div class="empty wide"><p>You have no favourites yet. Tap the heart on a product to save it here.</p><a class="btn btn-buy" href="${root}shop.html">Browse products</a></div>`);
  markWishes();
}
$('#keep').hidden = signedIn();
addEventListener('kedi:wishlist', draw); draw();
