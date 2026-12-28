import { badHeadline, cleanHeadline, headlineFrom } from "./newsText";
import { invokeWeatherFunction } from "./weatherService";

/**
 * Local mode: what the screens asked of the old server's functions, live channels and video library, done on this
 * computer. Whatever has no equivalent answers with a plain message, never with a silent wait.
 */
type Answer = { data: unknown; error: { message: string } | null };
const fail = (message: string): Answer => ({ data: null, error: { message } });
export const NO_AI = "A produção automática de texto não está disponível no modo local.";

export async function localFunction(name: string, body: Record<string, unknown>): Promise<Answer> {
  const feed = window.houseMixDesktop?.tickerFeed;
  if (name === "fetch-weather") return invokeWeatherFunction(body);
  if (name === "fetch-rss-titles") {
    const result = await feed?.("rss", String(body.url ?? ""));
    return result?.titles?.length ? { data: { ok: true, titles: result.titles, via: "desktop" }, error: null }
      : fail("Notícias indisponíveis. Confira o endereço e a internet.");
  }
  if (name === "fetch-rss") {
    if (typeof body.url !== "string" || !body.url) return fail(NO_AI);
    // The page as a person sees it, in a hidden window: title, whole text and the photo of the article.
    const read0 = await (feed as unknown as ((kind: string, value: string) => Promise<{ ok: boolean; title?: string; site?: string; description?: string; text?: string; images?: string[] }>) | undefined)?.("article", body.url).catch(() => null);
    if (read0?.ok && (read0.title || (read0.text?.length ?? 0) > 200)) {
      const title = headlineFrom(cleanHeadline(read0.title ?? "", read0.site, body.url), read0.text ?? "");
      return { data: { ok: true, content: "", title, description: read0.description ?? "", summary: read0.description || (read0.text ?? "").split("\n")[0].slice(0, 300), image: read0.images?.[0] ?? "", journalisticText: read0.text || null }, error: null };
    }
    const page = await feed?.("page", body.url);
    if (!page?.ok || !page.content) return fail("Não foi possível abrir esse link. Confira o endereço e a internet.");
    const meta = new DOMParser().parseFromString(page.content, "text/html");
    const read = (...names: string[]) => names.map(key => meta.querySelector(`meta[property="${key}"],meta[name="${key}"]`)?.getAttribute("content")?.trim()).find(Boolean) ?? "";
    const title = cleanHeadline(read("og:title", "twitter:title") || meta.querySelector("h1")?.textContent || meta.title || "", read("og:site_name"), body.url);
    return { data: { ok: true, content: page.content, title: badHeadline(title) ? "" : title, image: read("og:image", "twitter:image"), description: read("og:description", "twitter:description", "description"), summary: null, journalisticText: null }, error: null };
  }
  // No link shortener without the server: the message keeps the full links.
  if (name === "format-whatsapp") return { data: { shortened: Array.isArray(body.urls) ? body.urls : [] }, error: null };
  return fail("Esta função não está disponível no modo local.");
}

type Handler = { type: string; event: string; callback: (message: Record<string, unknown>) => void };
/** Live channel between the windows of this computer (Cenário Interativo and its screen): broadcast and presence. */
export class LocalChannel {
  private bus: BroadcastChannel;
  private handlers: Handler[] = [];
  private present = new Map<string, { key: string; meta: unknown }>();
  private self = crypto.randomUUID();
  private tracked?: unknown;
  private key: string;
  constructor(name: string, options?: { config?: { presence?: { key?: string } } }) {
    this.key = options?.config?.presence?.key ?? this.self;
    // The screens add the time to some names; both sides must meet on the same one.
    this.bus = new BroadcastChannel("housemix-channel:" + name.replace(/-\d{13}$/, ""));
    this.bus.onmessage = ({ data }) => {
      if (data?.kind === "broadcast") this.emit("broadcast", data.event, { event: data.event, payload: data.payload });
      if (data?.kind === "present") {
        const fresh = !this.present.has(data.id);
        this.present.set(data.id, { key: data.key, meta: data.meta });
        if (fresh) {
          if (this.tracked !== undefined) this.announce();
          this.emit("presence", "join", { key: data.key, newPresences: [data.meta] });
        }
        this.emit("presence", "sync", {});
      }
      if (data?.kind === "gone" && this.present.delete(data.id)) {
        if (![...this.present.values()].some(item => item.key === data.key)) this.emit("presence", "leave", { key: data.key, leftPresences: [] });
        this.emit("presence", "sync", {});
      }
    };
    window.addEventListener("pagehide", this.leave);
  }
  private emit(type: string, event: string, message: Record<string, unknown>) {
    for (const item of this.handlers) if (item.type === type && (item.event === event || item.event === "*")) item.callback(message);
  }
  private announce() { this.bus.postMessage({ kind: "present", id: this.self, key: this.key, meta: this.tracked }); }
  private leave = () => { try { this.bus.postMessage({ kind: "gone", id: this.self, key: this.key }); } catch { /* closed */ } };
  on(type: string, filter: { event: string }, callback: Handler["callback"]) { this.handlers.push({ type, event: filter.event, callback }); return this; }
  subscribe(notify?: (status: string) => void) { queueMicrotask(() => notify?.("SUBSCRIBED")); return this; }
  async send(message: { type: string; event: string; payload?: unknown }) {
    if (message.type === "broadcast") this.bus.postMessage({ kind: "broadcast", event: message.event, payload: message.payload });
    return "ok";
  }
  async track(meta: unknown) { this.tracked = meta; this.present.set(this.self, { key: this.key, meta }); this.announce(); this.emit("presence", "sync", {}); return "ok"; }
  async untrack() { this.tracked = undefined; this.present.delete(this.self); this.leave(); return "ok"; }
  presenceState() {
    const state: Record<string, unknown[]> = {};
    for (const { key, meta } of this.present.values()) (state[key] ??= []).push(meta);
    return state;
  }
  async unsubscribe() { this.leave(); window.removeEventListener("pagehide", this.leave); this.handlers = []; this.bus.close(); return "ok"; }
}

/** Saved videos of the video editor, on this computer's disk (the browser's own store). */
export const VIDEO_BUCKET = "video-editor-media";
function videoStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("housemix-video-library", 1);
    open.onupgradeneeded = () => { open.result.createObjectStore("files"); };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result, transaction = database.transaction("files", mode), work = run(transaction.objectStore("files"));
      transaction.oncomplete = () => { database.close(); resolve(work.result); };
      transaction.onerror = transaction.onabort = () => { database.close(); reject(transaction.error); };
    };
  });
}
const message = (problem: unknown) => ({ message: problem instanceof Error ? problem.message : "Não foi possível guardar o vídeo neste computador." });
export const videoBucket = {
  upload: async (path: string, file: Blob) => {
    try { await videoStore("readwrite", store => store.put(file, path)); return { data: { path }, error: null }; }
    catch (problem) { return { data: null, error: message(problem) }; }
  },
  createSignedUrl: async (path: string) => {
    try {
      const file = await videoStore<Blob | undefined>("readonly", store => store.get(path));
      return file ? { data: { signedUrl: URL.createObjectURL(file) }, error: null } : { data: null, error: { message: "O vídeo não está neste computador." } };
    } catch (problem) { return { data: null, error: message(problem) }; }
  },
  remove: async (paths: string[]) => {
    try { for (const path of paths) await videoStore("readwrite", store => store.delete(path)); return { data: [], error: null }; }
    catch (problem) { return { data: null, error: message(problem) }; }
  },
};
