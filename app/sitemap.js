import { createClient } from "@supabase/supabase-js";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const dynamic = "force-dynamic";

// Публичные страницы: [путь, приоритет, частота обновления]. Кабинет, корзина, оформление и админка в карту не входят.
const STATIC = [
  ["", 1, "daily"],
  ["/catalog", 0.9, "daily"],
  ["/categories", 0.8, "weekly"],
  ["/reviews", 0.6, "weekly"],
  ["/about", 0.5, "monthly"],
  ["/contacts", 0.6, "monthly"],
  ["/faq", 0.5, "monthly"],
  ["/offer", 0.3, "yearly"],
  ["/privacy-policy", 0.3, "yearly"],
  ["/terms", 0.3, "yearly"],
  ["/login", 0.3, "yearly"],
  ["/register", 0.4, "yearly"],
  ["/forgot-password", 0.2, "yearly"],
];

export default async function sitemap() {
  const entries = STATIC.map(([path, priority, changeFrequency]) => ({ url: `${siteUrl}${path}`, changeFrequency, priority }));

  try {
    // Анонимный клиент без cookies: sitemap строится только из публичных данных
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      auth: { persistSession: false },
    });
    const [{ data: products }, { data: categories }] = await Promise.all([
      supabase.from("product_catalog").select("slug,created_at").limit(5000),
      supabase.from("categories").select("slug").limit(500),
    ]);
    for (const p of products ?? [])
      entries.push({ url: `${siteUrl}/product/${p.slug}`, lastModified: p.created_at, changeFrequency: "daily", priority: 0.7 });
    for (const c of categories ?? [])
      entries.push({ url: `${siteUrl}/catalog?category=${c.slug}`, changeFrequency: "weekly", priority: 0.7 });
  } catch {
    // Без доступа к базе отдаём статическую часть
  }
  return entries;
}
