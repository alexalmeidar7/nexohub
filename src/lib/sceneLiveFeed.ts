import { supabase } from "@/integrations/supabase/client";
import type { SceneLive } from "./sceneLayers";
import { startPublicCenarioPoll } from "./publicCenarioPoll";

const timezone = "America/Sao_Paulo";
const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: timezone, weekday: "long" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
type Listener = (data: SceneLive) => void;
type Feed = { listeners: Set<Listener>; data?: SceneLive; stop?: () => void; controller: AbortController };
const feeds = new Map<string, Feed>();

async function refresh(uid: string, feed: Feed): Promise<boolean> {
  const now = new Date();
  const day = dayFormat.format(now).replace(/-feira$/, "");
  const params = new URLSearchParams({
    uid,
    date: dateFormat.format(now),
    day: day.charAt(0).toUpperCase() + day.slice(1),
    time: timeFormat.format(now),
  });
  try {
    const { data, error } = await supabase.functions.invoke(`public-cenario-data?${params}`, { method: "GET", signal: feed.controller.signal });
    if (error || !data?.ok) return false;
    if (feeds.get(uid) === feed) {
      feed.data = data;
      for (const listener of feed.listeners) listener(data);
    }
    return true;
  } catch {
    return false; // Preserve the most recent valid state.
  }
}

export function subscribeSceneLive(uid: string, listener: Listener) {
  let feed = feeds.get(uid);
  if (!feed) {
    const created: Feed = { listeners: new Set([listener]), controller: new AbortController() };
    feeds.set(uid, created);
    created.stop = startPublicCenarioPoll(() => refresh(uid, created));
    feed = created;
  } else {
    feed.listeners.add(listener);
    if (feed.data) listener(feed.data);
  }
  const subscribed = feed;
  return () => {
    subscribed.listeners.delete(listener);
    if (subscribed.listeners.size || feeds.get(uid) !== subscribed) return;
    feeds.delete(uid);
    subscribed.stop?.();
    subscribed.controller.abort();
  };
}
