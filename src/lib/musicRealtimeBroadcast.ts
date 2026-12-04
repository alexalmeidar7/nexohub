import type { SupabaseClient, RealtimeChannel } from "@supabase/supabase-js";

type Client = Pick<SupabaseClient, "channel" | "removeChannel">;
type Listener = { onTrack: (event: any) => void; onStatus: (connected: boolean) => void };
type Entry = {
  listeners: Set<Listener>;
  channel?: RealtimeChannel;
  connected: boolean;
  closing: boolean;
};
const clients = new WeakMap<Client, Map<string, Entry>>();

/** Broadcast must retain its public station topic. Share one subscription and
 * release only after the last listener leaves; database changes use owned topics. */
export function acquireMusicBroadcast(
  db: Client, station: string, onTrack: Listener["onTrack"],
  onStatus: Listener["onStatus"] = () => {},
) {
  let entries = clients.get(db);
  if (!entries) { entries = new Map(); clients.set(db, entries); }
  const topic = `music-live-sync:${station}`;
  let entry = entries.get(topic);
  if (!entry) {
    entry = { listeners: new Set(), connected: false, closing: false };
    entries.set(topic, entry);
  }
  const current = entry;
  const listener = { onTrack, onStatus };
  current.listeners.add(listener);
  const status = (connected: boolean) => {
    current.connected = connected;
    for (const item of current.listeners) item.onStatus(connected);
  };
  const start = () => {
    if (current.closing || current.channel || !current.listeners.size) return;
    try {
      const channel = db.channel(topic);
      current.channel = channel;
      channel.on("broadcast", { event: "track_change" }, event => {
        if (current.channel !== channel) return;
        for (const item of current.listeners) item.onTrack(event);
      }).subscribe(value => {
        if (current.channel === channel) status(value === "SUBSCRIBED");
      });
    } catch (error) {
      status(false);
      console.warn("[music-live-sync] Broadcast unavailable; using existing fallback", error);
    }
  };
  onStatus(current.connected);
  start();
  return {
    async send(payload: Record<string, unknown>) {
      try {
        await current.channel?.send({ type: "broadcast", event: "track_change", payload });
      } catch { /* The committed dashboard snapshot remains the fallback. */ }
    },
    release() {
      if (!current.listeners.delete(listener) || current.listeners.size || current.closing) return;
      const channel = current.channel;
      current.channel = undefined;
      current.connected = false;
      if (!channel) { entries.delete(topic); return; }
      current.closing = true;
      // A remount during unsubscribe waits for the old channel to be removed.
      void Promise.resolve().then(() => db.removeChannel(channel)).catch(error => {
        console.warn("[music-live-sync] Broadcast cleanup failed", error);
      }).finally(() => {
        current.closing = false;
        if (current.listeners.size) start();
        else entries.delete(topic);
      });
    },
  };
}
