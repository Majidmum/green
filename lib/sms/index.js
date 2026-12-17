// Отправка SMS: выбирает сервис по переменной окружения SMS_PROVIDER (сейчас — osonsms).
// Секреты читаются только на сервере; в браузер этот файл не подключается.
import { SmsError } from "./error.js";
import { sendViaOsonSms } from "./osonsms.js";

const OSONSMS_VARS = ["OSONSMS_LOGIN", "OSONSMS_TOKEN", "OSONSMS_SENDER"];

/** Что настроено: без значений секретов, только имена недостающих переменных. */
export function smsConfig(env = process.env) {
  const provider = String(env.SMS_PROVIDER || "osonsms").toLowerCase();
  if (provider !== "osonsms") {
    return { provider, ok: false, missing: [], problem: `Неизвестный SMS-сервис «${provider}». Сейчас поддерживается osonsms.`, cfg: null };
  }
  const missing = OSONSMS_VARS.filter((k) => !String(env[k] ?? "").trim());
  return {
    provider,
    ok: missing.length === 0,
    missing,
    problem: missing.length ? `Не заданы переменные: ${missing.join(", ")}.` : "",
    cfg: {
      login: String(env.OSONSMS_LOGIN ?? "").trim(),
      token: String(env.OSONSMS_TOKEN ?? "").trim(),
      sender: String(env.OSONSMS_SENDER ?? "").trim(),
      confidential: String(env.OSONSMS_CONFIDENTIAL ?? "true").toLowerCase() !== "false",
    },
  };
}

export async function sendSms({ phone, text, txnId, env = process.env, fetchImpl, timeoutMs }) {
  const conf = smsConfig(env);
  if (!conf.ok) throw new SmsError("config", `SMS-сервис не настроен. ${conf.problem}`);
  return sendViaOsonSms({ ...conf.cfg, phone, text, txnId, fetchImpl, timeoutMs });
}
