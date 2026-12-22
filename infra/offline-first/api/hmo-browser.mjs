import { calendarCallback } from "./local-google-calendar.mjs";

const root = "/housemix-local-api";
const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const domain = "(?:citations|promotions|campaigns|ads-categories|presenters|clients|blitz|agenda|promo-screen|broadcast|studio-web|studio-images|teleprompters|vmix-connections|vmix-buttons|vmix-presets|station-profile|station-settings|ouvintes|sorteio-premios|sorteio-sorteios|sorteio-premio-programas|audience-history)";
const routes = {
  GET: new RegExp(`^/v1/(?:operators/session|programs(?:/binding|/broadcast\\.xml|/studio-images\\.xml|/changes|/teleprompter-live|/ads-report|/interaction-history|/blitz-history|/scripts(?:/(?:head|${uuid}))?|/commercial/(?:head|${domain}|studio-web/${uuid})|/media/[0-9a-f]{64}(?:\\.png)?)?|interactivity/(?:head|changes|chat|activities(?:/${uuid}/results)?))$`),
  POST: new RegExp(`^/v1/(?:operators/(?:login|logout)|programs/(?:commercial/media|teleprompter-live|teleprompter-active|blitz-expiry|scripts/${uuid}/fm-xml)|interactivity/(?:chat|activities/${uuid}/(?:votes|import)))$`),
  PUT: new RegExp(`^/v1/(?:programs/(?:commercial/${domain}/|scripts/)?|interactivity/activities/)${uuid}$`),
};
const musicCatalogueRoutes = {
  GET: /^\/v1\/music(?:\/(?:curiosities|missing-curiosities|blocked|changes))?$/,
  POST: /^\/v1\/music\/curiosities\/import$/,
  PUT: /^\/v1\/music\/(?:curiosities|blocked)$/,
};
const googleRoutes={GET:/^\/v1\/agenda\/google\/events$/,POST:/^\/v1\/agenda\/google\/(?:connect|disconnect)$/};

export function localHmoBrowser({ origin, deviceKey }) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.origin !== origin ||
      !/^[A-Za-z0-9_-]{32,256}$/.test(deviceKey ?? "")) throw Error("invalid_hmo_browser_configuration");
  return (req, res, next) => {
    if (!req.path.startsWith(root + "/")) return next();
    res.set("Cache-Control", "no-store");
    const path = req.path.slice(root.length);
    if(req.method==="GET"&&path===calendarCallback){
      req.url=req.url.slice(root.length);
      return next();
    }
    if (!routes[req.method]?.test(path) && !musicCatalogueRoutes[req.method]?.test(path) && !googleRoutes[req.method]?.test(path))
      return res.status(404).json({ error:"not_found" });
    if (req.get("sec-fetch-site") !== "same-origin" || req.get("x-housemix-browser") !== "1" ||
        (req.method !== "GET" && req.get("origin") !== origin)) {
      return res.status(403).json({ error:"invalid_hmo_browser_origin" });
    }
    if (req.method !== "GET" && path !== "/v1/programs/commercial/media" && !req.is("application/json"))
      return res.status(415).json({error:"invalid_hmo_browser_content"});
    req.headers.authorization = "Bearer " + deviceKey;
    req.url = req.url.slice(root.length);
    return next();
  };
}

