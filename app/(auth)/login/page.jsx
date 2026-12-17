import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/utils/safe-redirect";
import PhoneAuthForm from "@/components/auth/PhoneAuthForm";
import SocialButtons from "@/components/auth/SocialButtons";
import { enabledOAuthProviders } from "@/lib/auth/providers";

export const metadata = { title: "Вход", robots: { index: false } };

export default async function LoginPage({ searchParams }) {
  const next = safeNext(searchParams?.next);
  const {
    data: { user },
  } = await createClient().auth.getUser();
  if (user) redirect(next);

  const notice =
    searchParams?.error === "callback"
      ? "Не удалось выполнить вход: ссылка недействительна или устарела. Попробуйте ещё раз."
      : "";
  const registerHref = `/register${next && next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <>
      <h1 className="mb-2 text-center font-display text-3xl font-bold text-heading">Вход</h1>
      {notice && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">{notice}</p>}
      <PhoneAuthForm
        mode="login"
        next={next}
        intro={<p className="mb-6 text-center text-sm text-body/70">Введите номер телефона — мы пришлём код в SMS.</p>}
        extras={
          <>
            <SocialButtons next={next} providers={enabledOAuthProviders()} />
            <p className="mt-6 text-center text-sm text-body/70">
              Нет аккаунта? <Link href={registerHref} className="font-semibold text-brand hover:underline">Зарегистрироваться</Link>
            </p>
            <p className="mt-3 text-center text-xs text-body/50">
              Сотрудникам и клиентам, зарегистрированным по почте:{" "}
              <Link href="/login/staff" className="underline hover:text-brand">вход по почте</Link>
            </p>
          </>
        }
      />
    </>
  );
}
