// Номера Таджикистана: код страны +992 и 9 цифр, например +992 92 123 45 67.
// Supabase Auth принимает телефон в формате E.164 (+992XXXXXXXXX), а хранит без «+».
// Файл без зависимостей: его используют и браузер, и сервер, и тесты.

export const TJ_CODE = "992";

/**
 * Приводит ввод пользователя к виду +992XXXXXXXXX.
 * Понимает: «92 123 45 67», «0921234567», «+992 92 123 45 67», «992921234567», «00992…».
 * Возвращает null, если это не номер Таджикистана.
 */
export function normalizeTjPhone(input) {
  if (typeof input !== "string" && typeof input !== "number") return null;
  let d = String(input).replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 12 && d.startsWith(TJ_CODE)) d = d.slice(3);
  else if (d.length === 10 && d.startsWith("0")) d = d.slice(1);
  if (!/^[1-9]\d{8}$/.test(d)) return null;
  return `+${TJ_CODE}${d}`;
}

/** +992921234567 → «+992 92 123 45 67». Если номер не распознан, возвращает исходную строку. */
export function formatTjPhone(value) {
  const e164 = normalizeTjPhone(value);
  if (!e164) return typeof value === "string" ? value : "";
  const n = e164.slice(4);
  return `+${TJ_CODE} ${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5, 7)} ${n.slice(7)}`;
}

/** Для журналов: +992*****67. Полный номер в логи не пишем. */
export function maskPhone(value) {
  const e164 = normalizeTjPhone(value);
  if (!e164) return "неизвестный номер";
  return `+${TJ_CODE}*****${e164.slice(-2)}`;
}
