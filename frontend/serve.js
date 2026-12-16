// Shows frontend/dist on your own computer the way GitHub Pages will, including the 404 page.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('./dist/', import.meta.url)), port = Number(process.env.PORT || 8080), base = (process.env.BASE_PATH || '').replace(/\/$/, '');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain', '.yml': 'text/yaml' };
http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const send = async (f, code = 200) => { res.writeHead(code, { 'Content-Type': TYPES[extname(f)] ?? 'application/octet-stream' }); res.end(await readFile(f)); };
  try {
    if (!path.startsWith(base)) throw 0;
    let f = join(dir, normalize(path.slice(base.length) || '/'));
    if (!f.startsWith(dir)) throw 0;
    if ((await stat(f)).isDirectory()) { if (!path.endsWith('/')) { res.writeHead(301, { Location: `${path}/` }); return res.end(); } f = join(f, 'index.html'); }
    await send(f);
  } catch { await send(join(dir, '404.html'), 404).catch(() => res.end()); }
}).listen(port, () => console.log(`Website: http://localhost:${port}${base}/`));
