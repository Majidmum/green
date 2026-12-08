import { createClient } from "@/lib/supabase/server";
import CartView from "@/components/cart/CartView";
import { firstOrderPercent, getFirstOrderInfo } from "@/lib/data/first-order";

export const metadata = { title: "Корзина", robots: { index: false } };

export default async function CartPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const firstPercent = firstOrderPercent(await getFirstOrderInfo(supabase));

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <h1 className="mb-6 font-display text-3xl font-bold sm:mb-8 sm:text-4xl text-heading">Корзина</h1>
      <CartView isLoggedIn={Boolean(user)} firstOrderPercent={firstPercent} />
    </div>
  );
}
