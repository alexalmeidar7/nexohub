import { WebSocket, WebSocketServer } from "ws";
import { acknowledgePrograms, loadProgramEvents, programCursorExists, validCursor } from "./program-routes.mjs";
import { createSmartDistribution } from "./smart-distribution.mjs";

export function attachProgramRealtime(server, db, authenticate, { heartbeatMs = 10_000, allowUpgrade = () => true, stream = 'programs', skipPath = () => false, loadEvents = loadProgramEvents, cursorExists = programCursorExists, acknowledge = acknowledgePrograms, distribution = createSmartDistribution() } = {}) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });
  const connections = new Map();
  const pending = new Set();
  let closing = false;
  const reject = (socket, status) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);

  async function upgrade(request, socket, head) {
    if (skipPath(request.url)) return;
    socket.on("error", () => socket.destroy());
    if (!allowUpgrade(request)) return reject(socket, "403 Forbidden");
    if (closing || connections.size + pending.size >= 32) return reject(socket, "503 Service Unavailable");
    const match = /^\/v1\/(programs|music|scripts|commercial)\/realtime\?after=(\d{1,19})$/.exec(request.url);
    if (!match || match[1] !== stream || !validCursor(match[2]) || request.headers.origin) return reject(socket, "400 Bad Request");
    const state = { cursor: match[2], confirmed: null, page: null, busy: false, dirty: false, pong: true };
    pending.add(socket);
    const timeout = setTimeout(() => socket.destroy(), 5000);
    try {
      const device = await authenticate(request.headers);
      if (socket.destroyed || closing) return;
      if (!device) return reject(socket, "401 Unauthorized");
      state.device = device;
      const exists = await cursorExists(db, device.tenant_id, state.cursor);
      if (socket.destroyed || closing) return;
      if (!exists) return reject(socket, "409 Conflict");
      sockets.handleUpgrade(request, socket, head, ws => subscribe(ws, state, request.headers));
    } catch {
      if (!socket.destroyed) reject(socket, "503 Service Unavailable");
    } finally {
      pending.delete(socket);
      clearTimeout(timeout);
    }
  }

  function subscribe(ws, state, headers) {
    const { tenant_id: tenant, id: device } = state.device;
    async function authorized() {
      const current = await authenticate(headers);
      if (current?.id === device && current?.tenant_id === tenant) return true;
      ws.close(1008, "session revoked");
      return false;
    }
    function send(message) {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (ws.bufferedAmount > 256 * 1024) return ws.terminate();
      ws.send(JSON.stringify(message));
    }
    async function pump() {
      if (state.busy || state.page || ws.readyState !== WebSocket.OPEN) return;
      state.busy = true;
      state.dirty = false;
      try {
        if (!await authorized()) return;
        const cursor = state.cursor;
        const events = (await distribution.read(tenant, stream, cursor, () => loadEvents(db, tenant, cursor))).slice(0, 50);
        if (ws.readyState !== WebSocket.OPEN) return;
        // Nothing left to send: this computer has everything that was saved.
        if (!events.length) { if (!state.dirty) distribution.received(tenant, stream, device); return; }
        if (events.some((event, index) => BigInt(event.sequence) !== BigInt(state.cursor) + BigInt(index + 1))) {
          return ws.close(1008, "snapshot required");
        }
        state.page = { cursor: events.at(-1).sequence, deadline: Date.now() + 30_000 };
        send({ type: stream, cursor: state.page.cursor, events });
      } catch {
        ws.close(1011, "journal unavailable");
      } finally {
        state.busy = false;
        if (state.dirty && !state.page) void pump();
      }
    }
    function wake() {
      state.dirty = true;
      if (!state.page) void pump();
    }
    ws.on("message", async (raw, binary) => {
      let ack;
      try { if (!binary) ack = JSON.parse(raw.toString()); } catch {}
      if (ack?.type === "ack" && ack.cursor === state.confirmed && state.confirmed !== null) {
        return send({ type: "confirmed", cursor: state.confirmed });
      }
      if (state.acking && ack?.type === "ack" && ack.cursor === state.page?.cursor) return;
      if (state.busy || ack?.type !== "ack" || !state.page || ack.cursor !== state.page.cursor) {
        return ws.close(1008, "invalid acknowledgment");
      }
      state.busy = true;
      state.acking = true;
      try {
        if (!await authorized()) return;
        const saved = await acknowledge(db, tenant, device, ack.cursor);
        if (!saved) return ws.close(1008, "snapshot required");
        state.cursor = ack.cursor;
        state.confirmed = ack.cursor;
        state.page = null;
        send({ type: "confirmed", cursor: state.cursor });
      } catch {
        ws.close(1011, "checkpoint unavailable");
      } finally {
        state.acking = false;
        state.busy = false;
        if (!state.page) void pump();
      }
    });
    ws.on("pong", () => { state.pong = true; });
    ws.on("error", () => ws.terminate());
    const unsubscribe = distribution.subscribe(tenant, stream, device, wake);
    ws.once("close", () => {
      unsubscribe();
      connections.delete(ws);
    });
    async function checkPendingSession() {
      if (state.checking || state.busy || !state.page) return;
      state.checking = true;
      try { await authorized(); }
      catch { ws.close(1011, "session unavailable"); }
      finally { state.checking = false; }
    }
    connections.set(ws, { state, pump, checkPendingSession });
    wake();
  }

  server.on("upgrade", upgrade);
  const heartbeat = setInterval(() => {
    for (const [ws, { state, pump, checkPendingSession }] of connections) {
      if (!state.pong || state.page?.deadline < Date.now()) {
        ws.terminate();
      } else if (ws.readyState === WebSocket.OPEN) {
        state.pong = false;
        ws.ping();
        if (state.page) void checkPendingSession();
        else void pump();
      }
    }
  }, heartbeatMs);
  heartbeat.unref();
  return {
    wake(tenant) {
      distribution.publish(tenant, stream);
    },
    close() {
      closing = true;
      clearInterval(heartbeat);
      server.removeListener("upgrade", upgrade);
      for (const socket of pending) socket.destroy();
      for (const ws of connections.keys()) ws.terminate();
      sockets.close();
    },
  };
}
