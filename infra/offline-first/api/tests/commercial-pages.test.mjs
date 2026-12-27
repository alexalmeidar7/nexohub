import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createLocalProgramApi } from "../../../../desktop/local-program-api.cjs";

test("a station with more than 25 sponsors, events or blitzes loads every page", async () => {
  // The server answers these three lists in pages of 50.
  const ids = Array.from({ length: 60 }, randomUUID).sort();
  const server = createServer((req, res) => {
    const after = new URL(req.url, "http://x").searchParams.get("after"), rest = ids.filter(id => !after || id > after), rows = rest.slice(0, 50).map(id => ({ id, version: 1, data: {} }));
    res.writeHead(200, { "content-type": "application/json", "x-housemix-local-process": "1" }).end(JSON.stringify({ rows, next: rest.length > 50 ? rows.at(-1).id : null, conflicts: 0, sourceCount: 60, canWrite: true }));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const api = createLocalProgramApi({ HOUSEMIX_ENABLE_LOCAL_PROGRAMS: "true", HOUSEMIX_PROGRAMS_API_URL: "http://127.0.0.1:" + server.address().port,
      HOUSEMIX_PROGRAMS_OWNER_ID: randomUUID(), HOUSEMIX_PROGRAMS_DEVICE_KEY: "a".repeat(43), HOUSEMIX_LOCAL_WORKSPACE_APPROVED: "true" });
    assert.equal((await api.commercialList("a".repeat(43), "clients")).rows.length, 60);
  } finally { server.closeAllConnections(); server.close(); }
});
