import "server-only";

// Скидка на первый заказ: { enabled, percent, eligible }. Нет миграции 12 — null, страницы не падают.
export async function getFirstOrderInfo(supabase) {
  const { data, error } = await supabase.rpc("first_order_info");
  if (error || !data) return null;
  return data;
}

// Процент, который нужно показать этому посетителю (0 — акции нет или он уже не «новый»)
export function firstOrderPercent(info) {
  return info?.enabled && info?.eligible ? Number(info.percent) || 0 : 0;
}
