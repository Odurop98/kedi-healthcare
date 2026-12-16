import { money } from './html.js';
/** The WhatsApp order message when the API cannot be reached. Keep in step with backend/src/lib/whatsapp.js. */
export function orderMessage({ reference, customer, lines, subtotal, zone, delivery }) {
  const L = [`*New order ${reference}*`, 'KEDI Healthcare Ghana', '', `Name: ${customer.fullName}`, `Phone: ${customer.phone}`];
  if (customer.whatsapp) L.push(`WhatsApp: ${customer.whatsapp}`);
  if (customer.email) L.push(`Email: ${customer.email}`);
  L.push('', '*Items*', ...lines.map((l) => `${l.quantity} x ${l.p.name} @ ${money(l.p.price)} = ${money(l.total)}`), '', `Subtotal: ${money(subtotal)}`, `Delivery: ${zone.kind === 'pickup' ? 'free' : 'to be confirmed'}`, `*Total: ${money(subtotal)}*${zone.kind === 'pickup' ? '' : ' plus delivery'}`, '');
  L.push(zone.kind === 'pickup' ? zone.name : `Deliver to: ${[delivery.address, delivery.city, delivery.region].filter(Boolean).join(', ')}`);
  if (delivery.instructions) L.push(`Instructions: ${delivery.instructions}`);
  return L.join('\n');
}
