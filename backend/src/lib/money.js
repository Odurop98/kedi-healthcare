export const toPesewas = (cedis) => Math.round(Number(cedis) * 100);
export const toCedis = (pesewas) => (pesewas == null ? null : pesewas / 100);
export const formatGhs = (pesewas) =>
  `GHS ${(pesewas / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
