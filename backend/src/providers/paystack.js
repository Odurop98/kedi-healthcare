import crypto from 'node:crypto';
import { config } from '../config.js';
import { unavailable } from '../lib/errors.js';
import { safeEqual } from '../lib/security.js';

const { secretKey, mode, baseUrl } = config.paystack;

async function call(method, path, body) {
  let res, json;
  try {
    res = await fetch(baseUrl + path, {
      method, signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    });
    json = await res.json();
  } catch (err) {
    console.error('Paystack could not be reached:', err.message);
    throw unavailable('Paystack could not be reached. Your order is saved, so you can try the payment again.', 'payment_provider_down');
  }
  if (!res.ok || !json.status) {
    console.error(`Paystack answered ${res.status}: ${json?.message}`);
    throw Object.assign(unavailable('Paystack could not start this payment. Please try again or choose WhatsApp.', 'payment_provider_error'), { providerStatus: res.status });
  }
  return json.data;
}

const STATUS = { success: 'successful', failed: 'failed', abandoned: 'abandoned', reversed: 'refunded' };
/** Turns Paystack's transaction into the one shape that services/payments.js understands. */
export const normalise = (t) => ({
  reference: t.reference, status: STATUS[t.status] ?? 'pending', amount: t.amount, currency: t.currency,
  channel: t.channel ?? null, providerId: t.id == null ? null : String(t.id), message: t.gateway_response ?? null,
});

export const paystack = {
  name: 'paystack', mode,
  ready: () => Boolean(secretKey),
  async start({ reference, amountPesewas, email, callbackUrl, order }) {
    const data = await call('POST', '/transaction/initialize', {
      email, amount: String(amountPesewas), currency: 'GHS', reference, callback_url: callbackUrl,
      metadata: { order_reference: order.reference, custom_fields: [{ display_name: 'Order', variable_name: 'order', value: order.reference }] },
    });
    return { checkoutUrl: data.authorization_url };
  },
  async verify(reference) {
    try { return normalise(await call('GET', `/transaction/verify/${encodeURIComponent(reference)}`)); }
    catch (err) {
      // Paystack has no record of it: the customer never opened the payment page.
      if (err.providerStatus === 404 || err.providerStatus === 400) return { reference, status: 'pending', unknown: true };
      throw err;
    }
  },
  signatureIsValid(rawBody, signature) {
    if (!secretKey || !signature) return false;
    return safeEqual(crypto.createHmac('sha512', secretKey).update(rawBody).digest('hex'), signature);
  },
};
