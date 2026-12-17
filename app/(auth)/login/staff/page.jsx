import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/utils/safe-redirect";
import LoginForm from "@/components/auth/LoginForm";

export const metadata = { title: "Вход по почте", robots: { index: false } };

// Вход по почте и паролю: для сотрудников (администратор, руководитель) и клиентов,
// которые регистрировались по почте до перехода на вход по SMS.
export default async function StaffLoginPage({ searchParams }) {
  const next = safeNext(searchParams?.next);
  const {
    data: { user },
  } = await createClient().auth.getUser();
  if (user) redirect(next);

  return (
    <>
      <h1 className="mb-2 text-center font-display text-3xl font-bold text-heading">Вход по почте</h1>
      <p className="mb-6 text-center text-sm text-body/70">Для сотрудников магазина и клиентов, зарегистрированных по почте.</p>
      <LoginForm next={next} />
      <p className="mt-4 text-center text-sm text-body/70">
        <Link href="/login" className="font-semibold text-brand hover:underline">← Войти по номеру телефона</Link>
      </p>
    </>
  );
}
