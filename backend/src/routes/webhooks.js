import express, { Router } from 'express';
import { one, query } from '../db.js';
import { paystack, normalise } from '../providers/paystack.js';
import { applyResult, verifyAndApply } from '../services/payments.js';

export const webhookRoutes = Router();

/** Records an event once. Returns null when the same event has already been handled. */
async function receive(provider, key, event, reference, payload) {
  const row = await one(`INSERT INTO payment_webhooks (provider, event_key, event, reference, payload) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (provider, event_key) DO UPDATE SET attempts = payment_webhooks.attempts + 1 RETURNING id, processed_at`, [provider, key, event, reference, payload]);
  return row.processed_at ? null : row.id;
}
const finish = (id, error = null) => query(`UPDATE payment_webhooks SET processed_at = CASE WHEN $2::text IS NULL THEN now() END, error = $2 WHERE id = $1`, [id, error]);

webhookRoutes.post('/paystack', express.raw({ type: '*/*', limit: '200kb' }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!paystack.signatureIsValid(raw, req.get('x-paystack-signature'))) return res.status(401).json({ error: { code: 'bad_signature', message: 'Signature is not valid.' } });
  let body;
  try { body = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: { code: 'bad_json', message: 'Not JSON.' } }); }
  const data = body.data ?? {};
  const isRefund = body.event === 'refund.processed';
  const reference = isRefund ? data.transaction_reference ?? data.transaction?.reference : data.reference;
  const id = await receive('paystack', `${body.event}:${data.id ?? reference}`, String(body.event), reference ?? null, body);
  if (!id) return res.sendStatus(200);
  try {
    if (body.event === 'charge.success') await applyResult(normalise(data));
    else if (body.event === 'charge.failed') await applyResult({ ...normalise(data), status: 'failed' });
    else if (isRefund && reference) {
      // Only a full refund closes the order. A partial one is left for an administrator to review.
      const p = await one('SELECT amount_pesewas FROM payments WHERE reference = $1', [reference]);
      if (p && Number(data.amount) === p.amount_pesewas) await applyResult({ reference, status: 'refunded' });
    }
    await finish(id);
    res.sendStatus(200);
  } catch (err) {
    await finish(id, err.message);
    if (err.status === 404) return res.sendStatus(200); // not one of our payments, so retrying cannot help
    console.error('Paystack webhook failed and will be retried:', err);
    res.sendStatus(500);
  }
});

/** Hubtel does not sign callbacks, so this only prompts a server-to-server status check. */
webhookRoutes.post('/hubtel', express.json({ limit: '100kb' }), async (req, res) => {
  const reference = String(req.body?.Data?.ClientReference ?? '').slice(0, 60);
  if (!(await one("SELECT 1 FROM payments WHERE reference = $1 AND provider = 'hubtel'", [reference]))) return res.sendStatus(200);
  const id = await receive('hubtel', `callback:${reference}`, 'callback', reference, req.body);
  if (id) { try { const out = await verifyAndApply(reference); await finish(id, out.status === 'pending' ? 'still pending' : null); } catch (err) { await finish(id, err.message); return res.sendStatus(500); } }
  res.sendStatus(200);
});
