// Отправка SMS через OsonSMS. Протокол 2.0.2 (osonsms.com/docs/sms-api-documentation.pdf):
// GET https://api.osonsms.com/sendsms_v1.php, заголовок Authorization: Bearer <токен>,
// параметры from, phone_number (992XXXXXXXXX), msg, login, txn_id; is_confidential=true — не хранить текст.
// Повторный запрос с тем же txn_id второе SMS не отправляет (HTTP 409, код 108).
import { SmsError } from "./error.js";

export const OSONSMS_URL = "https://api.osonsms.com/sendsms_v1.php";

export async function sendViaOsonSms({
  login, token, sender, phone, text, txnId,
  confidential = true, fetchImpl = fetch, timeoutMs = 4000, url = OSONSMS_URL,
}) {
  const query = new URLSearchParams({
    from: sender,
    phone_number: String(phone).replace(/\D/g, ""),
    msg: text,
    login,
    txn_id: txnId,
  });
  if (confidential) query.set("is_confidential", "true");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(`${url}?${query}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (cause) {
    const timedOut = cause?.name === "AbortError";
    throw new SmsError("network", timedOut ? "Сервис OsonSMS не ответил вовремя" : "Нет связи с сервисом OsonSMS", { cause });
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  try { data = await res.json(); } catch { /* ответ не в JSON */ }
  const error = data?.error;

  if (res.ok && data?.status === "ok") {
    return { messageId: data.msg_id ?? null, parts: data.smsc_msg_parts ?? null, duplicate: false };
  }
  // Тот же txn_id уже принят: SMS отправлено при предыдущей попытке
  if (res.status === 409 || error?.code === 108) return { messageId: null, parts: null, duplicate: true };

  throw new SmsError("provider", error?.msg || `OsonSMS вернул статус ${res.status}`, {
    status: res.status,
    code: error?.code ?? null,
  });
}
