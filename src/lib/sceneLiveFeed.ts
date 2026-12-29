import { stationZone } from "@/lib/stationZone";
import { supabase } from "@/integrations/supabase/client";
import type { SceneLive } from "./sceneLayers";

const FEED_INTERVAL_MS = 8_000;
const dateFormat = (timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
const dayFormat = (timezone: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: timezone, weekday: "long" });
const timeFormat = (timezone: string) => new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
type Listener = (data: SceneLive) => void;
type Feed = { listeners: Set<Listener>; data?: SceneLive; timer?: ReturnType<typeof setTimeout>; controller: AbortController };
const feeds = new Map<string, Feed>();

async function refresh(uid: string, feed: Feed) {
  const started = Date.now();
  try {
    const now = new Date(started), zone = stationZone();
    const day = dayFormat(zone).format(now).replace(/-feira$/, "");
    const params = new URLSearchParams({
      uid,
      date: dateFormat(zone).format(now),
      day: day.charAt(0).toUpperCase() + day.slice(1),
      time: timeFormat(zone).format(now),
    });
    const { data, error } = await supabase.functions.invoke(`public-cenario-data?${params}`, { method: "GET", signal: feed.controller.signal });
    if (feeds.get(uid) === feed && !error && data?.ok) {
      feed.data = data;
      for (const listener of feed.listeners) listener(data);
    }
  } catch { /* Preserve the most recent valid state. */ }
  finally {
    if (feeds.get(uid) === feed) {
      const delay = Math.max(250, FEED_INTERVAL_MS - (Date.now() - started));
      feed.timer = setTimeout(() => void refresh(uid, feed), delay);
    }
  }
}

export function subscribeSceneLive(uid: string, listener: Listener) {
  let feed = feeds.get(uid);
  if (!feed) {
    feed = { listeners: new Set([listener]), controller: new AbortController() };
    feeds.set(uid, feed);
    void refresh(uid, feed);
  } else {
    feed.listeners.add(listener);
    if (feed.data) listener(feed.data);
  }
  const subscribed = feed;
  return () => {
    subscribed.listeners.delete(listener);
    if (subscribed.listeners.size || feeds.get(uid) !== subscribed) return;
    feeds.delete(uid);
    clearTimeout(subscribed.timer);
    subscribed.controller.abort();
  };
}
