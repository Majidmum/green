import { Sparkles } from "lucide-react";
import { formatDay, formatMoney } from "@/lib/utils/format";
import { formatCardNumber } from "@/lib/utils/loyalty";
import CopyButton from "@/components/account/CopyButton";

const KIND = { earn: "Начисление", spend: "Списание", refund: "Возврат", revoke: "Корректировка" };

const num = (n) =>
  new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(n ?? 0));

// Бонусная карта клиента: номер, баланс, правила и последние операции
export default function BonusCard({ loyalty, holder }) {
  if (!loyalty || !loyalty.enabled) return null;
  const txs = loyalty.transactions ?? [];

  return (
    <section className="space-y-4" aria-label="Бонусная карта">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#123D2A] via-[#17583b] to-[#00A651] p-5 text-white shadow-soft sm:p-7">
        <span className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-white/10" aria-hidden="true" />
        <span className="pointer-events-none absolute -bottom-16 right-10 h-40 w-40 rounded-full bg-white/10" aria-hidden="true" />

        <div className="relative flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-lg font-bold leading-tight sm:text-xl">Green Garden</p>
            <p className="text-xs uppercase tracking-[0.2em] text-white/70">Бонусная карта</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
            <Sparkles size={14} /> {num(loyalty.earn_percent)}% бонусами
          </span>
        </div>

        <div className="relative mt-6 sm:mt-8">
          <p className="text-xs text-white/70">Ваш баланс</p>
          <p className="font-display text-4xl font-bold leading-none sm:text-5xl">
            {num(loyalty.balance)} <span className="text-lg font-semibold text-white/80 sm:text-xl">бонусов</span>
          </p>
        </div>

        <div className="relative mt-6 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-lg tracking-widest sm:text-xl">{formatCardNumber(loyalty.card_number)}</p>
            {holder && <p className="mt-1 truncate text-sm uppercase tracking-wide text-white/80">{holder}</p>}
          </div>
          <CopyButton value={loyalty.card_number} />
        </div>
      </div>

      <div className="card space-y-4 p-4 text-sm sm:p-6">
        <h2 className="font-display text-lg font-bold text-heading sm:text-xl">Как работают бонусы</h2>
        <ul className="grid gap-3 sm:grid-cols-3">
          <li className="rounded-2xl bg-tint/60 p-4">
            <p className="font-semibold text-heading">Копите</p>
            <p className="mt-1 text-body/70">{num(loyalty.earn_percent)}% от суммы товаров начисляется после доставки заказа.</p>
          </li>
          <li className="rounded-2xl bg-tint/60 p-4">
            <p className="font-semibold text-heading">Платите бонусами</p>
            <p className="mt-1 text-body/70">При оформлении можно оплатить до {num(loyalty.max_redeem_percent)}% стоимости товаров. 1 бонус = 1 сом.</p>
          </li>
          <li className="rounded-2xl bg-tint/60 p-4">
            <p className="font-semibold text-heading">Всего накоплено</p>
            <p className="mt-1 text-body/70">{formatMoney(loyalty.lifetime_earned).replace(" сом.", "")} бонусов за всё время.</p>
          </li>
        </ul>

        <div>
          <h3 className="mb-2 font-semibold text-heading">История операций</h3>
          {txs.length === 0 ? (
            <p className="text-body/60">Пока операций нет. Бонусы появятся после первого доставленного заказа.</p>
          ) : (
            <ul className="divide-y divide-heading/10">
              {txs.map((t, i) => {
                const plus = Number(t.amount) > 0;
                return (
                  <li key={`${t.created_at}-${i}`} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="font-medium text-heading">{KIND[t.kind] ?? t.kind}</p>
                      <p className="truncate text-xs text-body/60">{t.note} · {formatDay(t.created_at)}</p>
                    </div>
                    <span className={`shrink-0 font-semibold ${plus ? "text-brand" : "text-body"}`}>
                      {plus ? "+" : "−"}{num(Math.abs(t.amount))}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
