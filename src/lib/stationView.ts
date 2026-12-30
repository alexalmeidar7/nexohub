import type { PreviewRoom } from "./vmixPreviewSession";

type Ask = (operation: "vmix-view", value: unknown) => Promise<unknown>;
type Answer = { cursor: number; host: { id: string; name: string } | null; notes: Record<string, unknown>[] };
/** Only finds the way between two networks; the picture never passes by these. Inside the station it is not even used. */
export const ICE: RTCIceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];

/** The preview of one vMix Control for the others, by the station's own server. */
export class StationView implements PreviewRoom {
  readonly actorId = crypto.randomUUID();
  state: { available: boolean; hostId: string | null } = { available: false, hostId: null };
  hostName = ""; supported = true;
  private listeners = new Set<() => void>(); private media = new Set<(message: any) => void>(); private closed = false; private beat = 0; private showing = false;
  constructor(private ask: Ask) { void this.follow(); }
  private async follow() {
    let since = 0;
    while (!this.closed) {
      try {
        const value = await this.ask("vmix-view", { op: "read", actor: this.actorId, since }) as Answer; if (this.closed) return;
        const first = since === 0; since = value.cursor;
        const hostId = value.host?.id ?? null; this.hostName = value.host?.name ?? "";
        if (hostId !== this.state.hostId) { this.state = { available: Boolean(hostId), hostId }; this.tell(); }
        if (!first) for (const note of value.notes) this.media.forEach(listener => listener(note));
      } catch (error) {
        // A principal of an earlier version.
        if (/404|not_found/.test(String(error))) { this.supported = false; this.tell(); await new Promise(done => setTimeout(done, 60_000)); }
        else await new Promise(done => setTimeout(done, 3000));
      }
    }
  }
  private tell() { this.listeners.forEach(listener => listener()); }
  listen(callback: () => void) { this.listeners.add(callback); callback(); return () => { this.listeners.delete(callback); }; }
  listenMedia(callback: (message: any) => void) { this.media.add(callback); return () => { this.media.delete(callback); }; }
  sendMedia(message: object) { const to = (message as { target?: string }).target ?? null; return this.ask("vmix-view", { op: "post", actor: this.actorId, to, body: { ...message, sender: this.actorId, at: Date.now() } }).catch(() => null); }
  async show(name: string) {
    await this.ask("vmix-view", { op: "post", actor: this.actorId, host: true, name }); this.showing = true;
    window.clearInterval(this.beat); this.beat = window.setInterval(() => void this.ask("vmix-view", { op: "post", actor: this.actorId, host: true, name }).catch(() => {}), 4000);
  }
  async hide() { window.clearInterval(this.beat); if (!this.showing) return; this.showing = false; await this.ask("vmix-view", { op: "post", actor: this.actorId, host: false }).catch(() => {}); }
  close() { void this.hide(); this.closed = true; this.listeners.clear(); this.media.clear(); }
  /** The same room with only the notes of one of who watches: each one has a connection of its own. */
  forViewer(viewer: string, first: object): PreviewRoom {
    return { actorId: this.actorId, state: { available: true, hostId: this.actorId }, listen: () => () => {}, sendMedia: message => (message as { kind?: string }).kind === "status" ? Promise.resolve(null) : this.sendMedia({ ...message, target: viewer }),
      listenMedia: callback => { const off = this.listenMedia(note => { if (note.sender === viewer) callback(note); }); queueMicrotask(() => callback(first)); return off; } };
  }
}
