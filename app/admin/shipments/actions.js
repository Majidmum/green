"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminOnly, dbError } from "@/lib/admin/guard";

const uuid = z.string().uuid();

function done(id) {
  revalidatePath("/admin/shipments", "layout");
  revalidatePath("/admin/stock", "layout");
  revalidatePath("/admin");
  if (id) revalidatePath(`/admin/shipments/${id}`);
}

export async function createShipment(input) {
  const p = z.object({
    clientId: uuid,
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Укажите дату"),
    vehicle: z.string().trim().max(120).optional(),
    comment: z.string().trim().max(300).optional(),
    paid: z.number().min(0, "Оплата не может быть отрицательной").max(1e9),
    items: z.array(z.object({
      product_id: uuid,
      quantity: z.number().positive("Количество должно быть больше 0").max(1e7),
      unit_price: z.number().min(0, "Цена не может быть отрицательной").max(1e7).nullable(),
    })).min(1, "Добавьте хотя бы одну позицию").max(300),
  }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const { supabase } = await adminOnly();
  const { data, error } = await supabase.rpc("create_shipment", {
    p_client_id: p.data.clientId, p_date: p.data.date, p_vehicle: p.data.vehicle || null,
    p_comment: p.data.comment || null, p_paid: p.data.paid, p_items: p.data.items,
  });
  if (error) {
    if (error.code === "23514") return { ok: false, error: "Недостаточный остаток на складе. Обновите страницу и проверьте количество." };
    return { ok: false, error: dbError(error, "Не удалось создать отгрузку") };
  }
  done();
  return { ok: true, id: data.id, number: data.number };
}

export async function updateShipment(id, input) {
  const p = z.object({
    id: uuid, clientId: uuid,
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Укажите дату"),
    vehicle: z.string().trim().max(120).optional(),
    comment: z.string().trim().max(300).optional(),
    items: z.array(z.object({
      product_id: uuid,
      quantity: z.number().positive("Количество должно быть больше 0").max(1e7),
      unit_price: z.number().min(0, "Цена не может быть отрицательной").max(1e7).nullable(),
    })).min(1, "Добавьте хотя бы одну позицию").max(300),
  }).safeParse({ ...input, id });
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const { supabase } = await adminOnly();
  const { error } = await supabase.rpc("update_shipment", {
    p_shipment_id: p.data.id, p_client_id: p.data.clientId, p_date: p.data.date,
    p_vehicle: p.data.vehicle || null, p_comment: p.data.comment || null, p_items: p.data.items,
  });
  if (error) {
    if (error.code === "23514") return { ok: false, error: "Недостаточный остаток на складе. Обновите страницу и проверьте количество." };
    return { ok: false, error: dbError(error, "Не удалось сохранить изменения") };
  }
  done(p.data.id);
  return { ok: true };
}

export async function addShipmentPayment(id, amount, method) {
  const p = z.object({ id: uuid, amount: z.number().positive("Сумма должна быть больше 0").max(1e9), method: z.enum(["cash", "transfer", "other"]) })
    .safeParse({ id, amount, method });
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const { supabase } = await adminOnly();
  const { error } = await supabase.rpc("add_shipment_payment", { p_shipment_id: p.data.id, p_amount: p.data.amount, p_method: p.data.method });
  if (error) return { ok: false, error: dbError(error, "Не удалось внести оплату") };
  done(p.data.id);
  return { ok: true };
}

export async function cancelShipment(id) {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Отгрузка не найдена" };
  const { supabase } = await adminOnly();
  const { error } = await supabase.rpc("cancel_shipment", { p_shipment_id: id });
  if (error) return { ok: false, error: dbError(error, "Не удалось отменить отгрузку") };
  done(id);
  return { ok: true };
}
