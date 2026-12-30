import { createServer } from "node:https";

const snapshotPaths = new Set(["/v1/xml-snapshot", "/v1/weather-snapshot"]);
const sessionPosts = new Set(["/v1/operators/login", "/v1/operators/logout", "/v1/operators/resume"]);
export const lanWorkstationEnrollment = Symbol("lanWorkstationEnrollment");
// A secondary House Mix runs the same screens as the principal, so every station route opens to it. What stays on
// the principal: its operators' provisioning and management, invites, backups, replays and server services.
const uuid = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const stationReads = new RegExp("^/v1/(?:me|devices/station|operators/session|team(?:/(?:me|link|people|computers))?|programs(?:/(?!backup)[a-z0-9./-]+)?|telemetry/(?:dashboard|errors|report))$", "i");
const stationWrites = {
  POST: new RegExp(`^/v1/(?:programs/(?:commercial/media|vmix-clicks|vmix-command|vmix-view|presenter-swap|linkbio-publish|social|vmix-keys(?:/active|/${uuid}/(?:take|result))?|news-text|feed|blitz-expiry|teleprompter-active|teleprompter-live|scripts/${uuid}/fm-xml)|` +
    `telemetry/(?:errors|heartbeat|errors/${uuid}/resolve)|team/(?:people|[a-z]+/password|devices/${uuid}/(?:approve|remove)))$`, "i"),
  PUT: new RegExp(`^/v1/(?:team/[a-z]+|programs/(?:changes/checkpoint|${uuid}|scripts/${uuid}|commercial/[a-z-]+/${uuid}))$`, "i"),
};
function programRoute(method, path) {
  if (method === "GET") return stationReads.test(path);
  return method === "POST" && sessionPosts.has(path) || stationWrites[method]?.test(path) === true;
}
const musicWrites = { PUT: new Set(["/v1/music/curiosities", "/v1/music/blocked", "/v1/music/blocked-images", "/v1/music/curiosity-now"]), POST: new Set(["/v1/music/curiosities/import", "/v1/music/cleaning"]) };
/** The routes a computer of the station uses, for the entrance from outside (online-access.mjs). */
export const stationRoute = (method, path) => programRoute(method, path) ||
  method === "GET" && (/^\/v1\/(?:music|music\/(?:binding|changes|curiosities|missing-curiosities|blocked|cleaning)|distribution)$/.test(path) || /^\/v1\/interactivity\/(?:activities(?:\/[a-f0-9-]{36}\/results)?|chat|changes|head)$/.test(path)) ||
  musicWrites[method]?.has(path) === true || method === "PUT" && /^\/v1\/interactivity\/activities\/[a-f0-9-]{36}$/.test(path);
// A full House Mix reads its XML feeds every few seconds and opens whole screens at once.
const requestsPerMinute = 3000;

export function createSnapshotLanServer({ tls, allows, handle, now = Date.now, programs = false, music = false, enrollment = false, interactivity = false }) {
  if (!tls?.key || !tls?.cert || typeof allows !== "function") {
    throw new Error("Snapshot LAN requires TLS and peer authorization.");
  }
  const peers = new Map();
  function withinBudget(peer) {
    const minute = Math.floor(now() / 60_000);
    for (const [key, budget] of peers) if (budget.minute !== minute) peers.delete(key);
    let budget = peers.get(peer);
    if (!budget && peers.size < 128) {
      budget = { minute, requests: 0 };
      peers.set(peer, budget);
    }
    return !!budget && ++budget.requests <= requestsPerMinute;
  }
  const server = createServer(tls, (req, res) => {
    const peer = req.socket.remoteAddress;
    if (!allows(peer)) { res.writeHead(403).end(); return; }
    const path = req.url?.split("?", 1)[0];
    const snapshot = snapshotPaths.has(path) && ["GET", "POST"].includes(req.method);
    const distribution = (programs || music) && !req.headers.origin && req.method === "GET" && path === "/v1/distribution";
    const pairing = enrollment && (programs || music) && !req.headers.origin &&
      req.method === "POST" && ["/v1/devices/enroll", "/v1/team/hello", "/v1/team/join"].includes(req.url);
    const musicRead = music && !req.headers.origin && (
      (req.method === "GET" && ["/v1/me","/v1/operators/session","/v1/music","/v1/music/binding","/v1/music/changes","/v1/music/curiosities","/v1/music/missing-curiosities","/v1/music/blocked","/v1/music/cleaning"].includes(path)) ||
      (req.method === "POST" && sessionPosts.has(path)) || musicWrites[req.method]?.has(path));
    const interaction = interactivity && programs && !req.headers.origin && (
      req.method === "GET" && (/^\/v1\/interactivity\/(activities|chat|changes|head)$/.test(path) ||
        /^\/v1\/interactivity\/activities\/[a-f0-9-]{36}\/results$/.test(path)) ||
      req.method === "PUT" && /^\/v1\/interactivity\/activities\/[a-f0-9-]{36}$/.test(path) ||
      req.method === "POST" && (path === "/v1/interactivity/chat" ||
        /^\/v1\/interactivity\/activities\/[a-f0-9-]{36}\/(?:votes|import)$/.test(path)));
    if (!snapshot && !distribution && !pairing && !musicRead && !interaction && !(programs && !req.headers.origin && programRoute(req.method, path))) {
      res.writeHead(404).end();
      return;
    }
    if (!withinBudget(peer)) { res.writeHead(429, { "Retry-After": "60" }).end(); return; }
    if (pairing) req[lanWorkstationEnrollment] = true;
    handle(req, res);
  });
  // Only the authenticated Programs upgrade handler can call this gate.
  server.allowProgramsUpgrade = req => programs && !req.headers.origin &&
    allows(req.socket.remoteAddress) && withinBudget(req.socket.remoteAddress);
  server.allowMusicUpgrade = req => music && !req.headers.origin &&
    allows(req.socket.remoteAddress) && withinBudget(req.socket.remoteAddress);
  server.maxConnections = 256;
  server.requestTimeout = 60_000;
  server.headersTimeout = 5_000;
  return server;
}
