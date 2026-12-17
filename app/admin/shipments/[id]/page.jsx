import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Printer } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import MigrationNeeded from "@/components/admin/MigrationNeeded";
import { MIGRATIONS, isMissingSchema } from "@/lib/admin/migrations";
import PageHeader from "@/components/admin/PageHeader";
import ShipmentActions from "@/components/admin/shipments/ShipmentActions";
import { formatDate, formatMoney, formatQty } from "@/lib/utils/format";
import { PAY_METHODS, debtOf, dueDate, shipmentState } from "@/lib/utils/shipments";

export const metadata = { title: "Отгрузка" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = (d) => new Intl.DateTimeFormat("ru-RU", { dateStyle: "long" }).format(new Date(`${d}T00:00:00+05:00`));

export default async function ShipmentPage({ params }) {
  if (!UUID.test(params.id)) notFound();
  const supabase = createClient();
  const [{ data: s, error }, { data: pays }] = await Promise.all([
    supabase.from("shipments").select("*,client:b2b_clients(*),shipment_items(*)").eq("id", params.id).maybeSingle(),
    supabase.from("shipment_payments").select("id,amount,method,paid_at").eq("shipment_id", params.id).order("paid_at"),
  ]);
  if (isMissingSchema(error)) return <MigrationNeeded title="Отгрузка" file={MIGRATIONS.b2b} />;
  if (error) throw new Error(`Supabase: ${error.message}`);
  if (!s) notFound();
  const st = shipmentState(s);
  const debt = debtOf(s);
  const items = [...s.shipment_items].sort((a, b) => a.product_name.localeCompare(b.product_name, "ru"));

  return (
    <>
      <PageHeader title={`Отгрузка ${s.shipment_number}`} description={`от ${day(s.shipment_date)}`}>
        <Link href={`/admin/shipments/${s.id}/print`} target="_blank" className="btn-primary !py-2.5"><Printer size={16} /> Накладная</Link>
        {s.status === "shipped" && <Link href={`/admin/shipments/${s.id}/edit`} className="btn-outline !py-2.5"><Pencil size={15} /> Редактировать</Link>}
        <Link href="/admin/shipments" className="btn-outline !py-2.5">К списку</Link>
      </PageHeader>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <div className="card p-5 text-sm lg:col-span-2">
          <p className="mb-1 text-xs text-body/60">Клиент</p>
          <p className="text-lg font-semibold text-heading">{s.client?.name}</p>
          <div className="mt-2 space-y-0.5 text-body/80">
            {s.client?.tax_id && <p>ИНН: {s.client.tax_id}</p>}
            {s.client?.contact_person && <p>Контакт: {s.client.contact_person}</p>}
            {s.client?.phone && <p>Телефон: {s.client.phone}</p>}
            {s.client?.address && <p>Адрес: {s.client.address}</p>}
            {s.vehicle && <p>Машина / водитель: {s.vehicle}</p>}
            {s.comment && <p>Комментарий: {s.comment}</p>}
          </div>
        </div>
        <div className="card space-y-1.5 p-5 text-sm">
          <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${st.cls}`}>{st.label}</span>
          <div className="flex justify-between pt-2"><span>Сумма</span><strong>{formatMoney(s.total)}</strong></div>
          <div className="flex justify-between"><span>Оплачено</span><span>{formatMoney(s.paid_amount)}</span></div>
          <div className="flex justify-between border-t border-heading/10 pt-1.5 font-semibold"><span>Долг</span><span>{formatMoney(debt)}</span></div>
          {debt > 0 && <p className="text-xs text-body/60">Оплатить до {day(dueDate(s.shipment_date, s.client?.payment_terms_days))}</p>}
        </div>
      </div>

      <div className="card mb-4 overflow-x-auto">
        <table className="rt w-full text-sm">
          <thead><tr className="border-b border-heading/10 text-left text-xs uppercase text-body/50"><th className="p-3">№</th><th>Товар</th><th>Кол-во</th><th className="text-right">Цена</th><th className="text-right">Сумма</th></tr></thead>
          <tbody>
            {items.map((i, n) => (
              <tr key={i.id} className="border-b border-heading/5"><td className="p-3">{n + 1}</td><td>{i.product_name}</td><td>{formatQty(i.quantity, i.unit)}</td><td className="text-right">{formatMoney(i.unit_price)}</td><td className="text-right">{formatMoney(i.line_total)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      {(pays ?? []).length > 0 && (
        <div className="card mb-4 p-5 text-sm">
          <h2 className="mb-2 font-display text-lg font-bold text-heading">Оплаты</h2>
          <ul className="divide-y divide-heading/10">
            {pays.map((x) => <li key={x.id} className="flex justify-between gap-3 py-1.5"><span>{formatDate(x.paid_at)} · {PAY_METHODS[x.method] ?? x.method}</span><strong>{formatMoney(x.amount)}</strong></li>)}
          </ul>
        </div>
      )}

      {s.status === "shipped" && <ShipmentActions id={s.id} debt={debt} canCancel={Number(s.paid_amount) === 0} />}
    </>
  );
}
