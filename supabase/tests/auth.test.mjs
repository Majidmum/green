// Проверка входа по SMS: номера телефонов, подпись хука Supabase, отправка через OsonSMS, тексты ошибок.
// Запуск: npm run test:auth. Сеть не нужна: запросы к OsonSMS подменяются заглушкой.
import { createHmac, randomBytes } from "node:crypto";
import { formatTjPhone, maskPhone, normalizeTjPhone } from "../../lib/utils/phone.js";
import { signWebhook, verifyWebhook } from "../../lib/sms/webhook.js";
import { sendViaOsonSms } from "../../lib/sms/osonsms.js";
import { smsConfig, sendSms } from "../../lib/sms/index.js";
import { SmsError, explainSmsError } from "../../lib/sms/error.js";
import { handleSendSmsHook, otpText } from "../../lib/sms/hook.js";
import { translateAuthError } from "../../lib/utils/auth-errors.js";
import { enabledOAuthProviders } from "../../lib/auth/providers.js";
import { phoneLoginSchema, phoneRegisterSchema, otpCodeSchema, loginSchema } from "../../lib/validations/auth.js";

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, extra = "") {
  if (cond) { pass++; console.log("  ok  ", name); }
  else { fail++; failures.push(name); console.log("  FAIL", name, extra); }
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const rejects = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };

console.log("== Номера телефонов ==");
for (const v of ["92 123 45 67", "0921234567", "+992 92 123 45 67", "992921234567", "00992921234567", "(92) 123-45-67", " +992-92-123-45-67 ", 921234567])
  ok(`«${v}» → +992921234567`, normalizeTjPhone(v) === "+992921234567", String(normalizeTjPhone(v)));
for (const v of ["", "123", "+7 916 123 45 67", "021234567", "9212345678", "+992 92 123 45", "abc", null, undefined, {}, []])
  ok(`${JSON.stringify(v)} не номер Таджикистана`, normalizeTjPhone(v) === null);
ok("форматирование +992 92 123 45 67", formatTjPhone("+992921234567") === "+992 92 123 45 67" && formatTjPhone("992921234567") === "+992 92 123 45 67");
ok("нераспознанный номер возвращается как есть", formatTjPhone("12345") === "12345" && formatTjPhone(null) === "");
ok("маска для журнала скрывает номер", maskPhone("+992921234567") === "+992*****67" && !maskPhone("+992921234567").includes("921234"));
ok("маска для чужого номера", maskPhone("123") === "неизвестный номер");

console.log("\n== Проверка форм ==");
ok("вход: корректный номер проходит", phoneLoginSchema.safeParse({ phone: "92 123 45 67" }).success);
ok("вход: пустой номер отклоняется", !phoneLoginSchema.safeParse({ phone: "" }).success);
ok("вход: иностранный номер отклоняется", !phoneLoginSchema.safeParse({ phone: "+7 916 123 45 67" }).success);
ok("регистрация: имя и номер проходят", phoneRegisterSchema.safeParse({ full_name: "Анвар", phone: "921234567" }).success);
ok("регистрация: без имени отклоняется", !phoneRegisterSchema.safeParse({ full_name: " ", phone: "921234567" }).success);
ok("регистрация: слишком длинное имя отклоняется", !phoneRegisterSchema.safeParse({ full_name: "А".repeat(101), phone: "921234567" }).success);
ok("код: 6 цифр проходит", otpCodeSchema.safeParse({ code: "123456" }).success);
ok("код: буквы и короткий код отклоняются", !otpCodeSchema.safeParse({ code: "12ab56" }).success && !otpCodeSchema.safeParse({ code: "123" }).success);
ok("вход по почте остаётся для сотрудников", loginSchema.safeParse({ email: "admin@greengarden.tj", password: "x" }).success);

console.log("\n== Подпись запроса от Supabase (Standard Webhooks) ==");
{
  const rawKey = randomBytes(24);
  const secret = `v1,whsec_${rawKey.toString("base64")}`;
  const payload = JSON.stringify({ user: { phone: "992921234567" }, sms: { otp: "123456" } });
  const id = "msg_2Lh9KRb0pzN3LePpdA8R1", now = Date.now(), ts = String(Math.floor(now / 1000));
  const sig = signWebhook({ id, timestamp: ts, payload, secret });
  const headers = { "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` };
  const independent = createHmac("sha256", rawKey).update(`${id}.${ts}.${payload}`).digest("base64");

  ok("подпись совпадает с независимым расчётом HMAC-SHA256", sig === independent);
  ok("верная подпись принимается", verifyWebhook({ payload, headers, secret, now }));
  ok("секрет без префикса v1, тоже работает", verifyWebhook({ payload, headers, secret: `whsec_${rawKey.toString("base64")}`, now }));
  ok("секрет в чистом base64 тоже работает", verifyWebhook({ payload, headers, secret: rawKey.toString("base64"), now }));
  ok("заголовки в виде Headers принимаются", verifyWebhook({ payload, headers: new Headers(headers), secret, now }));
  ok("заголовки svix-* принимаются", verifyWebhook({ payload, headers: { "svix-id": id, "svix-timestamp": ts, "svix-signature": `v1,${sig}` }, secret, now }));
  ok("несколько подписей через пробел: подходит любая верная", verifyWebhook({ payload, headers: { ...headers, "webhook-signature": `v1,${Buffer.from("x").toString("base64")} v1,${sig}` }, secret, now }));
  ok("изменённое тело отклоняется", !verifyWebhook({ payload: payload.replace("123456", "654321"), headers, secret, now }));
  ok("чужая подпись отклоняется", !verifyWebhook({ payload, headers: { ...headers, "webhook-signature": `v1,${Buffer.from("wrong").toString("base64")}` }, secret, now }));
  ok("другой секрет отклоняется", !verifyWebhook({ payload, headers, secret: `v1,whsec_${randomBytes(24).toString("base64")}`, now }));
  ok("старый запрос (10 минут) отклоняется", !verifyWebhook({ payload, headers, secret, now: now + 10 * 60 * 1000 }));
  ok("запрос «из будущего» отклоняется", !verifyWebhook({ payload, headers, secret, now: now - 10 * 60 * 1000 }));
  ok("без заголовков отклоняется", !verifyWebhook({ payload, headers: {}, secret, now }));
  ok("без секрета отклоняется", !verifyWebhook({ payload, headers, secret: "", now }) && !verifyWebhook({ payload, headers, secret: undefined, now }));
  ok("версия подписи не v1 отклоняется", !verifyWebhook({ payload, headers: { ...headers, "webhook-signature": `v2,${sig}` }, secret, now }));
  ok("тело не строкой отклоняется", !verifyWebhook({ payload: { a: 1 }, headers, secret, now }));
}

console.log("\n== Отправка через OsonSMS ==");
{
  const base = { login: "greengarden", token: "tok_secret", sender: "GreenGarden", phone: "+992921234567", text: "Green Garden: код 123456", txnId: "gg_test_1" };
  let seen;
  const fetchOk = async (url, init) => { seen = { url: new URL(url), init }; return json(201, { status: "ok", txn_id: "gg_test_1", msg_id: "m-42", smsc_msg_parts: 1, timestamp: "2026-12-17 20:00:00" }); };
  const r = await sendViaOsonSms({ ...base, fetchImpl: fetchOk });
  ok("успех (201): возвращает id сообщения", r.messageId === "m-42" && r.parts === 1 && r.duplicate === false);
  ok("адрес и метод: sendsms_v1.php, GET", seen.url.origin + seen.url.pathname === "https://api.osonsms.com/sendsms_v1.php" && seen.init.method === "GET");
  ok("токен передаётся в заголовке Authorization: Bearer", seen.init.headers.Authorization === "Bearer tok_secret");
  ok("токен не попадает в адрес запроса", !seen.url.href.includes("tok_secret"));
  ok("параметры: from, login, txn_id", seen.url.searchParams.get("from") === "GreenGarden" && seen.url.searchParams.get("login") === "greengarden" && seen.url.searchParams.get("txn_id") === "gg_test_1");
  ok("номер без «+»: 992XXXXXXXXX", seen.url.searchParams.get("phone_number") === "992921234567");
  ok("текст SMS передаётся без искажений (кириллица)", seen.url.searchParams.get("msg") === "Green Garden: код 123456");
  ok("по умолчанию текст не сохраняется у оператора (is_confidential)", seen.url.searchParams.get("is_confidential") === "true");
  await sendViaOsonSms({ ...base, confidential: false, fetchImpl: fetchOk });
  ok("is_confidential можно отключить", seen.url.searchParams.get("is_confidential") === null);

  const dup = await sendViaOsonSms({ ...base, fetchImpl: async () => json(409, { error: { code: 108, msg: "Duplicate txn_id", timestamp: "x" } }) });
  ok("повтор txn_id (409/108) считается успехом: SMS уже ушло", dup.duplicate === true);
  const dup2 = await sendViaOsonSms({ ...base, fetchImpl: async () => json(400, { error: { code: 108, msg: "dup" } }) });
  ok("код 108 при другом HTTP-статусе тоже повтор", dup2.duplicate === true);

  const cases = [
    [401, 105, "Account inactive", /логин/i],
    [422, 106, "Incorrect authorization", /токен/i],
    [422, 107, "Incorrect sender", /отправител/i],
    [401, 114, "Host is not in whitelist", /IP|белом/i],
    [402, 119, "Insufficient balance", /баланс/i],
    [422, 100, "Missing variables", /параметр/i],
  ];
  for (const [status, code, msg, re] of cases) {
    const e = await rejects(() => sendViaOsonSms({ ...base, fetchImpl: async () => json(status, { error: { code, msg, timestamp: "x" } }) }));
    ok(`ошибка ${status}/${code}: SmsError(provider) с понятным пояснением`,
      e instanceof SmsError && e.kind === "provider" && e.code === code && e.status === status && re.test(explainSmsError(e)), String(e?.message));
  }
  const html = await rejects(() => sendViaOsonSms({ ...base, fetchImpl: async () => new Response("<html>Bad gateway</html>", { status: 502 }) }));
  ok("ответ не в JSON (502): понятная ошибка", html instanceof SmsError && html.status === 502 && /502/.test(html.message));
  const net = await rejects(() => sendViaOsonSms({ ...base, fetchImpl: async () => { throw new TypeError("fetch failed"); } }));
  ok("нет связи: SmsError(network)", net instanceof SmsError && net.kind === "network");
  const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
  const t0 = Date.now();
  const to = await rejects(() => sendViaOsonSms({ ...base, timeoutMs: 40, fetchImpl: hang }));
  ok("таймаут: запрос прерывается и даёт SmsError(network)", to instanceof SmsError && to.kind === "network" && /вовремя/.test(to.message) && Date.now() - t0 < 1000);
}

console.log("\n== Настройка SMS-сервиса ==");
{
  const empty = smsConfig({});
  ok("пустое окружение: не настроено, названы нужные переменные", !empty.ok && empty.missing.join() === "OSONSMS_LOGIN,OSONSMS_TOKEN,OSONSMS_SENDER" && /OSONSMS_TOKEN/.test(empty.problem));
  const full = smsConfig({ OSONSMS_LOGIN: " gg ", OSONSMS_TOKEN: "t", OSONSMS_SENDER: "GreenGarden" });
  ok("полное окружение: настроено, пробелы обрезаются, текст скрывается", full.ok && full.cfg.login === "gg" && full.cfg.confidential === true);
  ok("OSONSMS_CONFIDENTIAL=false отключает скрытие текста", smsConfig({ OSONSMS_LOGIN: "a", OSONSMS_TOKEN: "b", OSONSMS_SENDER: "c", OSONSMS_CONFIDENTIAL: "false" }).cfg.confidential === false);
  ok("неизвестный SMS-сервис не считается настроенным", !smsConfig({ SMS_PROVIDER: "twilio" }).ok);
  ok("в описании проблемы нет значений секретов", !JSON.stringify(smsConfig({ OSONSMS_LOGIN: "gg", OSONSMS_TOKEN: "", OSONSMS_SENDER: "" }).problem).includes("gg"));
  const e = await rejects(() => sendSms({ phone: "+992921234567", text: "x", txnId: "t", env: {} }));
  ok("отправка без настроек: SmsError(config)", e instanceof SmsError && e.kind === "config" && /OSONSMS_LOGIN/.test(explainSmsError(e)));
  ok("неизвестная ошибка получает общее пояснение", /журнале/.test(explainSmsError(new Error("boom"))));
}

console.log("\n== Хук отправки SMS (то, что вызывает Supabase) ==");
{
  const secret = `v1,whsec_${randomBytes(24).toString("base64")}`;
  const env = { SEND_SMS_HOOK_SECRET: secret };
  const make = (body, { id = "msg_A", at = Date.now(), sign = true, key = secret } = {}) => {
    const payload = typeof body === "string" ? body : JSON.stringify(body);
    const ts = String(Math.floor(at / 1000));
    const headers = sign ? { "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${signWebhook({ id, timestamp: ts, payload, secret: key })}` } : {};
    return { payload, headers, env };
  };
  const good = { user: { id: "u1", phone: "992921234567" }, sms: { otp: "482913" } };
  const calls = [];
  const send = async (args) => { calls.push(args); return { messageId: "m1" }; };

  let r = await handleSendSmsHook({ ...make(good), send });
  ok("верный запрос: 200 и пустой JSON", r.status === 200 && JSON.stringify(r.body) === "{}");
  ok("SMS уходит на номер +992… с кодом в тексте", calls[0].phone === "+992921234567" && calls[0].text === otpText("482913") && /482913/.test(calls[0].text));
  ok("тексту SMS не больше 70 символов (одно сообщение на кириллице)", otpText("482913").length <= 70, String(otpText("482913").length));
  ok("времени на ответ оператора — не больше 4 с (у Supabase лимит 5 с)", calls[0].timeoutMs <= 4000);
  r = await handleSendSmsHook({ ...make({ ...good, user: { phone: "+992921234567" } }, { id: "msg_A" }), send });
  ok("номер с «+» тоже принимается", r.status === 200 && calls[1].phone === "+992921234567");
  ok("txn_id одинаков при повторе того же запроса (дубль SMS не уйдёт)", calls[0].txnId === calls[1].txnId);
  await handleSendSmsHook({ ...make(good, { id: "msg_B" }), send });
  ok("txn_id разный для разных запросов", calls[2].txnId !== calls[0].txnId && /^[A-Za-z0-9]{1,40}$/.test(calls[2].txnId));
  ok("txn_id не раскрывает webhook-id", !calls[0].txnId.includes("msg_A"));

  const n = calls.length;
  r = await handleSendSmsHook({ ...make(good, { sign: false }), send });
  ok("без подписи: 401, SMS не отправляется", r.status === 401 && calls.length === n);
  r = await handleSendSmsHook({ ...make(good, { key: `v1,whsec_${randomBytes(24).toString("base64")}` }), send });
  ok("подпись другим секретом: 401", r.status === 401 && calls.length === n);
  r = await handleSendSmsHook({ ...make(good, { at: Date.now() - 20 * 60 * 1000 }), send });
  ok("старый запрос: 401", r.status === 401 && calls.length === n);
  r = await handleSendSmsHook({ ...make(good), env: {}, send });
  ok("секрет хука не задан: 500", r.status === 500 && calls.length === n);
  r = await handleSendSmsHook({ ...make({ ...good, user: { phone: "79161234567" } }), send });
  ok("номер не из Таджикистана: 400, SMS не отправляется", r.status === 400 && calls.length === n);
  r = await handleSendSmsHook({ ...make({ ...good, sms: { otp: "12ab" } }), send });
  ok("некорректный код: 400", r.status === 400 && calls.length === n);
  r = await handleSendSmsHook({ ...make({ user: {}, sms: {} }), send });
  ok("пустой запрос: 400", r.status === 400 && calls.length === n);
  r = await handleSendSmsHook({ ...make("не json"), send });
  ok("тело не JSON (с верной подписью): 400", r.status === 400 && calls.length === n);
  ok("тело ошибки в формате Supabase {error:{http_code,message}}", r.body?.error?.http_code === 400 && typeof r.body?.error?.message === "string");

  // Сбой оператора → 502, а в журнал не попадают ни код, ни полный номер
  const logged = [];
  const origError = console.error;
  console.error = (...a) => logged.push(JSON.stringify(a));
  try {
    r = await handleSendSmsHook({ ...make(good), send: async () => { throw new SmsError("provider", "Insufficient balance", { status: 402, code: 119 }); } });
  } finally { console.error = origError; }
  ok("сбой оператора: 502 и понятное сообщение", r.status === 502 && r.body.error.http_code === 502 && /SMS/.test(r.body.error.message));
  ok("в журнал попала причина сбоя", logged.some((l) => /119/.test(l)));
  ok("в журнале нет кода из SMS", !logged.some((l) => l.includes("482913")));
  ok("в журнале нет полного номера", !logged.some((l) => l.includes("921234567")) && logged.some((l) => l.includes("+992*****67")));
  const logged2 = [];
  console.error = (...a) => logged2.push(JSON.stringify(a));
  try { r = await handleSendSmsHook({ ...make(good), send: async () => { throw new Error("socket hang up"); } }); } finally { console.error = origError; }
  ok("непредвиденная ошибка тоже даёт 502", r.status === 502 && !logged2.some((l) => l.includes("482913")));
}

console.log("\n== Кнопки входа через Google и Facebook ==");
{
  const ids = (v) => enabledOAuthProviders({ AUTH_OAUTH_PROVIDERS: v }).map((p) => p.id).join();
  ok("по умолчанию кнопок нет (провайдеры ещё не настроены в Supabase)", enabledOAuthProviders({}).length === 0 && ids("") === "");
  ok("google,facebook: обе кнопки, порядок фиксирован", ids("google,facebook") === "google,facebook" && ids("facebook,google") === "google,facebook");
  ok("можно включить только один способ", ids("google") === "google" && ids("facebook") === "facebook");
  ok("регистр и пробелы не мешают", ids(" Google ; FACEBOOK ") === "google,facebook" && ids("google facebook") === "google,facebook");
  ok("неизвестные и повторяющиеся значения игнорируются", ids("apple,google,google,vk") === "google");
  ok("у кнопок русские подписи", enabledOAuthProviders({ AUTH_OAUTH_PROVIDERS: "google,facebook" }).every((p) => /^Продолжить с /.test(p.label)));
}

console.log("\n== Тексты ошибок входа ==");
{
  const t = translateAuthError;
  ok("неверный/просроченный код", /код/i.test(t({ code: "otp_expired", message: "Token has expired or is invalid" })) && /код/i.test(t({ message: "Token has expired or is invalid" })));
  ok("номер не зарегистрирован", /не найден/.test(t({ code: "otp_disabled", message: "Signups not allowed for otp" })) && /не найден/.test(t({ message: "Signups not allowed for otp" })));
  ok("слишком частые запросы", /Подождите|много/.test(t({ code: "over_sms_send_rate_limit", message: "SMS rate limit exceeded" })));
  ok("повторный запрос кода раньше времени", /Подождите/.test(t({ message: "For security purposes, you can only request this after 52 seconds." })));
  ok("сбой отправки SMS", /Не удалось отправить SMS/.test(t({ code: "sms_send_failed", message: "Error sending confirmation OTP to provider" })) && /Не удалось отправить SMS/.test(t({ message: "Error running hook URL: https://x" })));
  ok("неверный формат номера", /номер/i.test(t({ message: "Invalid phone number format (E.164 required)" })));
  ok("вход по почте: неверный пароль", t({ message: "Invalid login credentials" }) === "Неверный email или пароль");
  ok("технический текст не показывается клиенту", !/[a-z]{6,}/i.test(t({ message: "something strange happened in gotrue" })));
}

console.log(`\n=== ИТОГО: ${pass} успешно, ${fail} ошибок ===`);
if (fail) { console.log(failures.join("\n")); process.exit(1); }
