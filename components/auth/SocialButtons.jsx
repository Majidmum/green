"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { translateAuthError } from "@/lib/utils/auth-errors";
import { safeNext } from "@/lib/utils/safe-redirect";

// Вход через аккаунт Google или Facebook. providers — включённые способы (lib/auth/providers.js);
// сами провайдеры настраиваются в Supabase (Authentication → Providers). Нет способов — ничего не показываем.
export default function SocialButtons({ next = "/", providers = [] }) {
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");

  async function signIn(provider) {
    setError("");
    setPending(provider);
    const target = safeNext(next);
    const { error: err } = await createClient().auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(target)}` },
    });
    if (err) {
      setPending("");
      setError(translateAuthError(err));
    }
    // При успехе браузер уходит на страницу провайдера
  }

  if (!providers.length) return null;
  return (
    <div className="mt-6 space-y-3">
      <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-body/40" role="separator">
        <span className="h-px flex-1 bg-heading/10" />
        или
        <span className="h-px flex-1 bg-heading/10" />
      </div>
      {providers.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => signIn(p.id)}
          disabled={Boolean(pending)}
          className="btn-outline w-full disabled:opacity-60"
        >
          {pending === p.id ? "Переходим…" : p.label}
        </button>
      ))}
      {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
    </div>
  );
}
