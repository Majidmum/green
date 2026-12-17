import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ProfileForm from "@/components/account/ProfileForm";
import PasswordForm from "@/components/account/PasswordForm";
import AddressManager from "@/components/account/AddressManager";
import SignOutButton from "@/components/account/SignOutButton";
import BonusCard from "@/components/account/BonusCard";
import { getMyLoyalty } from "@/lib/data/loyalty";
import { formatTjPhone } from "@/lib/utils/phone";

export const metadata = { title: "Профиль", robots: { index: false } };

function Section({ title, children }) {
  return (
    <section className="card p-4 sm:p-6">
      <h2 className="mb-4 font-display text-lg font-bold text-heading sm:text-xl">{title}</h2>
      {children}
    </section>
  );
}

export default async function ProfilePage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/profile");

  const [{ data: profile, error: e1 }, { data: addresses, error: e2 }] = await Promise.all([
    supabase.from("profiles").select("full_name,phone,email").eq("id", user.id).maybeSingle(),
    supabase.from("addresses").select("id,label,city,street,house,apartment,entrance,floor,note,is_default")
      .eq("user_id", user.id).order("is_default", { ascending: false }).order("created_at", { ascending: false }),
  ]);
  if (e1 || e2) throw new Error(`Supabase: ${(e1 || e2).message}`);
  const loyalty = await getMyLoyalty(supabase);
  // Вход по SMS: номер привязан к аккаунту. Пароль есть только у тех, кто входит по почте.
  const loginPhone = user.phone ? formatTjPhone(user.phone) : "";
  const hasPassword = (user.app_metadata?.providers ?? []).includes("email");

  return (
    <div className="min-w-0 space-y-4 sm:space-y-6">
      <h1 className="font-display text-3xl font-bold sm:text-4xl text-heading">Профиль</h1>
      <BonusCard loyalty={loyalty} holder={profile?.full_name} />
      <Section title="Личные данные">
        <ProfileForm initial={{ full_name: profile?.full_name ?? "", phone: profile?.phone ?? "" }} email={profile?.email ?? user.email ?? ""} loginPhone={loginPhone} />
      </Section>
      <Section title="Адреса доставки"><AddressManager addresses={addresses ?? []} /></Section>
      {hasPassword && <Section title="Смена пароля"><PasswordForm /></Section>}
      <SignOutButton />
    </div>
  );
}
