export function localListenerBase(slug?: string) {
  return slug && /^[a-z0-9][a-z0-9-]{1,62}$/.test(slug) &&
    String(import.meta.env.VITE_HOUSEMIX_LISTENER_STATIONS ?? "").split(",").map(value => value.trim()).includes(slug)
    ? `/housemix-gateway/v1/stations/${slug}` : null;
}

export async function readLocalListenerPoll(base: string, owner: string, token?: string, kind: "poll" | "battle" | "quiz" = "poll") {
  const response = await fetch(base + "/listeners/active-" + kind, {
    cache:"no-store", redirect:"error", signal:AbortSignal.timeout(6000),
    headers:token ? {authorization:`Bearer ${token}`} : undefined,
  });
  if (!response.ok) throw Error("listener_poll_unavailable");
  const data = await response.json();
  if (data.userId !== owner) throw Error("listener_poll_scope");
  return data[kind];
}
