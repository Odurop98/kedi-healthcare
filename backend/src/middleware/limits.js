import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';

const make = (minutes, limit, message) => rateLimit({
  windowMs: minutes * 60_000, limit, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: () => config.disableRateLimit,
  handler: (_req, res) => res.status(429).json({ error: { code: 'too_many_requests', message } }),
});
const wait = 'Too many attempts. Please wait a few minutes and try again.';
export const generalLimit = make(1, 240, 'Too many requests. Please slow down.');
export const authLimit = make(15, 20, wait);
export const orderLimit = make(15, 20, wait);
export const trackLimit = make(15, 40, wait);
export const formLimit = make(60, 10, wait);
