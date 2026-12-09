import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocket } from "ws";
import { attachProgramRealtime } from "../program-realtime.mjs";

test("pending page heartbeat does not reject durable ACK, including repeated ACK", { timeout: 6000 }, async () => {
  let heartbeatStarted, releaseHeartbeat, releaseAck, ackStarted;
  const heartbeat = new Promise(resolve => heartbeatStarted = resolve);
  const heartbeatGate = new Promise(resolve => releaseHeartbeat = resolve);
  const ackGate = new Promise(resolve => releaseAck = resolve);
  const ackPending = new Promise(resolve => ackStarted = resolve);
  const device = { id: "device", tenant_id: "station" };
  let authCalls = 0;
  let saves = 0;
  const db = async (parts, ...values) => {
    const query = parts.join("?");
    if (query.includes("INSERT INTO housemix_program_checkpoints")) {
      saves++;
      ackStarted();
      await ackGate;
      return [{ cursor: "1" }];
    }
    if (query.includes("SELECT id, sequence::text")) {
      return values[1] === "0" ? [{ id: "event", sequence: "1", program_id: "p", version: 1, data: {} }] : [];
    }
    throw new Error("unexpected query");
  };
  const server = createServer();
  const realtime = attachProgramRealtime(server, db, async () => {
    if (++authCalls === 3) {
      heartbeatStarted();
      await heartbeatGate;
    }
    return device;
  }, { heartbeatMs: 100 });
  let ws;
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    ws = new WebSocket("ws://127.0.0.1:" + server.address().port + "/v1/programs/realtime?after=0");
    const [first] = await once(ws, "message");
    assert.equal(JSON.parse(first).cursor, "1");
    await heartbeat;
    const confirmed = once(ws, "message");
    ws.send(JSON.stringify({ type: "ack", cursor: "1" }));
    await ackPending;
    ws.send(JSON.stringify({ type: "ack", cursor: "1" }));
    releaseAck();
    const [reply] = await confirmed;
    assert.deepEqual(JSON.parse(reply), { type: "confirmed", cursor: "1" });
    assert.equal(saves, 1);
    releaseHeartbeat();
    assert.equal(ws.readyState, WebSocket.OPEN);
  } finally {
    releaseAck();
    releaseHeartbeat();
    ws?.terminate();
    realtime.close();
    await new Promise(resolve => server.close(resolve));
  }
});
