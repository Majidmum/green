import { createClient } from "@/lib/supabase/server";
import PageHeader from "@/components/admin/PageHeader";
import ShipmentForm from "@/components/admin/shipments/ShipmentForm";
import Link from "next/link";
import MigrationNeeded from "@/components/admin/MigrationNeeded";
import { MIGRATIONS, isMissingSchema } from "@/lib/admin/migrations";

export const metadata = { title: "Новая отгрузка" };

export default async function NewShipmentPage() {
  const supabase = createClient();
  const [{ data: clients, error: e1 }, { data: prods, error: e2 }, { data: stock, error: e3 }] = await Promise.all([
    supabase.from("b2b_clients").select("id,name,discount_percent,payment_terms_days").eq("is_active", true).order("name"),
    supabase.from("products").select("id,name,unit,price").order("name"),
    supabase.from("stock_overview").select("product_id,quantity"),
  ]);
  if (isMissingSchema(e1)) return <MigrationNeeded title="Новая отгрузка" file={MIGRATIONS.b2b} />;
  const err = e1 || e2 || e3;
  if (err) throw new Error(`Supabase: ${err.message}`);
  const qty = new Map((stock ?? []).map((s) => [s.product_id, Number(s.quantity)]));
  const products = (prods ?? []).map((p) => ({ ...p, price: Number(p.price), stock: qty.get(p.id) ?? 0 }));
  return (
    <>
      <PageHeader title="Новая отгрузка" description="Товар списывается со склада в момент создания. Если не хватает остатка, отгрузка не создаётся целиком.">
        <Link href="/admin/b2b_clients" className="btn-outline !py-2.5">B2B-клиенты</Link>
      </PageHeader>
      {clients?.length ? <ShipmentForm clients={clients} products={products} /> : (
        <div className="card p-6 text-sm">Сначала <Link href="/admin/b2b_clients" className="font-semibold text-brand underline">добавьте B2B-клиента</Link>.</div>
      )}
    </>
  );
}
