"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addShipmentPayment, cancelShipment } from "@/app/admin/shipments/actions";

const num = (v) => Number(String(v ?? "").replace(",", "."));

export default function ShipmentActions({ id, debt, canCancel }) {
  const router = useRouter();
  const [amount, setAmount] = useState(String(debt || ""));
  const [method, setMethod] = useState("cash");
  const [msg, setMsg] = useState(null);
  const [pending, start] = useTransition();

  const pay = () => start(async () => {
    setMsg(null);
    const a = num(amount);
    if (!(a > 0)) return setMsg({ ok: false, text: "Введите сумму" });
    const r = await addShipmentPayment(id, a, method);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setMsg({ ok: true, text: "Оплата внесена" });
    router.refresh();
  });
  const cancel = () => {
    if (!window.confirm("Отменить отгрузку? Товар вернётся на склад.")) return;
    start(async () => {
      setMsg(null);
      const r = await cancelShipment(id);
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      router.refresh();
    });
  };

  return (
    <div className="card space-y-4 p-5 print:hidden">
      {debt > 0 && (
        <div>
          <h2 className="mb-2 font-display text-lg font-bold text-heading">Принять оплату</h2>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40"><label htmlFor="pay-a" className="mb-1.5 block text-xs font-medium text-body/60">Сумма, сом.</label><input id="pay-a" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="w-40"><label htmlFor="pay-m" className="mb-1.5 block text-xs font-medium text-body/60">Способ</label>
              <select id="pay-m" className="input" value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Наличные</option><option value="transfer">Перевод</option><option value="other">Другое</option></select></div>
            <button className="btn-primary !py-2.5" onClick={pay} disabled={pending}>Внести оплату</button>
          </div>
        </div>
      )}
      {canCancel && <button className="btn-outline !py-2.5 !text-rose-600 hover:!border-rose-400" onClick={cancel} disabled={pending}>Отменить отгрузку</button>}
      {msg && <p className={`text-sm ${msg.ok ? "text-heading" : "text-rose-600"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
    </div>
  );
}
