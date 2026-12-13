// Реквизиты печатной формы (store_settings.print_form). Видны только сотрудникам.
export const PRINT_DEFAULTS = {
  legal_name: "", tax_id: "", bank: "", account: "", address: "",
  director: "", accountant: "", footer: "", copies_note: "", show_signatures: true,
};

export async function getPrintForm(supabase) {
  const [{ data: pf }, { data: info }] = await Promise.all([
    supabase.from("store_settings").select("value").eq("key", "print_form").maybeSingle(),
    supabase.from("store_settings").select("value").eq("key", "store_info").maybeSingle(),
  ]);
  return { form: { ...PRINT_DEFAULTS, ...(pf?.value ?? {}) }, store: info?.value ?? {} };
}
