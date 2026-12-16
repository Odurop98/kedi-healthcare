import { $, api, isOffline, onSubmit, shop, toast, waLink } from '../core.js';
onSubmit($('#contact'), async (f) => {
  const b = Object.fromEntries(f);
  try { const r = await api('/contact', { method: 'POST', body: b }); $('#contact').reset(); toast(r.message); }
  catch (err) {
    if (!isOffline(err)) throw err;
    location.href = waLink((await shop()).settings.contact.whatsapp, `Hello, my name is ${b.fullName}.\n${b.subject ? `${b.subject}\n` : ''}\n${b.message}\n\n${[b.phone, b.email].filter(Boolean).join(', ')}`);
  }
});
