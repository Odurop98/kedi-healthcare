// Checks every built page: links, pictures, scripts, styles, icons, titles and headings. Run after `npm run build`.
import { readFile, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
const dir = fileURLToPath(new URL('./dist/', import.meta.url)), exists = (p) => stat(p).then(() => true, () => false);
const icons = new Set([...(await readFile(join(dir, 'assets/images/icons.svg'), 'utf8')).matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]));
const base = new URL(/canonical" href="([^"]+)"/.exec(await readFile(join(dir, 'index.html'), 'utf8'))[1]).pathname, problems = [];
let links = 0;
const files = (await readdir(dir, { recursive: true })).filter((f) => f.endsWith('.html') && !f.startsWith('cms'));
for (const f of files) {
  const s = await readFile(join(dir, f), 'utf8'), say = (m) => problems.push(`${f}: ${m}`);
  if (/\{\{/.test(s)) say('an unfilled placeholder');
  if (!f.startsWith('admin')) { if ((s.match(/<h1[\s>]/g) ?? []).length !== 1 && !/data-account="(home|verify|unsubscribe)"|checkout|order\.html|product\.html/.test(s.slice(0, 4000) + f)) say('should have exactly one main heading'); if (!/<meta name="description" content="[^"]+/.test(s)) say('no description'); }
  for (const [, u] of s.matchAll(/(?:href|src|action)="([^"]*)"/g)) {
    if (!u || /^(https?:|mailto:|tel:|data:|#)/.test(u)) continue;
    links++;
    const [path, hash] = u.replace(/&amp;/g, '&').split('#'), clean = path.split('?')[0];
    const target = clean.startsWith('/') ? join(dir, clean.slice(base.length)) : join(dirname(join(dir, f)), clean);
    if (!(await exists(target)) || ((await stat(target)).isDirectory() && !(await exists(join(target, 'index.html'))))) say(`broken link ${u}`);
    if (clean.endsWith('icons.svg') && !icons.has(hash)) say(`missing icon ${hash}`);
  }
  for (const [tag] of s.matchAll(/<img\b[^>]*>/g)) if (!/\balt=/.test(tag)) say('a picture without alt text');
}
console.log(`Checked ${files.length} pages and ${links} links in ${relative(process.cwd(), dir) || dir}.`);
if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exit(1); }
console.log('No problems found.');
