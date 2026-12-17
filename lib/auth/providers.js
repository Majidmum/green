// Какие кнопки «Продолжить с …» показывать клиентам. Включаются переменной AUTH_OAUTH_PROVIDERS (например, google,facebook)
// уже после того, как провайдер настроен в Supabase: иначе кнопка вела бы на страницу с ошибкой.
export const OAUTH_PROVIDERS = [
  { id: "google", label: "Продолжить с Google" },
  { id: "facebook", label: "Продолжить с Facebook" },
];

export function enabledOAuthProviders(env = process.env) {
  const wanted = String(env.AUTH_OAUTH_PROVIDERS ?? "").toLowerCase().split(/[\s,;]+/).filter(Boolean);
  return OAUTH_PROVIDERS.filter((p) => wanted.includes(p.id));
}
