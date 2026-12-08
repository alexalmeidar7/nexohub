import { createServer } from "node:https";

const snapshotPaths = new Set(["/v1/xml-snapshot", "/v1/weather-snapshot"]);

export function createSnapshotLanServer({ tls, allows, handle, now = Date.now }) {
  if (!tls?.key || !tls?.cert || typeof allows !== "function") {
    throw new Error("Snapshot LAN requires TLS and peer authorization.");
  }
  const peers = new Map();
  const server = createServer(tls, (req, res) => {
    const peer = req.socket.remoteAddress;
    if (!allows(peer)) { res.writeHead(403).end(); return; }
    if (!snapshotPaths.has(req.url?.split("?", 1)[0]) || !["GET", "POST"].includes(req.method)) {
      res.writeHead(404).end();
      return;
    }
    const minute = Math.floor(now() / 60_000);
    for (const [key, budget] of peers) if (budget.minute !== minute) peers.delete(key);
    let budget = peers.get(peer);
    if (!budget && peers.size < 128) {
      budget = { minute, requests: 0 };
      peers.set(peer, budget);
    }
    if (!budget || ++budget.requests > 120) { res.writeHead(429, { "Retry-After": "60" }).end(); return; }
    handle(req, res);
  });
  server.maxConnections = 32;
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  return server;
}
