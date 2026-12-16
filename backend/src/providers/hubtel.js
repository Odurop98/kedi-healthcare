import { config } from '../config.js';
import { unavailable } from '../lib/errors.js';

/*
 * Hubtel Online Checkout. Off until a merchant account is configured AND "hubtel" is switched on in Admin > Settings.
 * Hubtel callbacks carry no signature, so a callback is only a hint to run verify(). Money is never recorded from it.
 * The status check works only from a server IP address that Hubtel has whitelisted for the merchant.
 */
const { clientId, clientSecret, merchantAccount, baseUrl, statusUrl } = config.hubtel;
const auth = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;

async function call(url, options = {}) {
  try {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000), headers: { Authorization: auth, 'Content-Type': 'application/json' } });
    if (!res.ok) throw new Error(`status ${res.status}`);
    return await res.json();
  } catch (err) {
    console.error('Hubtel request failed:', err.message);
    throw unavailable('Hubtel could not be reached. Please try again or choose another payment method.', 'payment_provider_down');
  }
}

export const hubtel = {
  name: 'hubtel', mode: 'live',
  ready: () => Boolean(clientId && clientSecret && merchantAccount),
  async start({ reference, amountPesewas, callbackUrl, cancelUrl, order }) {
    const json = await call(`${baseUrl}/items/initiate`, {
      method: 'POST',
      body: JSON.stringify({
        totalAmount: amountPesewas / 100, description: `Order ${order.reference}`, callbackUrl: `${config.apiUrl}/api/webhooks/hubtel`,
        returnUrl: callbackUrl, cancellationUrl: cancelUrl, merchantAccountNumber: merchantAccount, clientReference: reference,
      }),
    });
    if (json.responseCode !== '0000' || !json.data?.checkoutUrl) throw unavailable('Hubtel could not start this payment.', 'payment_provider_error');
    return { checkoutUrl: json.data.checkoutUrl };
  },
  async verify(reference) {
    const json = await call(`${statusUrl}/transactions/${encodeURIComponent(merchantAccount)}/status?clientReference=${encodeURIComponent(reference)}`);
    const d = json.data ?? {};
    const status = { paid: 'successful', unpaid: 'pending', refunded: 'refunded' }[String(d.status).toLowerCase()] ?? 'pending';
    return { reference, status, amount: Math.round(Number(d.amount) * 100), currency: d.currencyCode || 'GHS', channel: d.paymentMethod ?? null, providerId: d.transactionId ?? null, message: null };
  },
};
