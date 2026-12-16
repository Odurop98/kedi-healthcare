/* Draws a simple pack for any product that has no photo yet. Used by the build and by the browser. */
import { escape } from './html.js';
const TONES = [['#0B3D2E', '#14573F', '#F3F8F5'], ['#0E8A5F', '#15A371', '#FFFFFF'], ['#B88A24', '#D3A53B', '#FFFDF6'], ['#2F6B4F', '#3F8564', '#F6FAF7'], ['#6E7F3A', '#879A4A', '#FBFCF5'], ['#17594A', '#22766324', '#F3F8F5']].map((t) => [t[0], t[1].slice(0, 7), t[2]]);

function lines(name, max) {
  const out = [];
  for (const w of name.replace(/[()]/g, '').split(/\s+/)) {
    if (out.length && `${out.at(-1)} ${w}`.length <= max) out[out.length - 1] += ` ${w}`; else out.push(w);
  }
  return out.slice(0, 4);
}
function label(name, x, y, width, colour, max = 11) {
  const l = lines(name, max), longest = Math.max(...l.map((s) => s.length));
  const size = Math.min(22, Math.floor((width - 10) / (longest * 0.6))), gap = size * 1.18;
  return l.map((s, i) => `<text x="${x}" y="${(y + (i - (l.length - 1) / 2) * gap + size * 0.35).toFixed(1)}" font-family="Poppins,Arial,sans-serif" font-weight="600" font-size="${size}" text-anchor="middle" fill="${colour}">${escape(s)}</text>`).join('');
}
const leaf = (x, y, s, c) => `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"><path d="M0 14C-11 6-9-8 0-16c9 8 11 22 0 30Z"/><path d="M0 20V-6M0 6l5-5M0 1l-5-5"/></g>`;

const SHAPES = {
  capsule: (n, [a, b, p]) => `<rect x="76" y="22" width="88" height="40" rx="7" fill="#F5F7F6"/><path d="M84 28v28M94 28v28M104 28v28M114 28v28M124 28v28M134 28v28M144 28v28M154 28v28" stroke="#D5DDD9" stroke-width="2"/><rect x="84" y="62" width="72" height="12" fill="${b}"/>
    <path d="M84 72h72c0 16 26 18 26 44v156a18 18 0 0 1-18 18H76a18 18 0 0 1-18-18V116c0-26 26-28 26-44Z" fill="${a}"/><path d="M70 122c0-20 18-24 22-38" stroke="#fff" stroke-opacity=".28" stroke-width="5" fill="none" stroke-linecap="round"/>
    <rect x="58" y="134" width="124" height="112" fill="${p}"/><rect x="58" y="134" width="124" height="5" fill="#C9982B"/><rect x="58" y="241" width="124" height="5" fill="#C9982B"/>${label(n, 120, 178, 122, a)}${leaf(120, 222, 0.55, b)}`,
  tea: (n, [a, b, p]) => `<path d="M38 112 60 92h142l-20 20Z" fill="${b}"/><path d="M182 112 202 92v178l-20 20Z" fill="${a}"/><rect x="38" y="112" width="144" height="178" fill="${a}"/><rect x="50" y="126" width="120" height="104" rx="3" fill="${p}"/>${label(n, 110, 166, 116, a)}${leaf(110, 212, 0.5, b)}
    <path d="M92 252h36v10a16 14 0 0 1-36 0Z" fill="${p}"/><path d="M128 255c10-1 10 12-2 12" stroke="${p}" stroke-width="3" fill="none"/><path d="M103 246c-4-5 4-7 0-12M115 246c-4-5 4-7 0-12" stroke="${p}" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  tablet: (n, [a, b, p]) => `<rect x="84" y="30" width="72" height="34" rx="6" fill="${b}"/><path d="M88 64h64v212a14 14 0 0 1-14 14h-36a14 14 0 0 1-14-14Z" fill="${p}"/><path d="M88 64h64v26H88zM88 232h64v44a14 14 0 0 1-14 14h-36a14 14 0 0 1-14-14Z" fill="${a}"/>${label(n, 120, 160, 64, a, 12)}<circle cx="120" cy="256" r="13" fill="${p}"/><path d="M109 256h22" stroke="${a}" stroke-width="2"/>`,
  coffee: (n, [a, b, p]) => `<path d="M58 62h124l10 214a14 14 0 0 1-14 14H62a14 14 0 0 1-14-14Z" fill="${a}"/><path d="M58 62h124v-16H58z" fill="${b}"/><rect x="60" y="112" width="120" height="112" rx="6" fill="${p}"/>${label(n, 120, 154, 114, a)}<ellipse cx="120" cy="203" rx="9" ry="13" transform="rotate(35 120 203)" fill="${b}"/><path d="M113 212c5-6 7-12 14-18" stroke="${p}" stroke-width="2" fill="none"/>`,
  toothpaste: (n, [a, b, p]) => `<path d="M72 28h96l-10 218H82Z" fill="${p}" stroke="#DCE5E0"/><path d="M72 28h96l-2 30H74Z" fill="${a}"/><rect x="92" y="246" width="56" height="44" rx="5" fill="${b}"/>${label(n, 120, 136, 80, a, 10)}${leaf(120, 206, 0.6, b)}`,
  pad: (n, [a, b, p]) => `<path d="M42 118c26-12 130-12 156 0l4 158c-32 18-132 18-164 0Z" fill="${a}"/><path d="M42 118c26-12 130-12 156 0l-6 16c-30-9-114-9-144 0Z" fill="${b}"/><rect x="60" y="150" width="120" height="92" rx="46" fill="${p}"/>${label(n, 120, 196, 96, a, 12)}`,
  device: (n, [a, b, p]) => `<ellipse cx="120" cy="270" rx="90" ry="20" fill="${a}"/><path d="M30 250h180v20H30z" fill="${a}"/><ellipse cx="120" cy="250" rx="90" ry="22" fill="${b}"/><ellipse cx="88" cy="248" rx="24" ry="9" fill="${p}" opacity=".85"/><ellipse cx="152" cy="248" rx="24" ry="9" fill="${p}" opacity=".85"/><path d="M120 232V92" stroke="${a}" stroke-width="12" stroke-linecap="round"/><rect x="62" y="50" width="116" height="76" rx="10" fill="${p}" stroke="${a}" stroke-width="5"/>${label(n, 120, 88, 104, a, 12)}`,
  other: (n, [a, b, p]) => `<path d="M62 62 80 46h110l-18 16Z" fill="${b}"/><path d="M172 62 190 46v228l-18 16Z" fill="${a}"/><path d="M172 62 190 46v228l-18 16Z" fill="#000" opacity=".18"/><rect x="62" y="62" width="110" height="228" fill="${a}"/><rect x="62" y="112" width="110" height="116" fill="${p}"/><rect x="62" y="108" width="110" height="4" fill="#C9982B"/><rect x="62" y="228" width="110" height="4" fill="#C9982B"/>${label(n, 117, 158, 108, a)}${leaf(117, 206, 0.5, b)}`,
};
export function packArt({ name, form, slug }) {
  const key = [...String(slug || name)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 292" role="img" aria-label="Illustration of ${escape(name)}">${(SHAPES[form] ?? SHAPES.other)(name, TONES[key % TONES.length])}</svg>`;
}
