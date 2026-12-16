import { z } from 'zod';
import { badRequest } from './errors.js';

// Removes control characters (keeping new lines) and trims. Output is escaped again wherever it is displayed.
const clean = (s) => s.replace(/[\u0000-\u0009\u000B-\u001F\u007F​-‏‪-‮]/g, ' ').trim();

export const text = (max, min = 0) => z.string().max(max * 2).transform(clean).pipe(
  z.string().min(min, min <= 1 ? 'Please fill this in.' : `Please enter at least ${min} characters.`).max(max, `Please use ${max} characters or fewer.`));
export const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Please enter a valid email address.'));
export const optionalEmail = z.union([z.literal(''), email]).default('');

/** Accepts 024 480 9511, +233 24 480 9511 and similar; stores 233244809511. */
export function normalisePhone(value) {
  let d = String(value).replace(/[\s().-]/g, '').replace(/^\+/, '').replace(/^00/, '');
  if (/^0\d{9}$/.test(d)) d = `233${d.slice(1)}`;
  if (/^2330\d{9}$/.test(d)) d = `233${d.slice(4)}`;
  return d;
}
export const phone = z.string().max(30).transform(normalisePhone).pipe(
  z.string().regex(/^(233[2-9]\d{8}|(?!233)[1-9]\d{8,14})$/, 'Please enter a valid phone number, for example 024 123 4567.'));
export const optionalPhone = z.union([z.literal(''), phone]).default('');
export const password = z.string().min(10, 'Use at least 10 characters.').max(200);
export const uuid = z.uuid('This link is not valid.');
export const cedis = z.coerce.number().min(0).max(1_000_000).transform((v) => Math.round(v * 100));
export const page = z.coerce.number().int().min(1).max(100_000).default(1);

export const REGIONS = ['Ahafo', 'Ashanti', 'Bono', 'Bono East', 'Central', 'Eastern', 'Greater Accra', 'North East', 'Northern',
  'Oti', 'Savannah', 'Upper East', 'Upper West', 'Volta', 'Western', 'Western North'];

export function parse(schema, value) {
  const result = schema.safeParse(value ?? {});
  if (result.success) return result.data;
  const fields = {};
  for (const issue of result.error.issues) fields[issue.path.join('.') || 'form'] ??= issue.message;
  throw badRequest('Please check the highlighted details.', 'validation_failed', { fields });
}
export { z };
