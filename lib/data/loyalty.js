import "server-only";

// Данные бонусной карты текущего клиента (RPC my_loyalty). Если миграция 11 ещё не применена — null, страница не падает.
export async function getMyLoyalty(supabase) {
  const { data, error } = await supabase.rpc("my_loyalty");
  if (error || !data) return null;
  return data;
}
