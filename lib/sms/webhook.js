// Проверка подписи входящего запроса от Supabase Auth (Standard Webhooks, HMAC-SHA256).
// Supabase присылает заголовки webhook-id, webhook-timestamp и webhook-signature («v1,<base64>»);
// подписывается строка «id.timestamp.тело». Секрет в панели Supabase выглядит как «v1,whsec_<base64>».
import { createHmac, timingSafeEqual } from "node:crypto";

const TOLERANCE_SECONDS = 300;

function secretKey(secret) {
  const raw = String(secret ?? "").trim().replace(/^v1,/, "").replace(/^whsec_/, "");
  return Buffer.from(raw, "base64");
}

export function webhookHeader(headers, name) {
  const get = (n) => (typeof headers?.get === "function" ? headers.get(n) : headers?.[n]);
  return get(`webhook-${name}`) ?? get(`svix-${name}`) ?? null;
}

export function signWebhook({ id, timestamp, payload, secret }) {
  return createHmac("sha256", secretKey(secret)).update(`${id}.${timestamp}.${payload}`).digest("base64");
}

/** true, только если подпись верна, секрет задан, а запрос не старше 5 минут. */
export function verifyWebhook({ payload, headers, secret, now = Date.now() }) {
  if (typeof payload !== "string" || !secret || secretKey(secret).length === 0) return false;
  const id = webhookHeader(headers, "id");
  const timestamp = webhookHeader(headers, "timestamp");
  const signatures = webhookHeader(headers, "signature");
  if (!id || !timestamp || !signatures) return false;

  const ts = Number(timestamp);
  if (!Number.isInteger(ts) || Math.abs(now / 1000 - ts) > TOLERANCE_SECONDS) return false;

  const expected = Buffer.from(signWebhook({ id, timestamp, payload, secret }), "base64");
  for (const part of String(signatures).split(" ")) {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) continue;
    const got = Buffer.from(sig, "base64");
    if (got.length === expected.length && timingSafeEqual(got, expected)) return true;
  }
  return false;
}
