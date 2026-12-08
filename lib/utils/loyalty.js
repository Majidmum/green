// Сколько бонусов можно списать в заказе. Источник истины — create_order в БД: здесь та же формула, только для показа.
export function maxBonusToSpend({ balance, subtotal, discount = 0, maxPercent = 30 }) {
  const goods = Math.max(Number(subtotal || 0) - Number(discount || 0), 0);
  return Math.max(Math.min(Math.floor(Number(balance || 0)), Math.floor((goods * Number(maxPercent || 0)) / 100)), 0);
}

// «GG10000001» → «GG 1000 0001»
export function formatCardNumber(n = "") {
  const s = String(n);
  return /^GG\d{8}$/.test(s) ? `GG ${s.slice(2, 6)} ${s.slice(6)}` : s;
}
