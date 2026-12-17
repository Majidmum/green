// Подсказки «не выполнена миграция»: вместо ошибки 500 показываем, что именно нужно выполнить.
export const MIGRATIONS = {
  b2b: "20250101000013_b2b_shipments.sql",
  update_shipment: "20250101000014_update_shipment.sql",
};

// PGRST205/42P01 — нет таблицы, PGRST200 — нет связи, PGRST202/42883 — нет функции, 42703 — нет колонки
export function isMissingSchema(error) {
  if (!error) return false;
  const c = String(error.code ?? "");
  return ["PGRST200", "PGRST202", "PGRST204", "PGRST205", "42P01", "42883", "42703"].includes(c);
}
