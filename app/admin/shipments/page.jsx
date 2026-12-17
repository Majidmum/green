import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import PageHeader from "@/components/admin/PageHeader";
import SimplePagination from "@/components/ui/SimplePagination";
import { formatMoney } from "@/lib/utils/format";
import { debtOf, shipmentState } from "@/lib/utils/shipments";
import MigrationNeeded from "@/components/admin/MigrationNeeded";
import { MIGRATIONS, isMissingSchema } from "@/lib/admin/migrations";

export const metadata = { title: "Отгрузки" };
const PAGE_SIZE = 25;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = (d) => new Intl.DateTimeFormat("ru-RU").format(new Date(`${d}T00:00:00+05:00`));

export default async function ShipmentsPage({ searchParams: sp = {} }) {
  const p = {
    client: UUID.test(sp.client ?? "") ? sp.client : "",
    state: ["shipped", "cancelled", "debt"].includes(sp.state) ? sp.state : "",
    q: String(sp.q ?? "").trim().replace(/[%,()]/g, " ").slice(0, 40),
    from: DATE.test(sp.from ?? "") ? sp.from : "",
    to: DATE.test(sp.to ?? "") ? sp.to : "",
    page: Math.max(parseInt(sp.page, 10) || 1, 1),
  };
  const supabase = createClient();
  let q = supabase.from("shipments")
    .select("id,shipment_number,shipment_date,status,total,paid_amount,client:b2b_clients(id,name)", { count: "exact" })
    .order("shipment_date", { ascending: false }).order("created_at", { ascending: false });
  if (p.client) q = q.eq("client_id", p.client);
  if (p.state === "shipped" || p.state === "cancelled") q = q.eq("status", p.state);
  if (p.state === "debt") q = q.eq("status", "shipped");
  if (p.from) q = q.gte("shipment_date", p.from);
  if (p.to) q = q.lte("shipment_date", p.to);
  if (p.q) q = q.ilike("shipment_number", `%${p.q}%`);
  const from = (p.page - 1) * PAGE_SIZE;
  const [{ data: rows, count, error }, { data: clients }, { data: all }] = await Promise.all([
    q.range(from, from + PAGE_SIZE - 1),
    supabase.from("b2b_clients").select("id,name").order("name"),
    supabase.from("shipments").select("total,paid_amount,status").eq("status", "shipped").limit(20000),
  ]);
  if (isMissingSchema(error)) return <MigrationNeeded title="Отгрузки B2B" file={MIGRATIONS.b2b} />;
  if (error && error.code !== "PGRST103") throw new Error(`Supabase: ${error.message}`);
  const list = (rows ?? []).filter((r) => p.state !== "debt" || debtOf(r) > 0);
  const shipped = (all ?? []).reduce((s, r) => s + Number(r.total), 0);
  const debt = (all ?? []).reduce((s, r) => s + debtOf(r), 0);

  return (
    <>
      <PageHeader title="Отгрузки B2B" description="Оптовые отгрузки организациям. Каждая отгрузка списывает товар со склада и печатается как товарная накладная.">
        <Link href="/admin/shipments/new" className="btn-primary !py-2.5"><Plus size={16} /> Новая отгрузка</Link>
      </PageHeader>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><p className="text-xs text-body/60">Отгружено (без отменённых)</p><p className="mt-1 font-display text-xl font-bold text-heading">{formatMoney(shipped)}</p></div>
        <div className="card p-4"><p className="text-xs text-body/60">Дебиторская задолженность</p><p className="mt-1 font-display text-xl font-bold text-heading">{formatMoney(debt)}</p></div>
        <div className="card p-4"><p className="text-xs text-body/60">Всего отгрузок по фильтру</p><p className="mt-1 font-display text-xl font-bold text-heading">{count ?? 0}</p></div>
      </div>

      <form action="/admin/shipments" method="get" className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-body/40" />
          <input name="q" defaultValue={p.q} className="input !pl-9" placeholder="Номер отгрузки" aria-label="Поиск по номеру" />
        </div>
        <select name="client" defaultValue={p.client} className="input" aria-label="Клиент">
          <option value="">Все клиенты</option>
          {(clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select name="state" defaultValue={p.state} className="input" aria-label="Состояние">
          <option value="">Все</option>
          <option value="shipped">Проведённые</option>
          <option value="debt">С долгом</option>
          <option value="cancelled">Отменённые</option>
        </select>
        <input type="date" name="from" defaultValue={p.from} className="input" aria-label="С даты" />
        <input type="date" name="to" defaultValue={p.to} className="input" aria-label="По дату" />
        <div className="flex gap-2 sm:col-span-2 lg:col-span-6">
          <button className="btn-primary !py-2.5">Применить</button>
          <a href="/admin/shipments" className="btn-outline !py-2.5">Сбросить</a>
        </div>
      </form>

      {list.length === 0 ? (
        <div className="card p-8 text-center text-sm text-body/60">Отгрузок не найдено.</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="rt w-full text-sm">
            <thead><tr className="border-b border-heading/10 text-left text-xs uppercase text-body/50"><th className="p-3">№</th><th>Дата</th><th>Клиент</th><th className="text-right">Сумма</th><th className="text-right">Долг</th><th>Состояние</th></tr></thead>
            <tbody>
              {list.map((r) => { const st = shipmentState(r); return (
                <tr key={r.id} className="border-b border-heading/5 hover:bg-tint/50">
                  <td className="p-3 font-semibold"><Link href={`/admin/shipments/${r.id}`} className="text-brand hover:underline">{r.shipment_number}</Link></td>
                  <td>{day(r.shipment_date)}</td>
                  <td>{r.client?.name ?? "—"}</td>
                  <td className="text-right">{formatMoney(r.total)}</td>
                  <td className="text-right">{debtOf(r) > 0 ? formatMoney(debtOf(r)) : "—"}</td>
                  <td><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${st.cls}`}>{st.label}</span></td>
                </tr>
              ); })}
            </tbody>
          </table>
        </div>
      )}
      <SimplePagination page={p.page} total={count ?? 0} pageSize={PAGE_SIZE} basePath="/admin/shipments" query={{ q: p.q, client: p.client, state: p.state, from: p.from, to: p.to }} />
    </>
  );
}
