// Cells starting with = + - @ are formulas in Excel. Prefixing them stops a customer name from running as one.
const cell = (v) => {
  let s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v);
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
export const toCsv = (headers, records) => '﻿' + [headers, ...records].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
export function sendCsv(res, filename, headers, records) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(toCsv(headers, records));
}
