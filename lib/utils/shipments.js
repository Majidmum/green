export const PAY_METHODS = { cash: "Наличные", transfer: "Перевод", other: "Другое" };

export function shipmentState(s) {
  if (s.status === "cancelled") return { key: "cancelled", label: "Отменена", cls: "bg-rose-100 text-rose-700" };
  const debt = Math.round((Number(s.total) - Number(s.paid_amount)) * 100) / 100;
  if (debt <= 0) return { key: "paid", label: "Оплачена", cls: "bg-emerald-100 text-emerald-800" };
  if (Number(s.paid_amount) > 0) return { key: "partial", label: "Частично", cls: "bg-amber-100 text-amber-800" };
  return { key: "unpaid", label: "Не оплачена", cls: "bg-orange-100 text-orange-800" };
}

export const debtOf = (s) => (s.status === "shipped" ? Math.max(Math.round((Number(s.total) - Number(s.paid_amount)) * 100) / 100, 0) : 0);

// Срок оплаты = дата отгрузки + отсрочка клиента
export function dueDate(shipmentDate, days) {
  const d = new Date(`${shipmentDate}T00:00:00+05:00`);
  d.setDate(d.getDate() + Number(days || 0));
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Dushanbe" }).format(d);
}
