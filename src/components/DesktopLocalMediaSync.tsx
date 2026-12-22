import { startLocalOnAir } from "@/lib/desktopLocalOnAir";
import { refreshLocalOnAirFile } from "@/lib/desktopPromotionBanners";
import {useDesktopMusicMode} from "@/hooks/useDesktopMusicMode";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useUserSlug } from "@/hooks/useUserSlug";
import { findClientAccountById } from "@/lib/clientAuthAccounts";
import { localizeXmlImageUrls } from "@/lib/desktopLocalXml";
import { startDesktopLogoRotation } from "@/lib/desktopLogosXml";
import { cachePromotionBanners, rotateDesktopBanner, hasRotatingPromotionBanners, saveDesktopXml, BANNER_DURATION_MS, type PromotionBanner } from "@/lib/desktopPromotionBanners";
import { createOwnedRealtimeChannel } from "@/lib/ownedRealtimeChannel";
import { createDesktopXmlRefresh } from "@/lib/desktopXmlRefresh";
import { watchHouseMixRevisions } from "@/lib/housemixRevisionTransport";
import type { HouseMixDomain } from "@/lib/housemixRevisionSync";
import { expireAseguirXml, readAseguirPulseTimes } from "@/lib/desktopAseguirPulse";
import { missingXmlPlaceholder, isUsableXml } from "@/lib/desktopXmlHealth";
import { MUSIC_DATA_EVENT } from "@/lib/musicStorageKeys";
import { toast } from "sonner";
import { measuredSupabaseFetch, recordLocalReuse } from "@/integrations/supabase/consumption";

const pendingXmlReads = new Map<string, Promise<string>>();

function readCloudXml(url: string, filename: string, afterPending = false): Promise<string> {
  const pending = pendingXmlReads.get(url);
  if (pending) {
    // A just-triggered pulse may not be visible to a request already sent.
    if (afterPending) return pending.catch(() => {}).then(() => readCloudXml(url, filename, true));
    recordLocalReuse(new URL(url).pathname, true);
    return pending;
  }
  const job = (async () => {
    const response = await measuredSupabaseFetch(url, { cache: "no-store", signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw Object.assign(new Error(`${filename}: HTTP ${response.status}`), { status: response.status });
    const xml = (await response.text()).trim();
    if (!isUsableXml(xml)) throw new Error(`${filename}: XML inválido ou indisponível`);
    return xml;
  })().finally(() => pendingXmlReads.delete(url));
  pendingXmlReads.set(url, job);
  return job;
}

const XML_FEEDS = [
  ["geral.xml", "serve-xml-geral"], ["tempo.xml", "serve-xml-tempo"],
  ["roteiro.xml", "serve-xml-roteiro-estudio"], ["musica.xml", "serve-xml-broadcast", "tipo=musica"],
  ["broadcast.xml", "serve-xml-broadcast"],
  ["batalha.xml", "serve-xml-batalha"], ["enquete.xml", "serve-xml-enquete"],
  ["cenarios-estudio.xml", "serve-xml-cenarios-estudio"], ["quiz.xml", "serve-xml-quiz"],
  ["tclock-shows.xml", "serve-xml-tclock-shows"], ["vmix-live.xml", "serve-xml-vmix-live"],
] as const;

const MUSIC_XML_FEEDS = ["musica.xml", "broadcast.xml", "geral.xml", "vmix-live.xml"] as const;
const REPLICATED_XML_FEEDS = new Set<string>([
  "roteiro.xml", "musica.xml", "enquete.xml", "batalha.xml", "quiz.xml", "cenarios-estudio.xml", "tclock-shows.xml",
]);

// Keep the broad repair path during the pilot.
const DOMAIN_FEEDS: Partial<Record<HouseMixDomain, readonly string[]>> = {
  music: ["musica.xml", "broadcast.xml"],
  script: ["roteiro.xml"],
  scenes: ["cenarios-estudio.xml"],
  programs: ["geral.xml", "broadcast.xml", "cenarios-estudio.xml", "tclock-shows.xml"],
  logos: ["broadcast.xml"],
  promotions: ["geral.xml", "broadcast.xml"],
  agenda: ["geral.xml", "broadcast.xml"],
  settings: ["geral.xml", "broadcast.xml"],
  interactions: ["batalha.xml", "enquete.xml", "quiz.xml"],
};

const IMAGE_FIELDS: Array<[string, Array<[string, string]>]> = [
  ["apresentadores", [["foto", "apresentadores"], ["background_url", "fundos"]]],
  ["programas", [["thumb", "capas"], ["capa", "capas"], ["selo", "selos"]]],
  ["empresa_config", [["logo", "logos"], ["background_url", "fundos"]]],
  ["logos_patrocinadores", [["logo_url", "logos"]]],
  ["infomusic_excecoes", [["artista_url", "deezer"], ["background_url", "deezer"], ["capa_url", "capas"]]],
  ["user_settings", [["infomusic_excecoes_artista_url", "deezer"], ["infomusic_excecoes_capa_url", "capas"]]],
  ["streaming_channels", [["background_url", "player logo-canal"], ["cover_url", "player capa-canal"], ["logo_url", "player thumb-canal"]]],
  ["shopping_products", [["image_url", "diversas"]]],
  ["comercial_preroll", [["background_url", "banners"]]],
];

function collectUrls(value: unknown, urls: Set<string>) {
  if (typeof value === "string") {
    if (/^https?:\/\//i.test(value)) urls.add(value);
  } else if (Array.isArray(value)) value.forEach((item) => collectUrls(item, urls));
  else if (value && typeof value === "object") Object.values(value).forEach((item) => collectUrls(item, urls));
}

export default function DesktopLocalMediaSync() {
  const { user, loading } = useAuth();
  const account = findClientAccountById(user?.id);
  const ownerId = account?.parentUserId || account?.id || user?.id;
  const slug = useUserSlug(ownerId);
  const musicMode = useDesktopMusicMode();
  const cloudMusic = musicMode.kind === "cloud";

  useEffect(() => {
    const desktop = window.houseMixDesktop;
    if (!desktop || loading || !ownerId || !slug) return;
    let stopped = false;
    let running = false;
    let pending = false;
    let delay = 15 * 60_000;
    let refreshTimer: ReturnType<typeof setTimeout>;
    let rotationTimer: ReturnType<typeof setTimeout>;
    let lastWarning = "";
    let consecutiveFailures = 0;
    const rotate = async () => {
      try {
        if (hasRotatingPromotionBanners(slug)) {
          await Promise.all(["broadcast.xml", "geral.xml"].map(file =>
            rotateDesktopBanner(desktop, slug, file).catch(() => {})));
        }
      } finally {
        if (!stopped) rotationTimer = setTimeout(() => void rotate(), BANNER_DURATION_MS - Date.now() % BANNER_DURATION_MS);
      }
    };
    const refresh = async () => {
      if (stopped) return;
      if (running) { pending = true; return; }
      clearTimeout(refreshTimer);
      running = true;
      try {
        let promotions: PromotionBanner[];
        if (!navigator.onLine) {
          const cached = localStorage.getItem(`nexohub_promocoes_${ownerId}`);
          if (!cached) return;
          promotions = JSON.parse(cached);
        } else {
          const { data, error } = await supabase.from("promocoes")
            .select("id,user_id,nome,imagem_url,banner_l_url,data_inicio,data_fim").eq("user_id", ownerId).order("id");
          if (error) {
            const fallback = await supabase.functions.invoke("public-promo-data", { body: { slug: ownerId } });
            if (fallback.error || !Array.isArray(fallback.data?.promocoes)) throw fallback.error || error;
            promotions = fallback.data.promocoes;
          } else promotions = data || [];
        }
        if (stopped || !Array.isArray(promotions)) return;
        await desktop.initializeLocalAssets(slug);
        const result = await cachePromotionBanners(promotions, ownerId, slug, desktop);
        if (stopped) return;
        const warning = navigator.onLine && result.registered > 0 ? result.failed.join(", ") : "";
        consecutiveFailures = warning ? consecutiveFailures + 1 : 0;
        if (warning && consecutiveFailures >= 2 && warning !== lastWarning) toast.warning("Alguns banners L precisam de atenção", {
          id: `banner-l-${ownerId}`, description: `Não foi possível baixar o Banner L cadastrado: ${warning}. Os demais continuam em rodízio.`, duration: 12000,
        });
        if (!warning && lastWarning) toast.dismiss(`banner-l-${ownerId}`);
        if (!warning || consecutiveFailures >= 2) lastWarning = warning;
        delay = result.failed.length ? (consecutiveFailures === 1 ? 30_000 : Math.min(Math.max(delay * 2, 60_000), 30 * 60_000)) : 15 * 60_000;
        await Promise.all(["broadcast.xml", "geral.xml"].map(file => rotateDesktopBanner(desktop, slug, file).catch(() => {})));
      } catch (error) {
        delay = Math.min(delay * 2, 30 * 60_000);
        console.warn("Falha ao sincronizar banners de promoções", error);
      } finally {
        running = false;
        if (!stopped) {
          refreshTimer = setTimeout(() => void refresh(), pending ? 0 : delay);
          pending = false;
        }
      }
    };
    const onChange = () => void refresh();
    const channel = createOwnedRealtimeChannel(supabase.realtime, `desktop-promo-banners-${ownerId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "promocoes", filter: `user_id=eq.${ownerId}` }, onChange)
      .subscribe();
    window.addEventListener("online", onChange);
    window.addEventListener("promocoes:updated", onChange);
    void refresh();
    void rotate();
    return () => {
      stopped = true;
      clearTimeout(refreshTimer);
      clearTimeout(rotationTimer);
      window.removeEventListener("online", onChange);
      window.removeEventListener("promocoes:updated", onChange);
      void supabase.removeChannel(channel);
    };
  }, [loading, ownerId, slug]);

  useEffect(() => {
    const desktop = window.houseMixDesktop;
    if (!desktop || loading || !ownerId || !slug) return;
    let stopped = false;
    let imagesRunning = false;
    let lastImages = 0;
    const feedQueues = new Map<string, Promise<unknown>>();
    const generations = new Map<string, number>();
    const queueFeed = <T,>(filename: string, work: () => Promise<T>): Promise<T> => {
      const previous = feedQueues.get(filename) || Promise.resolve();
      const job = previous.catch(() => {}).then(work);
      feedQueues.set(filename, job);
      void job.finally(() => {
        if (feedQueues.get(filename) === job) feedQueues.delete(filename);
      }).catch(() => {});
      return job;
    };
    const onAir = startLocalOnAir(desktop, ownerId, slug, file => refreshLocalOnAirFile(desktop, slug, file),
      () => refresh.request(["roteiro.xml", "geral.xml", "broadcast.xml"]));

    const sync = async (selected?: readonly string[], allowReplica = false): Promise<boolean> => {
      if (stopped || !navigator.onLine) return false;
      try {
        await desktop.initializeLocalAssets(slug);
        const supabaseBase = import.meta.env.VITE_SUPABASE_URL;
        if (!supabaseBase) return false;

        const syncXml = async () => {
          const results = await Promise.all(XML_FEEDS.filter(([filename]) => (cloudMusic || filename !== "musica.xml") && (!selected || selected.includes(filename))).map(([filename, fn, extra]) => queueFeed(filename, async () => {
            if (stopped || !navigator.onLine) return false;
            const generation = (generations.get(filename) || 0) + 1;
            generations.set(filename, generation);
            const params = new URLSearchParams({ user_id: ownerId });
            const preferVmixArtwork = filename === "vmix-live.xml";
            if (preferVmixArtwork) params.set("hmd_assets", "1");
            if (fn === "serve-xml-geral" || fn === "serve-xml-enquete" || fn === "serve-xml-quiz") params.set("slug", slug);
            if (fn === "serve-xml-cenarios-estudio") { params.delete("user_id"); params.set("uid", ownerId); }
            if (extra) new URLSearchParams(extra).forEach((value, key) => params.set(key, value));
            if (fn === "serve-xml-roteiro-estudio") params.set("estudio", "Estudio FM");
            try {
              // Retry the specific missing/failing feed without delaying healthy files.
              let xml = "";
              for (let attempt = 0; attempt < 3; attempt++) {
                if (stopped) return false;
                try {
                  let shared = null;
                  if (attempt === 0 && filename === "tempo.xml") {
                    shared = await desktop.readSharedWeather?.(ownerId, slug).catch(() => null);
                  } else if (attempt === 0 && allowReplica && REPLICATED_XML_FEEDS.has(filename)) {
                    shared = await desktop.readSharedXml?.(ownerId, slug, filename).catch(() => null);
                  }
                  xml = shared || await readCloudXml(`${supabaseBase}/functions/v1/${fn}?${params}`, filename);
                  if (!shared && filename === "tempo.xml") {
                    void desktop.publishSharedWeather?.(ownerId, slug, xml).catch(() => {});
                  } else if (!shared && REPLICATED_XML_FEEDS.has(filename)) {
                    void desktop.publishSharedXml?.(ownerId, slug, filename, xml).catch(() => {});
                  }
                  break;
                } catch (error) {
                  const status = (error as { status?: number } | null)?.status;
                  if (attempt === 2 || status === 402 || status === 429) throw error;
                  await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 500));
                }
              }
              if (isUsableXml(xml)) {
                // Publish current text immediately using already-cached artwork.
                // Slow/missing image downloads must never hold back program changes.
                const strictScene = Boolean(selected && filename === "cenarios-estudio.xml");
                const localXml = await localizeXmlImageUrls(xml, slug, desktop, !strictScene, undefined, strictScene, preferVmixArtwork);
                if (stopped) return false;
                const savedPath = await saveDesktopXml(desktop, slug, filename, localXml);
                if (!savedPath) throw new Error("Local XML write not confirmed");
                if (filename === "broadcast.xml") {
                  window.dispatchEvent(new CustomEvent("broadcast:xml-local-updated", { detail: { userId: ownerId, xml: localXml } }));
                }
                if (!strictScene) void (async () => {
                  const downloaded = await localizeXmlImageUrls(xml, slug, desktop, false, undefined, false, preferVmixArtwork);
                  if (downloaded === localXml || stopped) return;
                  await queueFeed(filename, async () => {
                    if (stopped || generations.get(filename) !== generation) return;
                    await saveDesktopXml(desktop, slug, filename, downloaded);
                    if (filename === "broadcast.xml") {
                      window.dispatchEvent(new CustomEvent("broadcast:xml-local-updated", { detail: { userId: ownerId, xml: downloaded } }));
                    }
                  });
                })().catch(error => console.warn(`Local XML artwork ${filename}`, error));
                return true;
              }
              return false;
            } catch (error) {
              // Keep the last valid XML. On first installation create a recognizable
              // safe placeholder so no expected path is silently missing.
              if (!stopped) {
                console.warn(`Local XML refresh failed: ${filename}`, error);
                const current = await desktop.readXml(slug, filename).catch(() => null);
                if (!isUsableXml(current)) {
                  await saveDesktopXml(desktop, slug, filename, missingXmlPlaceholder(filename));
                }
              }
              return false;
            }
          })));
          return results.length > 0 && results.every(Boolean);
        };

        const syncImages = async () => {
          if (!navigator.onLine) return;
          const urls = new Map<string, string>();
          for (const [table, mappedFields] of IMAGE_FIELDS) {
            if (stopped) return;
            try {
              const fields = mappedFields.map(([field]) => field);
              const { data } = await (supabase.from(table as any) as any).select(fields.join(",")).eq("user_id", ownerId);
              for (const row of data || []) for (const [field, category] of mappedFields) {
                const found = new Set<string>(); collectUrls(row[field], found);
                found.forEach((url) => urls.set(url, `${category} ${field}`));
              }
            } catch { /* A table not enabled for this account does not stop the other downloads. */ }
          }
          const items = [...urls.entries()];
          let index = 0;
          const worker = async () => {
            while (!stopped) {
              const item = items[index++];
              if (!item) return;
              await desktop.cacheImage(item[0], item[1], slug).catch(() => null);
            }
          };
          await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
        };

        if (!selected && !imagesRunning && Date.now() - lastImages >= 4 * 60 * 60 * 1000) {
          imagesRunning = true;
          void syncImages().then(() => { lastImages = Date.now(); })
            .catch(error => console.warn("Local artwork refresh failed", error))
            .finally(() => { imagesRunning = false; });
        }
        return await syncXml();
      } catch (error) {
        if (!stopped) console.warn("Local XML sync failed", error);
        return false;
      }
    };

    // Supabase Realtime signals refresh immediately. Avoid 12 XML downloads per minute
    // when the station is idle; keep a 15-minute repair pass for lost events/weather.
    const refresh = createDesktopXmlRefresh(async (feeds, allowReplica) => { await sync(feeds, allowReplica); }, 15 * 60_000, 15 * 60_000);
    const onChange = () => refresh.request();
    const onMusicChange = () => { if(cloudMusic) refresh.request(MUSIC_XML_FEEDS); };
    let lastMusic = "";
    const onMusic = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; data?: Record<string, unknown> }>).detail;
      if (detail?.userId !== ownerId) return;
      const data = detail.data || {};
      const signature = JSON.stringify([data.titulo, data.artista, data.capa, data.deezer_artist_img, data.curiosidade]);
      if (signature === lastMusic) return;
      lastMusic = signature; onMusicChange();
    };
    const channel = createOwnedRealtimeChannel(supabase.realtime, `desktop-local-xml-${ownerId}`);
    for (const table of ["programas", "roteiros", "agenda_eventos", "apresentadores", "empresa_config", "user_settings", "logos_patrocinadores", "promocoes", "enquetes_agendadas", "quiz_agendados", "batalhas_agendadas", "musicas_tocadas", "cenario_estudio_grupos", "cenario_estudio_tvs"]) {
      if(!cloudMusic && table==="musicas_tocadas") continue;
      const handler = table === "musicas_tocadas" ? onMusicChange
        : ["programas", "cenario_estudio_grupos", "cenario_estudio_tvs"].includes(table) ? () => {
            if (table === "programas") window.dispatchEvent(new CustomEvent("housemix:programas-remote-change"));
            void onAir.refresh(); onChange();
          }
          : onChange;
      channel.on("postgres_changes", { event: "*", schema: "public", table, filter: `user_id=eq.${ownerId}` }, handler);
    }
    channel.subscribe(status => {
      if (status === "SUBSCRIBED") {
        // Events missed while disconnected (or before publication was restored)
        // must also refresh the authoritative local program/scene snapshot.
        void onAir.refresh();
        refresh.request();
      }
    });
    const releasePilot = watchHouseMixRevisions(ownerId, Object.keys(DOMAIN_FEEDS) as HouseMixDomain[], async module => {
      if (stopped || (!cloudMusic && module==="music")) return false;
      if ((module === "scenes" || module === "programs") && !await onAir.refresh()) return false;
      const feeds = DOMAIN_FEEDS[module];
      return feeds ? sync(feeds) : false;
    });
    window.addEventListener("online", onChange);
    window.addEventListener(MUSIC_DATA_EVENT, onMusic);
    refresh.request();
    return () => {
      stopped = true; releasePilot(); onAir.stop(); refresh.stop();
      window.removeEventListener("online", onChange);
      window.removeEventListener(MUSIC_DATA_EVENT, onMusic);
      void supabase.removeChannel(channel);
    };
  }, [loading, ownerId, slug, cloudMusic]);

  // Single local owner of logos.xml. Only database changes, reconnect and a
  // low-frequency repair read the cloud; seven-second rotation is offline.
  useEffect(() => {
    const desktop = window.houseMixDesktop;
    if (!desktop || loading || !ownerId || !slug) return;
    let lastWarning = "";
    const rotation = startDesktopLogoRotation({
      desktop, owner: ownerId, slug,
      load: async () => {
        const [p,l] = await Promise.all([
          supabase.from("programas").select("id,user_id,nome,ativo,estudio,dias_semana,horario_inicio,horario_fim,variavel,data_variavel").eq("user_id",ownerId).eq("ativo",true),
          supabase.from("logos_patrocinadores").select("id,user_id,nome,logo_url,programa_id,data_final,created_at,ativo,excluido").eq("user_id",ownerId).eq("ativo",true).eq("excluido",false),
        ]);
        if (p.error || l.error) throw p.error || l.error;
        return { programs: (p.data || []).map(row => ({...row, estudio: row.estudio || "", dias_semana: row.dias_semana || [], variavel: row.variavel || false})), logos: l.data || [] };
      },
      write: xml => saveDesktopXml(desktop,slug,"logos.xml",xml),
      warn: message => {
        if(lastWarning === message) return;
        lastWarning = message;
        console.warn("logos.xml",message);
        toast.warning("Sincronização de logos", {description:message,duration:10000});
      },
    });
    const refresh = () => void rotation.refresh();
    const channel = createOwnedRealtimeChannel(supabase.realtime, `desktop-sponsor-logos-${ownerId}`);
    for (const table of ["programas","logos_patrocinadores"]) {
      channel.on("postgres_changes",{event:"*",schema:"public",table,filter:`user_id=eq.${ownerId}`},refresh);
    }
    channel.subscribe(status => { if(status === "SUBSCRIBED") refresh(); });
    window.addEventListener("online",refresh);
    return () => {
      rotation.stop(); window.removeEventListener("online",refresh);
      void supabase.removeChannel(channel);
    };
  },[loading,ownerId,slug]);

  // Precise A Seguir delivery: refresh at the server's next event time, and
  // clear the locally cached file at expiry, without polling Supabase per second.
  useEffect(() => {
    const desktop = window.houseMixDesktop;
    if (!desktop || loading || !ownerId || !slug) return;
    let stopped = false;
    let nextTimer: ReturnType<typeof setTimeout> | undefined;
    let clearTimer: ReturnType<typeof setTimeout> | undefined;
    let fetchRunning = false;
    let fetchPending = false;
    const refreshPulse = async () => {
      if (stopped || !navigator.onLine) return;
      if (fetchRunning) { fetchPending = true; return; }
      fetchRunning = true;
      try {
        const base = import.meta.env.VITE_SUPABASE_URL;
        if (!base) return;
        const params = new URLSearchParams({ user_id: ownerId });
        const xml = await readCloudXml(`${base}/functions/v1/serve-xml-broadcast?${params}`, "broadcast.xml", true);
        const localXml = await localizeXmlImageUrls(xml, slug, desktop, true);
        if (stopped) return;
        await saveDesktopXml(desktop, slug, "broadcast.xml", localXml);
        scheduleFile(localXml);
      } catch (error) {
        if (!stopped) console.warn("Falha ao sincronizar disparo A Seguir", error);
      } finally {
        fetchRunning = false;
        if (fetchPending && !stopped) {
          fetchPending = false;
          void refreshPulse();
        }
      }
    };
    const scheduleFile = (xml: string) => {
      clearTimeout(nextTimer);
      clearTimeout(clearTimer);
      const { expiresAt, nextTriggerAt } = readAseguirPulseTimes(xml);
      const now = Date.now();
      if (expiresAt) {
        const clear = async () => {
          if (stopped) return;
          const saved = await desktop.readXml(slug, "broadcast.xml");
          if (!saved || readAseguirPulseTimes(saved).expiresAt !== expiresAt) return;
          await saveDesktopXml(desktop, slug, "broadcast.xml", expireAseguirXml(saved));
        };
        if (expiresAt <= now) void clear().catch(console.warn);
        else clearTimer = setTimeout(() => void clear().catch(console.warn),
          Math.min(2_147_000_000, Math.max(0, expiresAt - now + 60)));
      }
      if (nextTriggerAt && nextTriggerAt > now) {
        nextTimer = setTimeout(() => void refreshPulse(),
          Math.min(2_147_000_000, nextTriggerAt - now + 120));
      }
    };
    const onXml = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; xml?: string }>).detail;
      if (detail?.userId === ownerId && detail.xml) scheduleFile(detail.xml);
    };
    const onManual = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string }>).detail;
      if (detail?.userId === ownerId) void refreshPulse();
    };
    const realtime = createOwnedRealtimeChannel(supabase.realtime, `desktop-aseguir-${ownerId}`)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "broadcast_aseguir_pulses",
        filter: `user_id=eq.${ownerId}`,
      }, () => { void refreshPulse(); })
      .subscribe();
    window.addEventListener("broadcast:xml-local-updated", onXml);
    window.addEventListener("broadcast:aseguir-triggered", onManual);
    void desktop.readXml(slug, "broadcast.xml").then(xml => { if (!stopped && xml) scheduleFile(xml); }).catch(() => {});
    return () => {
      stopped = true;
      clearTimeout(nextTimer);
      clearTimeout(clearTimer);
      window.removeEventListener("broadcast:xml-local-updated", onXml);
      window.removeEventListener("broadcast:aseguir-triggered", onManual);
      void supabase.removeChannel(realtime);
    };
  }, [loading, ownerId, slug]);

  return null;
}
