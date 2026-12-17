import "server-only";
import { requireRole } from "@/lib/supabase/roles";

// Каждое действие админки начинается с проверки роли на сервере.
export async function adminOnly() {
  return requireRole(["admin"]);
}

const FN_MIGRATION = {
  create_shipment: "20250101000013_b2b_shipments.sql", add_shipment_payment: "20250101000013_b2b_shipments.sql",
  cancel_shipment: "20250101000013_b2b_shipments.sql", update_shipment: "20250101000014_update_shipment.sql",
};

export function dbError(error, fallback = "Не удалось сохранить. Попробуйте ещё раз.") {
  const m = String(error?.message ?? "");
  if (["PGRST202", "42883"].includes(error?.code)) {
    const fn = m.match(/function (?:public\.)?(\w+)/)?.[1];
    const file = FN_MIGRATION[fn];
    return file
      ? `В базе не выполнена миграция ${file}. Откройте Supabase → SQL Editor, выполните этот файл из папки supabase/migrations и повторите.`
      : "В базе не выполнена нужная миграция. Выполните новые файлы из supabase/migrations в Supabase SQL Editor.";
  }
  if (["PGRST205", "42P01"].includes(error?.code)) return "В базе нет нужной таблицы: выполните новые миграции из supabase/migrations в Supabase SQL Editor.";
  if (error?.code === "23505") return "Такое значение уже существует";
  if (error?.code === "23503") return "Запись используется в других данных — удалить нельзя";
  if (error?.code === "23514") return "Проверьте значения полей";
  if (error?.code === "42501" || /row-level security/i.test(m)) return "Недостаточно прав";
  if (/[А-Яа-яЁё]/.test(m) && !/violates/i.test(m)) return m;
  console.error("[db]", error?.code, m); // причина видна в логах сервера (терминал / Vercel Logs)
  return fallback;
}
