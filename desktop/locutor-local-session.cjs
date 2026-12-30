"use strict";

function createLocutorLocalSession(api, profile, watch) {
  let session;
  let stopWatching;
  let generation = 0;
  let cachedBytes = 0;
  const mediaCache = new Map();
  const pendingMedia = new Map();

  function clearMedia() {
    cachedBytes = 0;
    mediaCache.clear();
    pendingMedia.clear();
  }

  function loadMedia(token, sha, attempt) {
    if (!/^[a-f0-9]{64}$/.test(typeof sha === "string" ? sha : "")) throw Error("invalid_media_reference");
    const cached = mediaCache.get(sha);
    if (cached) return Promise.resolve(cached);
    if (!pendingMedia.has(sha)) {
      const request = api.media(token, sha).then(value => {
        if (generation === attempt && typeof value === "string" && value.length <= 8 * 1024 * 1024) {
          while (cachedBytes + value.length > 8 * 1024 * 1024) {
            const oldest = mediaCache.keys().next().value;
            cachedBytes -= mediaCache.get(oldest).length;
            mediaCache.delete(oldest);
          }
          mediaCache.set(sha, value);
          cachedBytes += value.length;
        }
        return value;
      }).finally(() => { if (pendingMedia.get(sha) === request) pendingMedia.delete(sha); });
      pendingMedia.set(sha, request);
    }
    return pendingMedia.get(sha);
  }

  async function invalidate() {
    generation++;
    const previous = session;
    session = undefined;
    clearMedia();
    stopWatching?.();
    stopWatching = undefined;
    if (previous) await api.logout(previous).catch(() => {});
  }

  return {
    async login(credentials) {
      const attempt = ++generation;
      const previous = session;
      session = undefined;
      clearMedia();
      stopWatching?.();
      stopWatching = undefined;
      if (previous) await api.logout(previous).catch(() => {});
      const logged = await api.session(credentials);
      const { token, user } = logged;
      if (typeof token !== "string" || !token) throw Error("invalid_local_session");
      try {
        const binding = await api.binding(token);
        if (binding?.sourceOwner !== profile.sourceOwner || binding.slug !== profile.slug) {
          throw Error("local_station_mismatch");
        }
        if (!["owner", "admin", "operator", "viewer"].includes(user?.role)) throw Error("invalid_local_role");
        if (generation !== attempt) throw Error("invalid_local_session");
        stopWatching = watch?.(api, token, () => {
          if (generation === attempt) void invalidate();
        });
        session = token;
        return { slug: profile.slug, role: user.role === "viewer" ? "viewer" : "operator", resume: logged.resume ?? credentials.resume, email: user.email };
      } catch (error) {
        await api.logout(token).catch(() => {});
        throw error;
      }
    },
    logout: invalidate,
    async run(operation, value) {
      const token = session;
      if (!token) throw Error("invalid_local_session");
      const attempt = generation;
      try {
        let result;
        if (operation === "snapshot") {
          const [programs, promotions, citations, promoScreen, company, settings, blitz, polls, battles, buttons] = await Promise.all([
            api.read(token),
            api.commercialList(token, "promotions").catch(unimported),
            api.commercialList(token, "citations").catch(unimported),
            api.commercialList(token, "promo-screen").catch(() => null),
            ...["station-profile", "station-settings", "blitz", "poll-history", "battle-history", "vmix-buttons"].map(domain => api.commercialList(token, domain).catch(() => null)),
          ]);
          // Only what this screen shows: the station's settings also hold the vMix address and password.
          const weather = settings?.rows?.[0]?.data;
          result = { programs, promotions, citations, promoScreen, company: company?.rows?.[0]?.data ?? null,
            weather: weather ? { weather_city: weather.weather_city, weather_lat: weather.weather_lat, weather_lon: weather.weather_lon } : null,
            blitz: blitz?.rows ?? [], polls: polls?.rows ?? [], battles: battles?.rows ?? [],
            shortcuts: (buttons?.rows ?? []).filter(row => typeof row.data?.shortcut === "string" && row.data.shortcut.trim())
              .map(row => ({ id: row.id, nome: String(row.data.nome || "Botão personalizado"), shortcut: row.data.shortcut.trim(), category: buttonCategory(row.data) })) };
        } else if (operation === "media") {
          result = await loadMedia(token, value, attempt);
        } else if (operation === "interactivity") {
          if (value?.method !== "GET" && value?.method !== "POST") throw Error("invalid_locutor_local_operation");
          result = await api.interactivity(token, value);
        } else if (operation === "audience") {
          result = await api.audience(token, value);
        } else if (operation === "vmix-keys") {
          // The Locutor presses and looks; receiving keys belongs to the vMix Control.
          if (value?.action !== "press" && value?.action !== "state") throw Error("invalid_locutor_local_operation");
          result = await api.vmixKeys(token, value);
        } else if (operation === "presenter-swap") {
          result = await api.presenterSwap(token, value);
        } else if (operation === "people" || operation === "person") {
          result = await api.team(token, { ...value, op: operation });
        } else if (operation === "vmix-scores") {
          result = await api.vmixScores(token);
        } else throw Error("invalid_locutor_local_operation");
        if (generation !== attempt || session !== token) throw Error("invalid_local_session");
        return result;
      } catch (error) {
        if (generation === attempt && /^(?:invalid_local_session|invalid_device_credentials)$/.test(error.message)) {
          await invalidate();
        }
        throw error;
      }
    },
  };
}

const buttonCategory = data => String(data.category || (Array.isArray(data.commands) ? data.commands.find(command => command?._buttonCategory)?._buttonCategory : "") || "OUTROS").trim();

function unimported(error) {
  if (error.message === "commercial_import_required") return null;
  throw error;
}

module.exports = { createLocutorLocalSession };
