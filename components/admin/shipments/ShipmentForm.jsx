"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { createShipment, updateShipment } from "@/app/admin/shipments/actions";
import { formatMoney, unitLabel } from "@/lib/utils/format";

const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Dushanbe" }).format(new Date());
const num = (v) => Number(String(v ?? "").replace(",", "."));
const empty = () => ({ product_id: "", quantity: "", price: "" });

export default function ShipmentForm({ clients, products, initial = null }) {
  const editing = Boolean(initial);
  const router = useRouter();
  const [clientId, setClientId] = useState(initial?.clientId ?? "");
  const [date, setDate] = useState(initial?.date ?? today());
  const [vehicle, setVehicle] = useState(initial?.vehicle ?? "");
  const [comment, setComment] = useState(initial?.comment ?? "");
  const [paid, setPaid] = useState("");
  const [rows, setRows] = useState(initial?.rows?.length ? initial.rows : [empty()]);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const client = clients.find((c) => c.id === clientId);
  const discount = Number(client?.discount_percent ?? 0);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const upd = (i, patch) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const autoPrice = (p) => Math.round(Number(p.price) * (100 - discount)) / 100;
  const priceOf = (r) => {
    const p = byId.get(r.product_id);
    if (!p) return 0;
    return r.price === "" ? autoPrice(p) : num(r.price);
  };
  const lineTotal = (r) => Math.round(num(r.quantity) * priceOf(r) * 100) / 100;
  const total = rows.reduce((s, r) => s + (r.product_id ? lineTotal(r) : 0), 0);
  const used = new Set(rows.map((r) => r.product_id).filter(Boolean));

  const submit = (e) => {
    e.preventDefault();
    setError("");
    if (!clientId) return setError("Выберите клиента");
    const filled = rows.filter((r) => r.product_id);
    if (!filled.length) return setError("Добавьте хотя бы одну позицию");
    for (const r of filled) {
      const p = byId.get(r.product_id);
      const q = num(r.quantity);
      if (!(q > 0)) return setError(`Укажите количество: ${p.name}`);
      if (q > p.stock) return setError(`${p.name}: на складе только ${p.stock} ${unitLabel(p.unit)}`);
      if ((p.unit === "pcs" || p.unit === "pack") && !Number.isInteger(q)) return setError(`${p.name}: количество должно быть целым (${unitLabel(p.unit)})`);
      if (r.price !== "" && !(num(r.price) >= 0)) return setError(`Неверная цена: ${p.name}`);
    }
    const paidN = editing ? 0 : paid === "" ? 0 : num(paid);
    if (!(paidN >= 0)) return setError("Неверная сумма оплаты");
    if (paidN > total + 0.001) return setError("Оплата больше суммы отгрузки");
    if (editing && total + 0.001 < Number(initial.paidAmount)) return setError("Новая сумма меньше уже оплаченной");
    start(async () => {
      if (editing) {
        const r = await updateShipment(initial.id, {
          clientId, date, vehicle, comment,
          items: filled.map((x) => ({ product_id: x.product_id, quantity: num(x.quantity), unit_price: x.price === "" ? null : num(x.price) })),
        });
        if (!r.ok) return setError(r.error);
        router.push(`/admin/shipments/${initial.id}`);
        router.refresh();
        return;
      }
      const r = await createShipment({
        clientId, date, vehicle, comment, paid: paidN,
        items: filled.map((x) => ({ product_id: x.product_id, quantity: num(x.quantity), unit_price: x.price === "" ? null : num(x.price) })),
      });
      if (!r.ok) return setError(r.error);
      router.push(`/admin/shipments/${r.id}`);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <label htmlFor="s-client" className="mb-1.5 block text-sm font-medium">Клиент *</label>
          <select id="s-client" className="input" value={clientId} onChange={(e) => setClientId(e.target.value)} required>
            <option value="">— выберите клиента —</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{Number(c.discount_percent) > 0 ? ` (−${Number(c.discount_percent)}%)` : ""}</option>)}
          </select>
          {client && <p className="mt-1 text-xs text-body/60">Скидка клиента {discount}% · отсрочка {client.payment_terms_days} дн.</p>}
        </div>
        <div><label htmlFor="s-date" className="mb-1.5 block text-sm font-medium">Дата отгрузки *</label><input id="s-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required /></div>
        <div><label htmlFor="s-veh" className="mb-1.5 block text-sm font-medium">Машина / водитель</label><input id="s-veh" className="input" value={vehicle} onChange={(e) => setVehicle(e.target.value)} maxLength={120} /></div>
        <div className="sm:col-span-2 lg:col-span-4"><label htmlFor="s-com" className="mb-1.5 block text-sm font-medium">Комментарий</label><input id="s-com" className="input" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={300} /></div>
      </div>

      <div className="card space-y-3 p-5">
        {rows.map((r, i) => {
          const p = byId.get(r.product_id);
          return (
            <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_7rem_8rem_8rem_auto]">
              <div><label className="mb-1.5 block text-xs font-medium text-body/60">Товар</label>
                <select className="input" value={r.product_id} onChange={(e) => upd(i, { product_id: e.target.value, price: "" })} aria-label={`Товар, строка ${i + 1}`}>
                  <option value="">— выберите товар —</option>
                  {products.map((x) => <option key={x.id} value={x.id} disabled={used.has(x.id) && x.id !== r.product_id || x.stock <= 0}>{x.name} · остаток {x.stock} {unitLabel(x.unit)}</option>)}
                </select></div>
              <div><label className="mb-1.5 block text-xs font-medium text-body/60">Кол-во{p ? `, ${unitLabel(p.unit)}` : ""}</label><input className="input" inputMode="decimal" value={r.quantity} onChange={(e) => upd(i, { quantity: e.target.value })} aria-label={`Количество, строка ${i + 1}`} /></div>
              <div><label className="mb-1.5 block text-xs font-medium text-body/60">Цена, сом.</label><input className="input" inputMode="decimal" value={r.price} placeholder={p ? String(autoPrice(p)) : ""} onChange={(e) => upd(i, { price: e.target.value })} aria-label={`Цена, строка ${i + 1}`} />
                {editing && p && r.price !== "" && Math.abs(num(r.price) - autoPrice(p)) > 0.004 && <p className="mt-1 text-[11px] text-amber-600">В прайсе сейчас {autoPrice(p)}</p>}</div>
              <div className="pb-2.5 text-right text-sm font-semibold">{r.product_id ? formatMoney(lineTotal(r)) : "—"}</div>
              <button type="button" className="rounded-full p-2.5 text-rose-600 hover:bg-rose-50 disabled:opacity-30" disabled={rows.length === 1} aria-label="Убрать строку" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
            </div>
          );
        })}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-outline !py-2" onClick={() => setRows((r) => [...r, empty()])}><Plus size={15} /> Добавить позицию</button>
          {editing && <button type="button" className="btn-outline !py-2" onClick={() => setRows((r) => r.map((x) => ({ ...x, price: "" })))}>Пересчитать по текущему прайсу</button>}
        </div>
        <p className="text-xs text-body/60">Пустая цена = цена товара со скидкой клиента. Можно ввести свою оптовую цену.</p>
      </div>

      <div className="card grid items-end gap-4 p-5 sm:grid-cols-[1fr_12rem]">
        <p className="text-lg">Итого к оплате: <strong className="font-display text-2xl text-heading">{formatMoney(total)}</strong></p>
        {editing ? (
          <p className="text-xs text-body/60">Оплаты вносятся на странице отгрузки. Сумма не может быть меньше уже оплаченной ({formatMoney(initial.paidAmount)}).</p>
        ) : (
          <div><label htmlFor="s-paid" className="mb-1.5 block text-sm font-medium">Оплачено сразу, сом.</label><input id="s-paid" className="input" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="0" /></div>
        )}
      </div>

      {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
      <button className="btn-primary" disabled={pending}>{pending ? "Сохраняем…" : editing ? "Сохранить изменения" : "Создать отгрузку"}</button>
    </form>
  );
}
