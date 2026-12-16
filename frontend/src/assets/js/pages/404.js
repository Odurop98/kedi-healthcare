// A product added in the dashboard after the last website build has no page of its own yet. Show it here instead.
import { root } from '../core.js';
const slug = /\/products\/([a-z0-9-]+)\/?$/.exec(location.pathname)?.[1];
if (slug) location.replace(`${root}product.html?slug=${slug}`);
