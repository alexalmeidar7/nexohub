import { createServer } from "node:https";

const snapshotPaths = new Set(["/v1/xml-snapshot", "/v1/weather-snapshot"]);
const programReads = new Set(["/v1/me", "/v1/operators/session", "/v1/programs", "/v1/programs/broadcast.xml", "/v1/programs/studio-images.xml", "/v1/programs/binding", "/v1/programs/changes"]);
const programPosts = new Set(["/v1/operators/login", "/v1/operators/logout"]);
export const lanWorkstationEnrollment = Symbol("lanWorkstationEnrollment");
function programRoute(method, path) {
  if (method === "GET") return programReads.has(path) ||
    /^\/v1\/programs\/commercial\/(head|citations|promotions)$/.test(path) ||
    path === "/v1/programs/scripts" || path === "/v1/programs/scripts/head" ||
    /^\/v1\/programs\/scripts\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(path) ||
    /^\/v1\/programs\/media\/[a-f0-9]{64}(?:\.png)?$/.test(path);
  if (method === "POST") return programPosts.has(path);
  return method === "PUT" && (path === "/v1/programs/changes/checkpoint" ||
    /^\/v1\/programs\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(path));
}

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
    return !!budget && ++budget.requests <= 120;
  }
  const server = createServer(tls, (req, res) => {
    const peer = req.socket.remoteAddress;
    if (!allows(peer)) { res.writeHead(403).end(); return; }
    const path = req.url?.split("?", 1)[0];
    const snapshot = snapshotPaths.has(path) && ["GET", "POST"].includes(req.method);
    const distribution = (programs || music) && !req.headers.origin && req.method === "GET" && path === "/v1/distribution";
    const pairing = enrollment && (programs || music) && !req.headers.origin &&
      req.method === "POST" && req.url === "/v1/devices/enroll";
    const musicRead = music && !req.headers.origin && (
      (req.method === "GET" && ["/v1/me","/v1/operators/session","/v1/music","/v1/music/binding","/v1/music/changes","/v1/music/curiosities","/v1/music/missing-curiosities","/v1/music/blocked"].includes(path)) ||
      (req.method === "POST" && programPosts.has(path)));
    const interaction = interactivity && programs && !req.headers.origin && (
      req.method === "GET" && (/^\/v1\/interactivity\/(activities|chat|changes|head)$/.test(path) ||
        /^\/v1\/interactivity\/activities\/[a-f0-9-]{36}\/results$/.test(path)) ||
      req.method === "POST" && (path === "/v1/interactivity/chat" ||
        /^\/v1\/interactivity\/activities\/[a-f0-9-]{36}\/votes$/.test(path)));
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
  server.maxConnections = 32;
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  return server;
}
