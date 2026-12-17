import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import MigrationNeeded from "@/components/admin/MigrationNeeded";
import { MIGRATIONS, isMissingSchema } from "@/lib/admin/migrations";
import PrintButton from "@/components/admin/PrintButton";
import PrintSignatures from "@/components/admin/PrintSignatures";
import { getPrintForm } from "@/lib/print/form";
import { formatMoney, formatQty } from "@/lib/utils/format";
import { dueDate } from "@/lib/utils/shipments";

export const metadata = { title: "Товарная накладная" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = (d) => new Intl.DateTimeFormat("ru-RU", { dateStyle: "long" }).format(new Date(`${d}T00:00:00+05:00`));

export default async function PrintShipment({ params }) {
  if (!UUID.test(params.id)) notFound();
  const supabase = createClient();
  const [{ data: s, error }, { form, store }] = await Promise.all([
    supabase.from("shipments").select("*,client:b2b_clients(*),shipment_items(*)").eq("id", params.id).maybeSingle(),
    getPrintForm(supabase),
  ]);
  if (isMissingSchema(error)) return <MigrationNeeded title="Товарная накладная" file={MIGRATIONS.b2b} />;
  if (error) throw new Error(`Supabase: ${error.message}`);
  if (!s) notFound();
  const items = [...s.shipment_items].sort((a, b) => a.product_name.localeCompare(b.product_name, "ru"));
  const qtyTotal = items.length;
  const c = s.client ?? {};
  const seller = form.legal_name || store.name || "Green Garden";

  return (
    <div className="mx-auto max-w-3xl rounded-lg bg-white p-8 text-sm text-black [&_.btn-outline]:!border-black/30 [&_.btn-outline]:!bg-white [&_.btn-outline]:!text-black print:max-w-none print:rounded-none print:p-0">
      {s.status === "cancelled" && <p className="mb-4 border border-red-600 p-2 text-center font-bold uppercase text-red-600">Отгрузка отменена</p>}
      <div className="mb-6 flex items-start justify-between gap-6">
        <div>
          <h1 className="text-2xl font-bold">Товарная накладная № {s.shipment_number}</h1>
          <p>от {day(s.shipment_date)}</p>
        </div>
        <div className="text-right text-xs leading-relaxed">
          <p className="text-sm font-bold">{seller}</p>
          {form.tax_id && <p>ИНН {form.tax_id}</p>}
          {(form.address || store.address) && <p>{form.address || store.address}</p>}
          {store.phone && <p>Тел.: {store.phone}</p>}
          {form.bank && <p>{form.bank}</p>}
          {form.account && <p>р/с {form.account}</p>}
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-4 border-y border-black py-3">
        <div><p className="text-xs uppercase text-black/60">Поставщик</p><p className="font-semibold">{seller}</p></div>
        <div>
          <p className="text-xs uppercase text-black/60">Покупатель</p>
          <p className="font-semibold">{c.name}</p>
          {c.tax_id && <p>ИНН {c.tax_id}</p>}
          {c.address && <p>{c.address}</p>}
          {c.phone && <p>Тел.: {c.phone}</p>}
          {c.contact_person && <p>Контакт: {c.contact_person}</p>}
        </div>
      </div>
      {s.vehicle && <p className="mb-3">Машина / водитель: {s.vehicle}</p>}

      <table className="w-full border-collapse">
        <thead><tr className="border-y border-black text-left"><th className="py-2">№</th><th>Наименование</th><th>Кол-во</th><th className="text-right">Цена</th><th className="text-right">Сумма</th></tr></thead>
        <tbody>
          {items.map((i, n) => (
            <tr key={i.id} className="border-b border-gray-300"><td className="py-1.5">{n + 1}</td><td>{i.product_name}</td><td>{formatQty(i.quantity, i.unit)}</td><td className="text-right">{formatMoney(i.unit_price)}</td><td className="text-right">{formatMoney(i.line_total)}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="ml-auto mt-4 w-72 space-y-1">
        <div className="flex justify-between"><span>Всего позиций</span><span>{qtyTotal}</span></div>
        {Number(s.client_discount) > 0 && <p className="text-xs text-black/60">Скидка клиента {Number(s.client_discount)}% учтена в ценах</p>}
        <div className="flex justify-between border-t border-black pt-1 text-base font-bold"><span>Итого</span><span>{formatMoney(s.total)}</span></div>
        {Number(s.paid_amount) > 0 && <div className="flex justify-between"><span>Оплачено</span><span>{formatMoney(s.paid_amount)}</span></div>}
        {Number(s.total) - Number(s.paid_amount) > 0 && (
          <>
            <div className="flex justify-between font-semibold"><span>К оплате</span><span>{formatMoney(Number(s.total) - Number(s.paid_amount))}</span></div>
            {Number(c.payment_terms_days) > 0 && <p className="text-xs">Срок оплаты: до {day(dueDate(s.shipment_date, c.payment_terms_days))}</p>}
          </>
        )}
      </div>
      {s.comment && <p className="mt-4">Примечание: {s.comment}</p>}

      <PrintSignatures form={form} />
      <div className="mt-8 flex gap-3"><PrintButton label="Распечатать" /></div>
    </div>
  );
}
