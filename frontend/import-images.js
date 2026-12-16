/*
 * Downloads the official product pictures listed as "sourceImage" in data/products.json and adds them to the website.
 * Run it only when KEDI has given you permission to use its pictures:
 *     npm run images -- --i-have-permission
 * Then commit the new files. If the API is already running, also run `npm run seed` in backend/ to attach them.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
if (!process.argv.includes('--i-have-permission')) {
  console.error('These pictures belong to KEDI. Ask for permission first, then run:\n  npm run images -- --i-have-permission');
  process.exit(1);
}
const HOSTS = ['www.kedighana.com', 'www.kedihealth.com'], data = new URL('./data/products.json', import.meta.url), folder = new URL('./src/assets/images/products/', import.meta.url);
const kind = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.toString('latin1', 1, 4) === 'PNG' ? 'png' : b.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null);
const json = JSON.parse(await readFile(data, 'utf8'));
await mkdir(folder, { recursive: true });
let ok = 0, failed = 0;
for (const p of json.products) {
  if (p.image || !p.sourceImage) continue;
  try {
    if (!HOSTS.includes(new URL(p.sourceImage).hostname)) throw new Error('not an official KEDI address');
    const res = await fetch(p.sourceImage, { signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': 'KEDI-Healthcare-Ghana-site-setup' } });
    if (!res.ok) throw new Error(`the site answered ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer()), type = kind(bytes);
    if (!type || bytes.length > 8e6) throw new Error('not a usable picture');
    await writeFile(new URL(`${p.slug}.${type}`, folder), bytes);
    p.image = `assets/images/products/${p.slug}.${type}`; ok++;
    console.log(`Added ${p.name}`);
  } catch (err) { failed++; console.warn(`Skipped ${p.name}: ${err.message}`); }
}
await writeFile(data, `${JSON.stringify(json, null, 2)}\n`);
console.log(`${ok} pictures added, ${failed} skipped. Look at each one before you publish.`);
