import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/utils/safe-redirect";
import RegisterForm from "@/components/auth/RegisterForm";
import { firstOrderPercent, getFirstOrderInfo } from "@/lib/data/first-order";

export const metadata = { title: "Регистрация", robots: { index: false } };

export default async function RegisterPage({ searchParams }) {
  const next = safeNext(searchParams?.next);
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect(next);
  const firstPercent = firstOrderPercent(await getFirstOrderInfo(supabase));

  return (
    <>
      <h1 className="mb-6 text-center font-display text-3xl font-bold text-heading">Регистрация</h1>
      {firstPercent > 0 && (
        <p className="mb-5 rounded-2xl bg-tint px-4 py-3 text-center text-sm font-medium text-heading">
          🎁 Скидка {firstPercent}% на первый заказ после регистрации
        </p>
      )}
      <RegisterForm next={next} />
    </>
  );
}
