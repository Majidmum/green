"use client";

import { useState, useTransition } from "react";
import { Check, Plus, Trash2, X } from "lucide-react";
import { saveSetting, sendTestSms } from "@/app/admin/settings/actions";

function Section({ title, hint, children }) {
  return (
    <section className="card space-y-4 p-5">
      <div><h2 className="font-display text-lg font-bold text-heading">{title}</h2>{hint && <p className="mt-0.5 text-xs text-body/60">{hint}</p>}</div>
      {children}
    </section>
  );
}

function SaveBar({ onSave, pending, msg }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn-primary !py-2.5" disabled={pending} onClick={onSave}>{pending ? "Сохраняем…" : "Сохранить"}</button>
      {msg && <span className={`text-sm ${msg.ok ? "text-heading" : "text-rose-600"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</span>}
    </div>
  );
}

function useSaver(key, getValue) {
  const [msg, setMsg] = useState(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    setMsg(null);
    const r = await saveSetting(key, getValue());
    setMsg(r.ok ? { ok: true, text: "Сохранено" } : { ok: false, text: r.error });
  });
  return { msg, pending, save };
}

const INFO = [["name", "Название"], ["phone", "Телефон"], ["whatsapp", "WhatsApp"], ["telegram", "Telegram"], ["email", "Email"], ["address", "Адрес"], ["working_hours", "Часы работы"], ["city", "Город"]];

function StoreInfo({ initial }) {
  const [v, setV] = useState({ name: "", phone: "", whatsapp: "", telegram: "", email: "", address: "", working_hours: "", city: "", ...initial });
  const { msg, pending, save } = useSaver("store_info", () => v);
  return (
    <Section title="Контакты магазина" hint="Показываются в шапке, футере и на странице «Контакты».">
      <div className="grid gap-4 sm:grid-cols-2">
        {INFO.map(([k, l]) => (
          <div key={k}><label htmlFor={`si-${k}`} className="mb-1.5 block text-sm font-medium">{l}</label><input id={`si-${k}`} className="input" value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></div>
        ))}
      </div>
      <SaveBar onSave={save} pending={pending} msg={msg} />
    </Section>
  );
}

const PF = [["legal_name", "Юридическое название"], ["tax_id", "ИНН"], ["bank", "Банк"], ["account", "Расчётный счёт"], ["address", "Юридический адрес"], ["director", "Руководитель (ФИО)"], ["accountant", "Бухгалтер / кладовщик (ФИО)"]];

function PrintForm({ initial }) {
  const [v, setV] = useState({ legal_name: "", tax_id: "", bank: "", account: "", address: "", director: "", accountant: "", footer: "", copies_note: "", show_signatures: true, ...initial });
  const { msg, pending, save } = useSaver("print_form", () => ({ ...v, show_signatures: Boolean(v.show_signatures) }));
  return (
    <Section title="Печатная форма накладной" hint="Реквизиты и подписи на товарной накладной (отгрузки B2B) и накладной заказа. Не публикуются на сайте — видны только сотрудникам.">
      <div className="grid gap-4 sm:grid-cols-2">
        {PF.map(([k, l]) => (
          <div key={k}><label htmlFor={`pf-${k}`} className="mb-1.5 block text-sm font-medium">{l}</label><input id={`pf-${k}`} className="input" value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></div>
        ))}
      </div>
      <div><label htmlFor="pf-footer" className="mb-1.5 block text-sm font-medium">Текст под таблицей</label><textarea id="pf-footer" rows={2} className="input" value={v.footer ?? ""} onChange={(e) => setV({ ...v, footer: e.target.value })} /></div>
      <div><label htmlFor="pf-copies" className="mb-1.5 block text-sm font-medium">Примечание внизу (например, «Накладная составлена в 2 экземплярах»)</label><input id="pf-copies" className="input" value={v.copies_note ?? ""} onChange={(e) => setV({ ...v, copies_note: e.target.value })} /></div>
      <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="h-4 w-4 accent-brand" checked={Boolean(v.show_signatures)} onChange={(e) => setV({ ...v, show_signatures: e.target.checked })} />
        Показывать блок подписей и места для печати
      </label>
      <SaveBar onSave={save} pending={pending} msg={msg} />
    </Section>
  );
}

function Slots({ initial }) {
  const [list, setList] = useState(initial.length ? initial : ["09:00–12:00"]);
  const { msg, pending, save } = useSaver("time_slots", () => list.map((x) => x.trim()).filter(Boolean));
  return (
    <Section title="Интервалы доставки" hint="Клиент выбирает интервал при оформлении заказа. Формат: 09:00–12:00.">
      <div className="space-y-2">
        {list.map((x, i) => (
          <div key={i} className="flex gap-2">
            <input className="input max-w-xs" value={x} onChange={(e) => setList(list.map((y, j) => (j === i ? e.target.value : y)))} aria-label={`Интервал ${i + 1}`} />
            <button type="button" className="rounded-full p-2.5 text-rose-600 hover:bg-rose-50 disabled:opacity-30" disabled={list.length === 1} aria-label="Удалить интервал" onClick={() => setList(list.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
          </div>
        ))}
        <button type="button" className="btn-outline !py-2" onClick={() => setList([...list, ""])}><Plus size={15} /> Добавить интервал</button>
      </div>
      <SaveBar onSave={save} pending={pending} msg={msg} />
    </Section>
  );
}

function FirstOrder({ initial }) {
  const [v, setV] = useState({ enabled: true, percent: 20, ...initial });
  const { msg, pending, save } = useSaver("first_order", () => ({
    enabled: Boolean(v.enabled),
    percent: Number(String(v.percent).replace(",", ".")),
  }));
  return (
    <Section title="Скидка на первый заказ" hint="Новый клиент получает скидку на первый заказ: % от суммы товаров (без доставки). С промокодом не суммируется — действует более выгодная. Если первый заказ отменён, скидка снова доступна.">
      <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="h-4 w-4 accent-brand" checked={Boolean(v.enabled)} onChange={(e) => setV({ ...v, enabled: e.target.checked })} />
        Акция включена
      </label>
      <div className="max-w-xs">
        <label htmlFor="fo-percent" className="mb-1.5 block text-sm font-medium">Скидка, %</label>
        <input id="fo-percent" inputMode="decimal" className="input" value={v.percent} onChange={(e) => setV({ ...v, percent: e.target.value })} />
      </div>
      <SaveBar onSave={save} pending={pending} msg={msg} />
    </Section>
  );
}

function Loyalty({ initial }) {
  const [v, setV] = useState({ enabled: true, earn_percent: 3, max_redeem_percent: 30, ...initial });
  const { msg, pending, save } = useSaver("loyalty", () => ({
    enabled: Boolean(v.enabled),
    earn_percent: Number(String(v.earn_percent).replace(",", ".")),
    max_redeem_percent: Number(String(v.max_redeem_percent).replace(",", ".")),
  }));
  return (
    <Section title="Бонусная программа" hint="Бонусная карта клиента в профиле. Начисление — после статуса «Доставлен»; 1 бонус = 1 сом. Изменения действуют на новые заказы.">
      <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="h-4 w-4 accent-brand" checked={Boolean(v.enabled)} onChange={(e) => setV({ ...v, enabled: e.target.checked })} />
        Программа включена
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="lo-earn" className="mb-1.5 block text-sm font-medium">Начислять, % от суммы товаров</label>
          <input id="lo-earn" inputMode="decimal" className="input" value={v.earn_percent} onChange={(e) => setV({ ...v, earn_percent: e.target.value })} />
        </div>
        <div>
          <label htmlFor="lo-max" className="mb-1.5 block text-sm font-medium">Списывать не больше, % от суммы товаров</label>
          <input id="lo-max" inputMode="decimal" className="input" value={v.max_redeem_percent} onChange={(e) => setV({ ...v, max_redeem_percent: e.target.value })} />
        </div>
      </div>
      <SaveBar onSave={save} pending={pending} msg={msg} />
    </Section>
  );
}

function SmsCheck({ status }) {
  const [phone, setPhone] = useState("");
  const [msg, setMsg] = useState(null);
  const [pending, start] = useTransition();
  const send = () => start(async () => {
    setMsg(null);
    const r = await sendTestSms({ phone });
    setMsg(r.ok ? { ok: true, text: "SMS отправлено. Проверьте телефон." } : { ok: false, text: r.error });
  });
  const oauthOn = (status.oauth ?? []).length > 0;
  const rows = [
    ["SMS-сервис OsonSMS (логин, токен, имя отправителя)", status.ok, status.problem],
    ["Секрет SMS-хука Supabase (SEND_SMS_HOOK_SECRET)", status.hookSecret, "Переменная не задана: Supabase не сможет отправлять коды клиентам."],
    [oauthOn ? `Кнопки входа на сайте: ${status.oauth.join(", ")}` : "Кнопки входа через Google и Facebook на сайте выключены", oauthOn, "Включаются переменной AUTH_OAUTH_PROVIDERS (google, facebook) после настройки в Supabase."],
  ];
  return (
    <Section title="Вход по SMS-коду" hint="Клиенты регистрируются и входят по коду из SMS. Подключение описано в README и в инструкции «Подключение входа по SMS, Google и Facebook».">
      <ul className="space-y-1.5 text-sm">
        {rows.map(([label, ok, problem]) => (
          <li key={label} className="flex items-start gap-2">
            {ok ? <Check size={16} className="mt-0.5 shrink-0 text-brand" /> : <X size={16} className="mt-0.5 shrink-0 text-rose-600" />}
            <span>{label}{!ok && <span className="block text-xs text-rose-600">{problem}</span>}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[14rem] flex-1">
          <label htmlFor="sms-test" className="mb-1.5 block text-sm font-medium">Тестовое SMS на номер</label>
          <div className="flex">
            <span className="flex items-center rounded-l-xl border border-r-0 border-heading/15 bg-page/60 px-3 text-sm font-medium text-body/70" aria-hidden="true">+992</span>
            <input id="sms-test" className="input !rounded-l-none" type="tel" inputMode="tel" placeholder="92 123 45 67" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        </div>
        <button type="button" className="btn-primary !py-2.5" disabled={pending || !phone.trim() || !status.ok} onClick={send}>{pending ? "Отправляем…" : "Отправить"}</button>
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "text-heading" : "text-rose-600"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
    </Section>
  );
}

function Legal({ slug, initial, label }) {
  const [v, setV] = useState({ title: initial?.title ?? label, body: initial?.body ?? "" });
  const { msg, pending, save } = useSaver(`page:${slug}`, () => v);
  const placeholder = /\[[А-ЯЁ ]*(ЗАПОЛНИТЬ|ТЕКСТ|УСЛОВИЯ)/i.test(v.body);
  return (
    <Section title={label} hint={`Страница /${slug}. Абзацы разделяйте пустой строкой.`}>
      {placeholder && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">В тексте остались заглушки в квадратных скобках — замените их реальными реквизитами и условиями, согласованными с юристом.</p>}
      <div><label htmlFor={`lg-${slug}-t`} className="mb-1.5 block text-sm font-medium">Заголовок</label><input id={`lg-${slug}-t`} className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></div>
      <div><label htmlFor={`lg-${slug}-b`} className="mb-1.5 block text-sm font-medium">Текст</label><textarea id={`lg-${slug}-b`} rows={10} className="input font-mono text-[13px]" value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></div>
      <SaveBar onSave={save} pending={pending} msg={msg} />
    </Section>
  );
}

export default function SettingsEditor({ storeInfo, printForm, slots, firstOrder, loyalty, pages, smsStatus }) {
  return (
    <div className="max-w-3xl space-y-5">
      <StoreInfo initial={storeInfo} />
      <PrintForm initial={printForm ?? {}} />
      <Slots initial={slots} />
      <FirstOrder initial={firstOrder} />
      <Loyalty initial={loyalty} />
      <SmsCheck status={smsStatus ?? { ok: false, problem: "", hookSecret: false, oauth: [] }} />
      <Legal slug="offer" label="Публичная оферта" initial={pages.offer} />
      <Legal slug="privacy-policy" label="Политика конфиденциальности" initial={pages["privacy-policy"]} />
      <Legal slug="terms" label="Условия использования" initial={pages.terms} />
      <Legal slug="delivery" label="Условия доставки и оплаты" initial={pages.delivery} />
    </div>
  );
}
