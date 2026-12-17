import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/utils/safe-redirect";
import PhoneAuthForm from "@/components/auth/PhoneAuthForm";
import SocialButtons from "@/components/auth/SocialButtons";
import { enabledOAuthProviders } from "@/lib/auth/providers";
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
  const loginHref = `/login${next && next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <>
      <h1 className="mb-2 text-center font-display text-3xl font-bold text-heading">Регистрация</h1>
      <PhoneAuthForm
        mode="register"
        next={next}
        intro={
          <>
            <p className="mb-6 text-center text-sm text-body/70">Укажите имя и номер телефона — мы пришлём код в SMS.</p>
            {firstPercent > 0 && (
              <p className="mb-5 rounded-2xl bg-tint px-4 py-3 text-center text-sm font-medium text-heading">
                🎁 Скидка {firstPercent}% на первый заказ после регистрации
              </p>
            )}
          </>
        }
        extras={
          <>
            <SocialButtons next={next} providers={enabledOAuthProviders()} />
            <p className="mt-6 text-center text-sm text-body/70">
              Уже есть аккаунт? <Link href={loginHref} className="font-semibold text-brand hover:underline">Войти</Link>
            </p>
          </>
        }
      />
    </>
  );
}
