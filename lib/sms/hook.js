// Обработчик «Send SMS hook» Supabase Auth: Supabase сам генерирует код и присылает его сюда,
// а мы отправляем SMS через местный сервис. Логика вынесена из route.js, чтобы её можно было проверить тестами.
import { createHash } from "node:crypto";
import { verifyWebhook, webhookHeader } from "./webhook.js";
import { sendSms } from "./index.js";
import { SmsError } from "./error.js";
import { maskPhone, normalizeTjPhone } from "../utils/phone.js";

export const otpText = (code) => `Green Garden: код ${code}. Никому не сообщайте.`;

// Supabase ждёт ответ не дольше 5 секунд, поэтому сервису SMS даём 4.
const HOOK_TIMEOUT_MS = 4000;

const fail = (status, message) => ({ status, body: { error: { http_code: status, message } } });

export async function handleSendSmsHook({ payload, headers, env = process.env, send = sendSms, now }) {
  const secret = env.SEND_SMS_HOOK_SECRET;
  if (!secret) {
    console.error("[sms-hook] не задана переменная SEND_SMS_HOOK_SECRET");
    return fail(500, "SMS-хук не настроен");
  }
  if (!verifyWebhook({ payload, headers, secret, now })) return fail(401, "Неверная подпись запроса");

  let body;
  try { body = JSON.parse(payload); } catch { return fail(400, "Некорректный запрос"); }

  const phone = normalizeTjPhone(`+${String(body?.user?.phone ?? "").replace(/\D/g, "")}`);
  if (!phone) return fail(400, "SMS-коды отправляются только на номера Таджикистана (+992)");
  const code = String(body?.sms?.otp ?? "");
  if (!/^\d{4,10}$/.test(code)) return fail(400, "Некорректный код");

  // txn_id берём из webhook-id: при повторе запроса Supabase второе SMS не уйдёт
  const hookId = webhookHeader(headers, "id") ?? "";
  const txnId = `gg${createHash("sha256").update(hookId).digest("hex").slice(0, 30)}`;

  try {
    await send({ phone, text: otpText(code), txnId, env, timeoutMs: HOOK_TIMEOUT_MS });
  } catch (e) {
    const info = e instanceof SmsError ? { kind: e.kind, status: e.status, code: e.code, reason: e.message } : { reason: String(e?.message ?? e) };
    console.error("[sms-hook] SMS не отправлено", { phone: maskPhone(phone), ...info });
    return fail(502, "Не удалось отправить SMS");
  }
  return { status: 200, body: {} };
}
