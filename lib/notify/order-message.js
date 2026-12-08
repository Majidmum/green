// Красивое сообщение о заказе для Telegram (HTML). Чистая функция — без импортов, проверяется тестами.

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const num = (n) => new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n ?? 0));
const qty = (n) => (Math.round(Number(n) * 1000) / 1000).toLocaleString("ru-RU");
const UNIT = { kg: "кг", g: "г", pcs: "шт.", pack: "уп." };
const unitText = (u, labels) => labels?.[u] ?? UNIT[u] ?? u ?? "";
const day = (d) => {
  if (!d) return "";
  const [y, m, dd] = String(d).slice(0, 10).split("-");
  return y && m && dd ? `${dd}.${m}.${y}` : String(d);
};

export function buildOrderMessage(order, items, { unitLabels } = {}) {
  const delivery = order.delivery_type === "delivery";
  const lines = [];
  lines.push(`🛒 <b>Новый заказ ${esc(order.order_number)}</b>`);
  lines.push("━━━━━━━━━━━━━━");
  lines.push(`👤 <b>${esc(order.customer_name)}</b>`);
  lines.push(`📞 ${esc(order.customer_phone)}`);
  lines.push("");
  lines.push(delivery ? "🚚 <b>Доставка</b>" : "🏪 <b>Самовывоз</b>");
  if (delivery && order.delivery_address) lines.push(`📍 ${esc(order.delivery_address)}`);
  const when = [day(order.delivery_date), order.delivery_time_slot].filter(Boolean).join(", ");
  if (when) lines.push(`🗓 ${esc(when)}`);
  lines.push(`💳 ${delivery ? "Оплата наличными при получении" : "Оплата при самовывозе"}`);
  lines.push("");
  lines.push("🧺 <b>Состав заказа</b>");
  items.forEach((i, idx) => {
    lines.push(`${idx + 1}. <b>${esc(i.product_name)}</b>`);
    lines.push(`    ${qty(i.quantity)} ${esc(unitText(i.unit, unitLabels))} × ${num(i.unit_price)} = <b>${num(i.line_total)}</b> сом.`);
  });
  lines.push("");
  lines.push(`Товары: ${num(order.subtotal)} сом.`);
  const first = Number(order.first_order_discount) || 0;
  if (first > 0) lines.push(`🆕 Скидка на первый заказ: −${num(first)} сом.`);
  if (Number(order.promo_discount) - first > 0) lines.push(`🎁 Промокод: −${num(Number(order.promo_discount) - first)} сом.`);
  if (Number(order.bonus_spent) > 0) lines.push(`⭐ Оплачено бонусами: −${num(order.bonus_spent)} сом.`);
  if (delivery) lines.push(`🚚 Доставка: ${Number(order.delivery_fee) > 0 ? `${num(order.delivery_fee)} сом.` : "бесплатно"}`);
  lines.push(`💰 <b>Итого: ${num(order.total)} сом.</b>`);
  if (order.comment) {
    lines.push("");
    lines.push(`💬 <i>${esc(order.comment)}</i>`);
  }
  return lines.join("\n");
}
