/**
 * In-memory signal for successful-or-attempted REST writes made by this window's
 * Supabase client. Screens that keep a longer read cache (for example the program
 * grid with embedded artwork) drop it here, so their own edits are never hidden.
 */
type Listener = (table: string) => void;
const listeners = new Set<Listener>();

export function onRestWrite(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function notifyRestWrite(table: string) {
  for (const listener of [...listeners]) {
    try { listener(table); } catch (error) { console.warn("REST write listener", error); }
  }
}
