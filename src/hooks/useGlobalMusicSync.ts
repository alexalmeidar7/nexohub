// HOUSEMIX_PENDING_20261204
import { stationZone } from "@/lib/stationZone";
import { recordOfflinePlay, flushOfflinePlays } from "@/lib/musicOfflineJournal";
// HOUSEMIX_MUSIC_AUTHORITY_20261203
import { decodeMusicBytes } from "@/lib/musicByteEncoding";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { usePlayerAuth } from "@/hooks/usePlayerAuth";
import { playerSupabase } from "@/integrations/supabase/playerClient";
import { normalizeMusicText } from "@/lib/textEncoding";
import { mergeUserDashboardItems } from "@/lib/userSettings";
import {
  readMusicStart,
  botXmlLastRunKey,
  writeMusicData,
  readMusicData,
  writeMusicStart,
  writeBotXmlLastRun,
  parseHorarioToTimestamp,
} from "@/lib/musicStorageKeys";
import { isJornalFmTxtPayload, jornalFmTxtToPseudoXml } from "@/lib/jornalFmTxt";
import { isCulturaFmXmlPayload, culturaFmXmlToPseudoXml } from "@/lib/culturaFmXml";
import { fetchArtistImageCached } from "@/lib/artistImageCache";
import { combineMusicExceptionSources, includePendingMusicExceptions, matchesMusicException, readCachedMusicExceptions, MUSIC_EXCEPTIONS_CHANGED, type MusicException } from "@/lib/musicExceptions";
import { isCommercialBreak, musicKey, sourceStartMs, validMusic } from "@/lib/musicAuthority";
import { CURIOSITY_TTL_MS, trackSignature } from "@/lib/musicTrackUpdate";
import { fetchTrackCover, getTrackCoverSync } from "@/lib/musicCoverResolver";
import { findClientAccountById, findClientAccountByEmail } from "@/lib/clientAuthAccounts";
import { startMusicSyncPolling } from "@/lib/musicSyncPolling";
import { acquireMusicBroadcast } from "@/lib/musicRealtimeBroadcast";
import { createOwnedRealtimeChannel } from "@/lib/ownedRealtimeChannel";



/**
 * Este navegador está lendo o arquivo local/online neste momento?
 * Nesse caso a leitura local é a autoridade e o sync não deve interferir.
 */
function isReaderActiveOnThisClient(): boolean {
  try {
    const localTs = parseInt(localStorage.getItem("masterview_local_reader_active") || "0", 10);
    if (Date.now() - localTs < 30_000) return true;
    const onlineTs = parseInt(localStorage.getItem("masterview_online_reader_active") || "0", 10);
    if (Date.now() - onlineTs < 30_000) return true;
  } catch {}
  return false;
}

function parseXml(xmlStr: string): { titulo: string; artista: string; duracao: number; capa: string; horario?: string; fileModifiedAt?: number } | "stopped" | null {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlStr, "application/xml");
    if (doc.querySelector("parsererror")) return null;
    const rawTitulo = doc.querySelector("nome_musica,musica_atual")?.textContent || doc.querySelector("titulo")?.textContent || doc.querySelector("title")?.textContent || "";
    const rawArtista = doc.querySelector("interprete,artista_atual")?.textContent || doc.querySelector("nome_interprete")?.textContent || doc.querySelector("artista")?.textContent || doc.querySelector("artist")?.textContent || "";
    const titulo = normalizeMusicText(rawTitulo);
    const artista = normalizeMusicText(rawArtista);
    const categoria = (doc.querySelector("categoria")?.textContent || "").trim().toUpperCase();
    if (!titulo && !artista) return categoria === "STOPPED" || categoria === "" ? "stopped" : null;
    const duracaoStr = doc.querySelector("duracao")?.textContent || doc.querySelector("duration")?.textContent || "0";
    const capa = doc.querySelector("capa,musica_capa")?.textContent || doc.querySelector("cover")?.textContent || "";
    let duracao = 0;
    if (duracaoStr.includes(":")) {
      const parts = duracaoStr.split(":").map(Number);
      if (parts.length === 2) duracao = parts[0] * 60 + parts[1];
      else if (parts.length === 3) duracao = parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else {
      duracao = parseFloat(duracaoStr) || 0;
      if (duracao > 600) duracao = duracao / 1000;
    }
    const rawHorario = (
      doc.querySelector("horario")?.textContent ||
      doc.querySelector("hora")?.textContent ||
      doc.querySelector("hora_inicio")?.textContent ||
      doc.querySelector("horainicio")?.textContent ||
      doc.querySelector("time")?.textContent ||
      doc.querySelector("start_time")?.textContent ||
      doc.querySelector("data_hora")?.textContent ||
      ""
    ).trim();

    return {
      titulo: titulo || "Sem título",
      artista: artista || "Desconhecido",
      duracao,
      capa,
      horario: rawHorario || undefined,
    };
  } catch { return null; }
}

function buildFreshUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("_lvcb", Date.now().toString());
    return parsed.toString();
  } catch {
    const separator = url.includes("?") ? "&" : "?";
    return `${url}${separator}_lvcb=${Date.now()}`;
  }
}

export function useGlobalMusicSync(overrideUserId?: string | null, enabled: boolean = true, playerMode: boolean = false) {
  const dashboardAuth = useAuth();
  const playerAuth = usePlayerAuth();
  const user = playerMode ? playerAuth.user : dashboardAuth.user;
  const db = playerMode ? playerSupabase : supabase;
  const acc = (overrideUserId && findClientAccountById(overrideUserId)) || (user?.id && findClientAccountById(user.id)) || (user?.email && findClientAccountByEmail(user.email));
  const targetId = overrideUserId || acc?.parentUserId || acc?.id || user?.id;

  useEffect(() => {
    if (!user || !enabled || !targetId) return;

    type Track = {
      titulo: string;
      artista: string;
      capa: string;
      duracao: number;
      horario?: string;
      excecao?: MusicException | null;
    };
    type Source = "pasta" | "online";
    type Play = { track: Track; start: number; source: Source };
    const desktop = playerMode ? undefined : window.houseMixDesktop;
    const canReplay = !playerMode && user.id === targetId;
    let disposed = false;
    let broadcastConnected = false;
    let changesConnected = false;
    let nativeConfigured = false;
    let mode = "online";
    let url = "";
    let settingsReadAt: number | undefined;
    let remoteRules: MusicException[] | undefined;
    let exceptions = readCachedMusicExceptions(targetId);
    let pending: Play | undefined;
    let lastNativeContent: { content: string; lastModified?: number } | undefined;
    let revision = 0;
    const saved = readMusicData(targetId);
    let observedKey = musicKey(saved?.artista, saved?.titulo);
    let observedStart = readMusicStart(targetId);
    let lastPublished: Play | undefined;
    let lastHistoryKey = "";

    const remember = (track: Track, start: number) => {
      writeMusicStart(targetId, start);
      writeMusicData(targetId, track);
    };

    const mask = (track: Track): Track => {
      const rule = track.excecao || (!isCommercialBreak(track.titulo, track.artista)
        ? matchesMusicException(exceptions, track.artista, track.titulo)
        : null);
      return rule ? { ...track, titulo: "", artista: "", capa: rule.capa_url || "", duracao: 0, excecao: rule } : track;
    };

    const acceptSnapshot = (track: Track, start: number) => {
      if (disposed || nativeConfigured || isReaderActiveOnThisClient()) return;
      if (pending && (!start || start <= pending.start)) return;
      const currentStart = readMusicStart(targetId);
      if (start && start < currentStart) return;
      if (!start && track.titulo && currentStart) return;
      pending = undefined;
      const next = mask(track);
      const before = readMusicData(targetId) as Track | null;
      observedKey = musicKey(track.artista, track.titulo);
      observedStart = start;
      if (!before || currentStart !== start || before.titulo !== next.titulo || before.artista !== next.artista
          || before.capa !== next.capa || before.duracao !== next.duracao || before.excecao?.id !== next.excecao?.id) {
        revision++;
        remember(next, start);
      }
    };

    const acceptDashboardItems = (value: unknown) => {
      if (!value || typeof value !== "object" || !("music_current_title" in value)) return;
      const items = value as Record<string, unknown>;
      acceptSnapshot({
        titulo: String(items.music_current_title || ""),
        artista: String(items.music_current_artist || ""),
        capa: String(items.music_current_cover || ""),
        duracao: Math.max(0, Number(items.music_current_duration ?? items.music_current_duracao) || 0),
        excecao: items.music_current_excecao as MusicException | null,
      }, sourceStartMs(items.music_start_time));
    };

    const syncSettings = async () => {
      const before = revision;
      const settings = await db.from("user_settings")
        .select("music_source_mode,music_xml_url,dashboard_items,infomusic_excecoes,infomusic_excecoes_capa_url,infomusic_excecoes_artista_url")
        .eq("user_id", targetId).maybeSingle();
      if (settings.error) throw settings.error;
      if (disposed) return;
      const rules = await db.from("infomusic_excecoes")
        .select("id,termo,capa_url,artista_url,background_url").eq("user_id", targetId);
      if (rules.error) throw rules.error;
      if (disposed) return;
      const config = settings.data;
      mode = config?.music_source_mode || "online";
      url = config?.music_xml_url || "";
      remoteRules = combineMusicExceptionSources((rules.data || []).map(rule => ({
        ...rule,
        capa_url: rule.capa_url || config?.infomusic_excecoes_capa_url || null,
        artista_url: rule.artista_url || config?.infomusic_excecoes_artista_url || null,
        background_url: rule.background_url || config?.infomusic_excecoes_artista_url || null,
      })),config?.infomusic_excecoes);
      exceptions = includePendingMusicExceptions(targetId, remoteRules);
      settingsReadAt = Date.now();
      if (before === revision) acceptDashboardItems(config?.dashboard_items);
    };

    const ingest = (raw: string, source: Source, modified?: number) => {
      if (disposed || isReaderActiveOnThisClient() || !raw.trim()) return false;
      const xml = isJornalFmTxtPayload(targetId, raw) ? (jornalFmTxtToPseudoXml(raw) ?? raw)
        : isCulturaFmXmlPayload(targetId, raw) ? (culturaFmXmlToPseudoXml(raw) ?? raw) : raw;
      const parsed = parseXml(xml);
      if (!parsed) return false;
      const input: Track = parsed === "stopped" ? { titulo: "", artista: "", capa: "", duracao: 0 } : parsed;
      const key = musicKey(input.artista, input.titulo);
      const now = Date.now();
      const explicit = sourceStartMs(parseHorarioToTimestamp(input.horario));
      const recentFile = modified && now >= modified && now - modified < Math.max(600_000, input.duracao * 1_000);
      const sourceStart = explicit && Math.abs(now - explicit) < 43_200_000 ? explicit : recentFile ? modified : 0;
      const masked = mask(input);
      const current = readMusicData(targetId) as Track | null;
      // File modification time is not a new play. Require a credible explicit start for a consecutive replay.
      const credibleStart = explicit && Math.abs(now-explicit)<43_200_000 ? explicit : 0;
      const minRepeatGap=Math.max(30_000,Math.min(120_000,(current?.duracao||input.duracao||180)*750));
      const samePlay = key === observedKey && (!credibleStart || credibleStart < observedStart + minRepeatGap);
      const sameMask = (current?.excecao?.id ?? null) === (masked.excecao?.id ?? null);
      if (samePlay && sameMask && current) return false;
      if (sourceStart && sourceStart < observedStart && !samePlay) return false;
      const start = samePlay && observedStart ? observedStart : sourceStart || Math.max(now, observedStart + 1);
      const track = masked.excecao ? masked : { ...masked, capa: masked.capa || getTrackCoverSync(masked.titulo, masked.artista) || "" };
      observedKey = key;
      observedStart = start;
      revision++;
      remember(track, start);
      writeBotXmlLastRun(targetId, now);
      if (canReplay && validMusic(track.titulo, track.artista, exceptions)) recordOfflinePlay(targetId, track, start);
      pending = { track, start, source };
      return true;
    };

    const publish = async (work: Play) => {
      const { track, start, source } = work;
      if (lastPublished !== work) {
        await mergeUserDashboardItems(targetId, {
          music_current_title: track.titulo, music_current_artist: track.artista, music_current_cover: track.capa,
          music_current_duration: track.duracao, music_current_duracao: track.duracao, music_start_time: start,
          music_source: source, local_reader_active_at: source === "pasta" ? Date.now() : undefined,
          music_current_excecao: track.excecao || null, music_current_curiosity: "",
          music_current_curiosity_track: trackSignature(track.titulo, track.artista),
          music_current_curiosity_expires_at: null, music_deezer_artist_img: "",
        });
        lastPublished = work;
        if (disposed || pending !== work) return;
        await broadcast.send({ ...track, startTime: start, source });
      }
      if (disposed || pending !== work || !validMusic(track.titulo, track.artista, exceptions)) {
        if (pending === work) pending = undefined;
        return;
      }

      if (source === "online") {
        // Keep the existing online history path usable before the journal RPC is deployed.
        // The journal still retains distinct starts for replay, and existing rows are immutable.
        const date = new Date(start);
        const day = new Intl.DateTimeFormat("sv-SE", { timeZone: stationZone() }).format(date);
        const time = new Intl.DateTimeFormat("pt-BR", {
          timeZone: stationZone(), timeStyle: "medium", hourCycle: "h23",
        }).format(date);
        const key = day + "|" + musicKey(track.artista, track.titulo);
        if (lastHistoryKey !== key) {
          const { error } = await db.from("musicas_tocadas").upsert({
            user_id: targetId, dia: day, horario: time, programa: "",
            musica: track.titulo, artista: track.artista, created_at: date.toISOString(),
          }, { onConflict: "user_id,musica,artista,dia", ignoreDuplicates: true });
          if (error) throw error;
          lastHistoryKey = key;
        }
      }
      if (disposed || pending !== work) return;

      // Keep enrichment within the same polling cycle. A new native or realtime
      // track may update local state while the request completes.
      const cover = track.capa || await fetchTrackCover(track.titulo, track.artista).catch(() => "") || "";
      if (disposed || pending !== work) return;
      const artistImage = await fetchArtistImageCached(track.artista).catch(() => "");
      if (disposed || pending !== work) return;
      const curiosity = await db.functions.invoke("get-music-curiosity", {
        body: { artista: track.artista, musica: track.titulo, userId: targetId, lookupOnly: true },
      }).catch(() => null);
      if (disposed || pending !== work) return;
      // Enrichment is best-effort. Avoid redoing successful lookups on later polls.
      const text = curiosity?.error ? "" : curiosity?.data?.curiosidade || "";
      pending = undefined;
      await mergeUserDashboardItems(targetId, {
        music_start_time: start, music_current_title: track.titulo, music_current_artist: track.artista,
        music_current_cover: cover, music_deezer_artist_img: artistImage || "",
        music_current_curiosity: text, music_current_curiosity_track: trackSignature(track.titulo, track.artista),
        music_current_curiosity_expires_at: text ? new Date(Date.now() + CURIOSITY_TTL_MS).toISOString() : null,
      });
      if (!disposed && observedStart === start && cover) remember({ ...track, capa: cover }, start);
    };

    const broadcast = acquireMusicBroadcast(db, targetId, ({ payload }) => {
        if (!payload || (!("titulo" in payload) && !payload.excecao)) return;
        const start = sourceStartMs(payload.startTime) || sourceStartMs(parseHorarioToTimestamp(payload.horario));
        acceptSnapshot({
          titulo: String(payload.titulo || ""), artista: String(payload.artista || ""),
          capa: String(payload.capa || ""), duracao: Math.max(0, Number(payload.duracao) || 0),
          excecao: payload.excecao,
        }, start || (payload.titulo && !payload.source ? Date.now() : 0));
    }, connected => { broadcastConnected = connected; });

    // The station's broadcast topic may already be subscribed by the mini player.
    // Postgres bindings must be registered before subscribe, on an owned topic.
    let changesChannel: ReturnType<typeof createOwnedRealtimeChannel> | undefined;
    try {
      changesChannel = createOwnedRealtimeChannel(db, `music-db-sync:${targetId}`);
      changesChannel
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "user_settings", filter: `user_id=eq.${targetId}` },
          event => acceptDashboardItems(event.new.dashboard_items))
        .subscribe(status => { changesConnected = status === "SUBSCRIBED"; });
    } catch (error) {
      changesConnected = false;
      console.warn("[music-live-sync] Database subscription unavailable; using polling", error);
    }

    const poll = async () => {
      if (disposed || !navigator.onLine || isReaderActiveOnThisClient()) return;
      if (playerMode) {
        const before = revision;
        const { data, error } = await db.functions.invoke("public-player-data", { body: { slug: targetId, section: "now_playing" } });
        if (error) throw error;
        if (before === revision && data && typeof data.musica === "string") {
          acceptSnapshot({ titulo: data.musica, artista: data.artista || "", capa: data.capa || "", duracao: Number(data.duracao) || 0 },
            sourceStartMs(data.syncTrackStartTime ?? data.musicStartTime));
        }
        return;
      }

      if (settingsReadAt === undefined || Date.now() - settingsReadAt >= 60_000) await syncSettings();
      if (disposed || isReaderActiveOnThisClient()) return;
      if (!nativeConfigured && url && (mode === "online" || mode === "both")) {
        const before = revision;
        let raw = "";
        try {
          const response = await fetch(buildFreshUrl(url), { cache: "no-store", signal: AbortSignal.timeout(4_000) });
          if (response.ok) raw = decodeMusicBytes(await response.arrayBuffer(), response.headers.get("content-type") || "");
        } catch { /* The proxy handles feeds that block direct requests. */ }
        if (disposed) return;
        if (!raw) {
          const response = await db.functions.invoke("fetch-rss", { body: { url } });
          if (response.error) throw response.error;
          raw = String(response.data?.content || "");
          if (!raw) throw new Error("Fonte de música indisponível");
        }
        if (before === revision) ingest(raw, "online");
      }
      if (!disposed && pending) await publish(pending);
      if (!disposed && canReplay) await flushOfflinePlays(targetId);
    };

    const polling = startMusicSyncPolling(poll, () => broadcastConnected && changesConnected, { desktop: Boolean(desktop?.isDesktop) });
    let nativeCheckedAt: number | undefined;
    const nativePolling = desktop?.readLocalMusicSource && startMusicSyncPolling(async () => {
      if (disposed || isReaderActiveOnThisClient()) return;
      const now = Date.now();
      if (nativeCheckedAt === undefined || now - nativeCheckedAt >= 15_000) {
        const source = await desktop.getLocalMusicSource?.(targetId);
        if (disposed) return;
        nativeCheckedAt = now;
        nativeConfigured = Boolean(source?.configured) && (settingsReadAt === undefined || mode !== "online");
      }
      if (!nativeConfigured) return;
      const result = await desktop.readLocalMusicSource(targetId);
      if (disposed) return;
      if (result?.changed && result.content) {
        lastNativeContent = { content: result.content, lastModified: result.lastModified };
        if (ingest(result.content, "pasta", result.lastModified)) polling.refresh(true);
      }
    }, () => false, { local: true });

    const resume = () => {
      nativeCheckedAt = undefined;
      nativePolling?.refresh();
      polling.refresh();
    };
    const onVisibility = () => { if (document.visibilityState !== "hidden") resume(); };
    const onRulesChanged = () => {
      exceptions = remoteRules ? includePendingMusicExceptions(targetId, remoteRules) : readCachedMusicExceptions(targetId);
      settingsReadAt = undefined;
      if (nativeConfigured && lastNativeContent) ingest(lastNativeContent.content, "pasta", lastNativeContent.lastModified);
      nativePolling?.refresh();
      polling.refresh(true);
    };
    const unsubscribe = desktop?.onLocalMusicChanged?.(id => { if (id === targetId) nativePolling?.refresh(true); });
    window.addEventListener("online", resume);
    window.addEventListener(MUSIC_EXCEPTIONS_CHANGED, onRulesChanged);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      unsubscribe?.();
      nativePolling?.stop();
      polling.stop();
      window.removeEventListener("online", resume);
      window.removeEventListener(MUSIC_EXCEPTIONS_CHANGED, onRulesChanged);
      document.removeEventListener("visibilitychange", onVisibility);
      broadcast.release();
      if (changesChannel) void db.removeChannel(changesChannel);
    };
  }, [db, user?.id, targetId, enabled, playerMode]);
}
