import { createClient } from "@/lib/supabase/server";
import PageHeader from "@/components/admin/PageHeader";
import SettingsEditor from "@/components/admin/SettingsEditor";
import { smsConfig } from "@/lib/sms";
import { enabledOAuthProviders } from "@/lib/auth/providers";

export const metadata = { title: "Настройки" };

export default async function SettingsPage() {
  const { data, error } = await createClient().from("store_settings").select("key,value");
  if (error) throw new Error(`Supabase: ${error.message}`);
  const map = Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
  // Только имена недостающих переменных, значения секретов в браузер не передаются
  const sms = smsConfig();
  const smsStatus = {
    ok: sms.ok,
    problem: sms.problem,
    hookSecret: Boolean(process.env.SEND_SMS_HOOK_SECRET),
    oauth: enabledOAuthProviders().map((p) => p.id),
  };
  return (
    <>
      <PageHeader title="Настройки и страницы" description="Контакты, реквизиты печатных форм, интервалы доставки, бонусная программа и юридические тексты. Реквизиты и условия не придуманы за вас — заполните их и согласуйте с юристом." />
      <SettingsEditor
        storeInfo={map.store_info ?? {}}
        slots={Array.isArray(map.time_slots) ? map.time_slots : []}
        printForm={map.print_form ?? {}}
        firstOrder={map.first_order ?? { enabled: true, percent: 20 }}
        loyalty={map.loyalty ?? { enabled: true, earn_percent: 3, max_redeem_percent: 30 }}
        smsStatus={smsStatus}
        pages={{ offer: map["page:offer"], "privacy-policy": map["page:privacy-policy"], terms: map["page:terms"], delivery: map["page:delivery"] }}
      />
    </>
  );
}
