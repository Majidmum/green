import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import MigrationNeeded from "@/components/admin/MigrationNeeded";
import { MIGRATIONS, isMissingSchema } from "@/lib/admin/migrations";
import PageHeader from "@/components/admin/PageHeader";
import ShipmentForm from "@/components/admin/shipments/ShipmentForm";

export const metadata = { title: "Редактирование отгрузки" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditShipmentPage({ params }) {
  if (!UUID.test(params.id)) notFound();
  const supabase = createClient();
  const [{ data: s, error: e0 }, { data: clients, error: e1 }, { data: prods, error: e2 }, { data: stock, error: e3 }] = await Promise.all([
    supabase.from("shipments").select("*,shipment_items(*)").eq("id", params.id).maybeSingle(),
    supabase.from("b2b_clients").select("id,name,discount_percent,payment_terms_days,is_active").order("name"),
    supabase.from("products").select("id,name,unit,price").order("name"),
    supabase.from("stock_overview").select("product_id,quantity"),
  ]);
  if (isMissingSchema(e0) || isMissingSchema(e1)) return <MigrationNeeded title="Редактирование отгрузки" file={MIGRATIONS.b2b} />;
  const err = e0 || e1 || e2 || e3;
  if (err) throw new Error(`Supabase: ${err.message}`);
  if (!s) notFound();
  if (s.status !== "shipped") redirect(`/admin/shipments/${s.id}`);

  // Для правки доступно: остаток на складе + то, что уже в этой отгрузке
  const own = new Map(s.shipment_items.filter((i) => i.product_id).map((i) => [i.product_id, Number(i.quantity)]));
  const qty = new Map((stock ?? []).map((x) => [x.product_id, Number(x.quantity)]));
  const products = (prods ?? []).map((p) => ({ ...p, price: Number(p.price), stock: Math.round(((qty.get(p.id) ?? 0) + (own.get(p.id) ?? 0)) * 1000) / 1000 }));
  const list = (clients ?? []).filter((c) => c.is_active || c.id === s.client_id);
  const rows = s.shipment_items.filter((i) => i.product_id).map((i) => ({ product_id: i.product_id, quantity: String(Number(i.quantity)), price: String(Number(i.unit_price)) }));

  return (
    <>
      <PageHeader title={`Редактирование ${s.shipment_number}`} description="При сохранении прежние позиции возвращаются на склад, а новые списываются заново. Номер отгрузки не меняется.">
        <Link href={`/admin/shipments/${s.id}`} className="btn-outline !py-2.5">Отмена</Link>
      </PageHeader>
      <ShipmentForm clients={list} products={products}
        initial={{ id: s.id, clientId: s.client_id, date: s.shipment_date, vehicle: s.vehicle ?? "", comment: s.comment ?? "", paidAmount: Number(s.paid_amount), rows }} />
    </>
  );
}
