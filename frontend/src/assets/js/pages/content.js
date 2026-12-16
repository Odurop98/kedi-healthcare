/* About and FAQ text saved in the dashboard replaces the published text. */
import { html, paragraphs } from '../html.js';
import { $, render, shop } from '../core.js';
const { settings: s } = await shop();
if ($('#faq-list') && s.faq?.length) render($('#faq-list'), html`${s.faq.map((f) => html`<details><summary>${f.question}</summary>${paragraphs(f.answer)}</details>`)}`);
for (const k of ['introduction', 'mission', 'vision']) if ($(`#about-${k}`) && s.about?.[k]) render($(`#about-${k}`), html`${paragraphs(s.about[k])}`);
