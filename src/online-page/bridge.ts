/**
 * The House Mix screens in a browser, outside the station. They are the same screens of the program and talk to the same
 * local database, through the station's own address. This is the part of the program they use, without the files, the vMix
 * and the settings of the computer, which only exist inside the station.
 */
import "./shims/buffer";
import apiModule from "../../desktop/local-program-api.cjs";
import { saveAccess, stationUrl, type Saved } from "./access";

type Api = Record<string, (...args: unknown[]) => Promise<unknown>>;
const { createLocalProgramApi } = apiModule as unknown as { createLocalProgramApi: (env: Record<string, string>, request: typeof fetch, domain?: string) => Api };
type Station = { owner: string; sourceOwner: string; slug: string; name: string };
let station: Station | null = null;
export const onlineStation = () => station;

const ended = (error: unknown) => /invalid_local_session|session_expired/.test(String((error as Error)?.message ?? error));
export const removed = (error: unknown) => /invalid_device_credentials/.test(String((error as Error)?.message ?? error));
// The program's own address of an image becomes the one of this page.
const local = <T,>(value: T): T => { const text = JSON.stringify(value); return text?.includes("housemix://desktop/") ? JSON.parse(text.replace(/housemix:\/\/desktop\//g, "/")) as T : value; };

export async function openStation(access: Saved, onEnded: (removed: boolean) => void) {
  const base = stationUrl(access.host), device = { authorization: "Bearer " + access.key };
  const direct = async (path: string, token?: string, init: RequestInit = {}, ms = 20_000) => {
    const response = await fetch(base + path, { ...init, headers: { ...device, ...(token ? { "x-housemix-operator-session": token } : {}), ...init.headers }, signal: AbortSignal.timeout(ms) });
    if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error || "station_unavailable");
    return response;
  };
  const me = await (await direct("/v1/me")).json() as { device: { tenant_id: string } };
  const env = { HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true", HOUSEMIX_PROGRAMS_API_URL: base + "/", HOUSEMIX_PROGRAMS_DEVICE_KEY: access.key, HOUSEMIX_PROGRAMS_OWNER_ID: me.device.tenant_id };
  const programs = createLocalProgramApi(env, fetch), music = createLocalProgramApi(env, fetch, "music");

  // One session for all the screens, renewed by itself. A device removed in the station closes the page.
  let token = "", signing: Promise<string> | null = null, closed = false;
  const close = (gone: boolean) => { if (closed) return; closed = true; onEnded(gone); };
  const sign = () => signing ??= (async () => {
    try { token = (await programs.session({ resume: access.resume }) as { token: string }).token; return token; }
    catch (error) { if (ended(error) || removed(error)) close(removed(error)); throw error; }
  })().finally(() => { signing = null; });
  async function run<T>(work: (token: string) => Promise<T>): Promise<T> {
    const used = token || await sign();
    try { return local(await work(used)); }
    catch (error) {
      if (removed(error)) close(true);
      if (!ended(error)) throw error;
      if (token === used) token = "";
      return local(await work(token || await sign()));
    }
  }
  await sign();
  const binding = await run(used => programs.binding(used)) as { sourceOwner: string; slug: string; name?: string };
  station = { owner: me.device.tenant_id.toLowerCase(), sourceOwner: binding.sourceOwner, slug: binding.slug, name: binding.name || access.name };

  const photos = new Map<string, Promise<{ mime: string; bytes: ArrayBuffer }>>();
  const photo = (sha: string) => {
    if (!/^[a-f0-9]{64}$/.test(sha)) return Promise.reject(new Error("invalid_media_reference"));
    let job = photos.get(sha);
    if (!job) {
      job = run(async used => { const response = await direct("/v1/programs/media/" + sha, used, {}, 90_000); return { response }; })
        .then(async ({ response }) => ({ mime: response.headers.get("content-type")?.split(";")[0] ?? "", bytes: await response.arrayBuffer() }));
      photos.set(sha, job);
      void job.catch(() => {}).finally(() => { photos.delete(sha); });
    }
    return job;
  };
  navigator.serviceWorker?.addEventListener("message", event => {
    const line = event.ports[0], sha = event.data?.foto;
    if (line && typeof sha === "string") photo(sha).then(({ mime, bytes }) => line.postMessage({ mime, bytes }, [bytes]), () => line.postMessage(null));
  });
  const dataUrl = async (sha: string) => {
    const { mime, bytes } = await photo(sha), view = new Uint8Array(bytes); let text = "";
    for (let at = 0; at < view.length; at += 32_768) text += String.fromCharCode(...view.subarray(at, at + 32_768));
    return `data:${mime};base64,${btoa(text)}`;
  };

  // What changed in the station: asked every few seconds, only while the page is being seen.
  function watcher<T extends { cursor?: string }>(every: number, ask: () => Promise<T>) {
    const listeners = new Set<(value: T | null) => void>(); let last: T | null = null, timer: ReturnType<typeof setTimeout> | undefined, busy = false, down = false;
    async function turn() {
      clearTimeout(timer);
      if (busy || !listeners.size || closed) return;
      busy = true;
      try {
        if (!document.hidden || !last) {
          const next = await ask(), changed = !last || down || next.cursor !== last.cursor;
          last = next; down = false;
          if (changed) for (const notify of listeners) notify(next);
        }
      } catch { if (!down) { down = true; for (const notify of listeners) notify(null); } }
      finally { busy = false; if (listeners.size && !closed) timer = setTimeout(turn, every); }
    }
    document.addEventListener("visibilitychange", () => { if (!document.hidden) void turn(); });
    return { on: (notify: (value: T | null) => void) => { listeners.add(notify); if (last && !down) queueMicrotask(() => { if (listeners.has(notify)) notify(last); }); void turn(); return () => { listeners.delete(notify); }; }, now: () => void turn(), last: () => last };
  }
  type Head = { cursor: string };
  const commercial = watcher<Head>(4000, () => run(async used => await (await direct("/v1/programs/commercial/head", used)).json() as Head));
  const scripts = watcher<Head>(4000, () => run(async used => await (await direct("/v1/programs/scripts/head", used)).json() as Head));
  const programList = watcher<Head>(10_000, () => run(used => programs.read(used)) as Promise<Head>);
  const song = (value: { state?: { curiosity?: string; curiosity_expires_ms?: number | null } | null; cursor: string }) => !value.state ? value :
    { ...value, state: { ...value.state, ...((value.state.curiosity_expires_ms ?? 0) > Date.now() ? {} : { curiosity: "", curiosity_expires_ms: null }) } };
  const musicNow = watcher<Head>(6000, () => run(used => music.read(used)).then(value => song(value as Parameters<typeof song>[0]) as Head));
  const musicStatus = new Set<(value: unknown) => void>();

  const nothing = async () => null, never = () => () => {};
  type Run = (used: string, value: unknown) => Promise<unknown>;
  const PROGRAMS: Record<string, Run> = {
    list: used => programs.read(used), "link-bio": (used, v) => programs.linkBio(used, v), social: (used, v) => programs.social(used, v), "commercial-report": (used, v) => programs.commercialReport(used, v), "blitz-history": used => programs.blitzHistory(used), "agenda-script": (used, v) => programs.agendaScript(used, v),
    "script-ticker": (used, v) => programs.scriptTicker(used, v), "studio-scene": (used, v) => programs.studioScene(used, v), teleprompter: (used, v) => programs.teleprompter(used, v), "interactivity-history": (used, v) => programs.interactivityHistory(used, v),
    "studio-xml": async (used, kind) => { if (!["broadcast", "studio-images", "geral"].includes(String(kind))) throw new Error("invalid_studio_xml"); return (await direct(`/v1/programs/${kind}.xml`, used)).text(); },
    "operator-session": used => programs.operatorSession(used), interactivity: (used, v) => programs.interactivity(used, v), "vmix-scores": used => programs.vmixScores(used), "presenter-swap": (used, v) => programs.presenterSwap(used, v), "vmix-view": (used, v) => programs.vmixView(used, v), audience: (used, v) => programs.audience(used, v), "vmix-clicks": (used, v) => programs.vmixClicks(used, v), "news-text": (used, v) => programs.newsText(used, v),
    "commercial-list": (used, v) => programs.commercialList(used, v), "commercial-save": (used, v) => programs.commercialSave(used, v), "commercial-upload": (used, v) => programs.commercialUpload(used, v),
    "script-list": (used, v) => programs.scripts(used, v), "script-full": used => programs.scriptsFull(used), "script-get": (used, v) => programs.script(used, v), "script-save": (used, v) => programs.saveScript(used, v), write: (used, v) => programs.write(used, v),
  };
  const MUSIC: Record<string, Run> = {
    "distribution-status": used => music.distributionStatus(used), catalog: (used, v) => music.catalog(used, v), "save-blocked": (used, v) => music.saveBlocked(used, v), cleaning: (used, v) => music.cleaning(used, v), "save-blocked-images": (used, v) => music.saveBlockedImages(used, v),
    "show-curiosity": (used, v) => music.showCuriosity(used, v), "import-curiosities": (used, v) => music.importCuriosities(used, v), "save-curiosity": (used, v) => music.saveCuriosity(used, v),
  };
  const feed = (kind: string, value?: unknown) => run(async used => {
    const answer = await (await direct("/v1/programs/feed", used, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, value }) }, 45_000)).json() as { bytes?: unknown };
    return answer;
  }).then(answer => typeof answer.bytes === "string" ? { ...answer, bytes: Uint8Array.from(atob(answer.bytes), letter => letter.charCodeAt(0)) } : answer).catch(() => ({ ok: false, error: "feed_unavailable" }));

  const desktop = {
    isDesktop: true, platform: "web", version: "online", serverSchedulesVmix: false,
    async localPrograms(operation: string, value?: unknown) {
      if (operation === "status") return { owner: station!.owner, primaryConnection: true, badge: null };
      if (operation === "login") { await run(async () => true); return true; }
      if (operation === "xml-targets") return value === undefined ? { name: null } : [];
      if (["logout", "watch", "unwatch", "script-watch", "script-unwatch", "commercial-watch", "commercial-unwatch"].includes(operation)) return true;
      if (operation === "media") return dataUrl(String(value));
      if (operation === "telemetry") return programs.telemetry(value);
      const work = new Map(Object.entries(PROGRAMS)).get(operation);
      if (!work) throw new Error("not_available_online");
      const result = await run(used => work(used, value));
      if (operation === "commercial-save") commercial.now();
      if (operation === "script-save") scripts.now();
      if (operation === "write") programList.now();
      return result;
    },
    onLocalPrograms: programList.on, onLocalCommercial: commercial.on, onLocalScripts: scripts.on,
    async localMusic(operation: string, value?: unknown) {
      if (operation === "status") return { owner: station!.owner, sourceOwner: station!.sourceOwner, operational: true, slug: station!.slug };
      if (operation === "login") {
        const { user } = await run(used => programs.operatorSession(used)) as { user?: { role?: string } };
        queueMicrotask(() => { for (const notify of musicStatus) notify({ connected: true, pending: 0, blocked: false, error: null, role: "workstation", transport: "lan", lastSyncAt: Date.now() }); });
        return { owner: station!.owner, role: "workstation", writer: false, editor: ["owner", "admin", "operator"].includes(user?.role ?? "operator") };
      }
      if (operation === "logout" || operation === "flush") return true;
      if (operation === "last") return musicNow.last();
      if (operation === "list") return { snapshot: song(await run(used => music.read(used)) as Parameters<typeof song>[0]), connected: true };
      const work = new Map(Object.entries(MUSIC)).get(operation);
      if (!work) throw new Error("not_available_online");
      const result = await run(used => work(used, value));
      if (value != null) musicNow.now();
      return result;
    },
    onLocalMusic: musicNow.on, onLocalMusicStatus: (notify: (value: unknown) => void) => { musicStatus.add(notify); return () => musicStatus.delete(notify); }, onLocalMusicXmlStatus: never, onLocalMusicChanged: never,
    getLocalMusicSource: async () => ({ configured: false, name: "" }), pickLocalMusicSource: nothing, readLocalMusicSource: nothing,
    teamAccess: async (value: { op: string }) => { if (value?.op !== "me") throw new Error("not_available_online"); return run(used => programs.team(used, value)); },
    tickerFeed: feed,
    localAccount: async (operation: string) => {
      if (operation === "status") return { available: true, signedIn: !closed, email: access.email, local: true };
      if (operation === "sign-out") {
        await programs.logout(access.resume).catch(() => {}); saveAccess(null); navigator.serviceWorker?.controller?.postMessage("apagar"); location.reload(); return { ok: true };
      }
      throw new Error("not_available_online");
    },
    onLocalAccountChanged: never,
    getLocalServerStatus: async () => "ready", onLocalServerStatus: never, getLocalServerDetail: async () => ({ phase: "ready", message: null, code: null, stages: null, actions: [], at: Date.now() }), onLocalServerDetail: never, getLocalServerProblem: nothing, onLocalServerProblem: never,
    onLocalActivity: never, onPlayerOAuthCallback: never, onPlanADue: never, onUpdateStatus: never, getUpdateStatus: async () => ({ status: "idle" }), downloadUpdate: async () => false, installUpdate: async () => false, getAppVersion: async () => "",
    openExternal: async (url: string) => /^https?:/i.test(url) && Boolean(window.open(url, "_blank", "noopener")),
    getStartWithWindows: async () => ({ enabled: false, supported: false }), setStartWithWindows: async () => ({ enabled: false, supported: false }), getWindowState: async () => ({ auxiliary: false, fullscreen: false }), toggleFullscreen: async () => false,
    // Files of the station's computer: they are written there, by the program itself, from what is saved here.
    initializeLocalAssets: async () => "", getXmlPath: async () => "", saveXml: async () => "", readXml: nothing, cacheImage: nothing, cacheImageFileUrl: nothing, getCachedImageFileUrl: nothing, saveLocalImage: async () => "",
  };
  (window as { __houseMixStation?: string }).__houseMixStation = station.name;
  Object.defineProperty(window, "houseMixDesktop", { value: Object.freeze(desktop), configurable: true });
  return station;
}
