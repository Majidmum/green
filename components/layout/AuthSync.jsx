"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { useCart } from "@/store/cart";
import { useFavorites } from "@/store/favorites";

// Привязывает корзину и избранное к аккаунту:
// • выход из аккаунта — корзина, промокод и избранное очищаются (на общем устройстве их не увидит следующий человек);
// • вход под другим пользователем — корзина предыдущего не переносится;
// • товары, выбранные гостем до входа, остаются и становятся корзиной вошедшего.
export default function AuthSync() {
  useEffect(() => {
    const supabase = createClient();
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const uid = session?.user?.id ?? null;
      const cart = useCart.getState();
      const fav = useFavorites.getState();

      if (!uid) {
        // Вышли (или сессия закончилась): корзина бывшего клиента не должна остаться
        if (event === "SIGNED_OUT" || cart.ownerId) cart.reset();
        if (fav.userId) useFavorites.setState({ ids: [], loaded: false, userId: null });
        return;
      }
      if (cart.ownerId && cart.ownerId !== uid) cart.reset();
      if (useCart.getState().ownerId !== uid) useCart.setState({ ownerId: uid });
      if (fav.userId !== uid) fav.load();
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return null;
}
