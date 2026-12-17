// Ошибка отправки SMS: kind — config (не заданы переменные), network (нет связи/таймаут), provider (ответ сервиса).
export class SmsError extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    this.name = "SmsError";
    this.kind = kind;
    this.status = extra.status ?? null;
    this.code = extra.code ?? null;
    if (extra.cause) this.cause = extra.cause;
  }
}

// Понятное объяснение причины для администратора (кнопка «Отправить тестовое SMS»).
// Коды ошибок — из протокола OsonSMS 2.0.2.
export function explainSmsError(e) {
  if (!(e instanceof SmsError)) return "Не удалось отправить SMS. Подробности — в журнале сервера (Vercel → Logs).";
  if (e.kind === "config") return e.message;
  if (e.kind === "network") return `${e.message}. Повторите попытку позже.`;
  switch (e.code) {
    case 100: return "OsonSMS: не переданы обязательные параметры. Проверьте OSONSMS_LOGIN и OSONSMS_SENDER.";
    case 105: return "OsonSMS: аккаунт неактивен или логин указан неверно. Проверьте OSONSMS_LOGIN.";
    case 106: return "OsonSMS: неверная авторизация. Проверьте токен OSONSMS_TOKEN.";
    case 107: return "OsonSMS: имя отправителя не подходит. Проверьте OSONSMS_SENDER: оно должно быть выдано вам в OsonSMS.";
    case 114: return "OsonSMS: адрес сервера не в белом списке. Отключите ограничение по IP в кабинете OsonSMS: Vercel использует разные адреса.";
    case 119: return "OsonSMS: на балансе недостаточно средств. Пополните баланс.";
    default: return `OsonSMS: ${e.message}${e.code ? ` (код ${e.code})` : ""}`;
  }
}
