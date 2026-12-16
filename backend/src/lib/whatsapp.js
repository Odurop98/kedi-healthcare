import { formatGhs } from './money.js';

/** The message the customer sends to the shop. Keep in step with frontend/src/assets/js/whatsapp.js. */
export function orderMessage(order, items) {
  const L = [`*New order ${order.reference}*`, 'KEDI Healthcare Ghana', '', `Name: ${order.customer_name}`, `Phone: +${order.customer_phone}`];
  if (order.customer_whatsapp && order.customer_whatsapp !== order.customer_phone) L.push(`WhatsApp: +${order.customer_whatsapp}`);
  L.push('', '*Items*');
  for (const i of items) L.push(`${i.quantity} x ${i.product_name} @ ${formatGhs(i.unit_price_pesewas)} = ${formatGhs(i.unit_price_pesewas * i.quantity)}`);
  L.push('', `Subtotal: ${formatGhs(order.subtotal_pesewas)}`);
  if (order.discount_pesewas) L.push(`Discount (${order.discount_code}): -${formatGhs(order.discount_pesewas)}`);
  L.push(`Delivery: ${order.delivery_pesewas == null ? 'to be confirmed' : order.delivery_pesewas ? formatGhs(order.delivery_pesewas) : 'free'}`);
  L.push(`*Total: ${formatGhs(order.total_pesewas)}*${order.delivery_pesewas == null ? ' plus delivery' : ''}`, '');
  if (order.delivery_kind === 'pickup') L.push(order.delivery_name);
  else L.push(`Deliver to: ${[order.delivery_address, order.city, order.region].filter(Boolean).join(', ')}`);
  if (order.delivery_notes) L.push(`Instructions: ${order.delivery_notes}`);
  return L.join('\n');
}
export const whatsappUrl = (number, message) => `https://wa.me/${String(number).replace(/\D/g, '')}?text=${encodeURIComponent(message)}`;
