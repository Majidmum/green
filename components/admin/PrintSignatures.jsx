// Нижняя часть печатной накладной: текст, подписи и место печати. Настраивается в «Настройки → Печатная форма».
export default function PrintSignatures({ form, left = "Отпустил", right = "Получил" }) {
  return (
    <div className="mt-8 break-inside-avoid text-sm">
      {form.footer && <p className="mb-6">{form.footer}</p>}
      {form.show_signatures && (
        <div className="grid grid-cols-2 gap-10">
          {[[left, form.accountant || form.director], [right, ""]].map(([role, name]) => (
            <div key={role}>
              <p className="font-semibold">{role}</p>
              <div className="mt-8 border-b border-black" />
              <p className="mt-1 text-xs">подпись{name ? ` / ${name}` : " / ФИО"}</p>
              <p className="mt-5 text-xs text-black/60">М.П.</p>
            </div>
          ))}
        </div>
      )}
      {form.copies_note && <p className="mt-6 text-xs text-black/70">{form.copies_note}</p>}
    </div>
  );
}
