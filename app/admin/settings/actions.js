"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { adminOnly, dbError } from "@/lib/admin/guard";
import { sendSms } from "@/lib/sms";
import { explainSmsError } from "@/lib/sms/error";
import { normalizeTjPhone } from "@/lib/utils/phone";

const s = (max) => z.string().trim().max(max);
const storeInfo = z.object({
  name: s(80).min(1, "Укажите название магазина"),
  phone: s(40), whatsapp: s(40), telegram: s(80),
  email: s(120).refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Введите корректный email"),
  address: s(200), working_hours: s(120), city: s(60),
});
const slots = z.array(z.string().trim().regex(/^\d{2}:\d{2}[–-]\d{2}:\d{2}$/, "Формат интервала: 09:00–12:00")).min(1, "Добавьте хотя бы один интервал").max(12);
const loyalty = z.object({
  enabled: z.boolean(),
  earn_percent: z.number().min(0, "Процент не может быть отрицательным").max(50, "Не более 50%"),
  max_redeem_percent: z.number().min(0, "Процент не может быть отрицательным").max(100, "Не более 100%"),
});
const firstOrder = z.object({
  enabled: z.boolean(),
  percent: z.number().min(0, "Процент не может быть отрицательным").max(90, "Не более 90%"),
});
const printForm = z.object({
  legal_name: s(160), tax_id: s(40), bank: s(160), account: s(60), address: s(250),
  director: s(100), accountant: s(100), footer: s(300), copies_note: s(200),
  show_signatures: z.boolean(),
});
const legal = z.object({ title: s(120).min(1, "Укажите заголовок"), body: s(60000) });

const LEGAL_SLUGS = ["offer", "privacy-policy", "terms", "delivery"];

export async function saveSetting(key, value) {
  let schema;
  let publicPath = "/";
  if (key === "store_info") { schema = storeInfo; publicPath = "/contacts"; }
  else if (key === "time_slots") { schema = slots; publicPath = "/checkout"; }
  else if (key === "first_order") { schema = firstOrder; publicPath = "/"; }
  else if (key === "print_form") { schema = printForm; publicPath = "/admin/settings"; }
  else if (key === "loyalty") { schema = loyalty; publicPath = "/profile"; }
  else if (key.startsWith("page:") && LEGAL_SLUGS.includes(key.slice(5))) { schema = legal; publicPath = `/${key.slice(5)}`; }
  else return { ok: false, error: "Неизвестная настройка" };

  const parsed = schema.safeParse(value);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const { supabase, user } = await adminOnly();
  const { error } = await supabase.from("store_settings").upsert(
    { key, value: parsed.data, is_public: key !== "print_form", updated_by: user.id },
    { onConflict: "key" }
  );
  if (error) return { ok: false, error: dbError(error) };
  revalidatePath(publicPath);
  revalidatePath("/", "layout");
  revalidatePath("/admin/settings");
  return { ok: true };
}

// Проверка SMS-сервиса: отправляет тестовое сообщение на указанный номер (только администратор).
export async function sendTestSms(input) {
  await adminOnly();
  const phone = normalizeTjPhone(String(input?.phone ?? ""));
  if (!phone) return { ok: false, error: "Введите номер Таджикистана: 9 цифр, например 92 123 45 67" };
  try {
    await sendSms({
      phone,
      text: "Green Garden: проверка SMS прошла успешно.",
      txnId: `ggtest${randomUUID().replace(/-/g, "").slice(0, 24)}`,
      timeoutMs: 15000,
    });
    return { ok: true };
  } catch (e) {
    console.error("[sms-test]", e?.kind, e?.status, e?.code, e?.message);
    return { ok: false, error: explainSmsError(e) };
  }
}
