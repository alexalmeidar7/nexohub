import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { prepareStorageMedia } from "../station-storage.mjs";
import { collectScriptImageReferences } from "../station-script-media.mjs";

test("script media considers only established image fields and preserves the source", async () => {
  const origin = "https://stationfixture.supabase.co";
  const source = origin + "/storage/v1/object/public/script/lead.png";
  const unrelated = origin + "/storage/v1/object/public/script/unrelated.png";
  const participants = JSON.stringify({
    participantes: [{ imagemUrl: unrelated }],
    escaladaList: [{ imagemUrl: source }, "Headline"],
    blocos: [{ noticias: [{ imagemUrl: source }, { imagemUrl: "https://external.invalid/image.png" }] }],
  });
  const scripts = [{ id: "scriptA", participantes: participants }, { id: "scriptB", participantes: "invalid" }];
  const media = collectScriptImageReferences(scripts);
  const fetched = [];
  const stats = await prepareStorageMedia({ projected: media.projected, objects: new Map() }, {
    origin, maxBytes: 5, maxRequests: 1,
    fetchObject(url) {
      fetched.push(url);
      return new Response("image", { headers: { "content-type": "image/png", "content-length": "5" } });
    },
  });
  assert.deepEqual(fetched, [source]);
  assert.equal(stats.bytes, 5);
  const sha256 = createHash("sha256").update("image").digest("hex");
  assert.deepEqual([...media.resolved()], [["scriptA", [{ source, sha256 }]]]);
  assert.equal(scripts[0].participantes, participants);
});

test("archives embedded roteiro artwork without requiring a cloud connection", () => {
  const source = "data:image/png;base64," + Buffer.alloc(9000, 7).toString("base64");
  const script = id => ({ id, participantes: JSON.stringify({ escaladaList: [{ imagemUrl: source }] }) });
  const records = [script("one"), script("two")];
  const original = JSON.stringify(records);
  const result = collectScriptImageReferences(records);
  const hash = createHash("sha256").update(Buffer.alloc(9000, 7)).digest("hex");
  assert.equal(result.projected.length, 0);
  assert.equal(result.objects.size, 1);
  assert.equal(result.objects.get(hash).bytes.length, 9000);
  assert.equal(result.invalidInlineReferences, 0);
  assert.deepEqual([...result.resolved()], records.map(({ id }) => [id, [{ source, sha256: hash }]]));
  assert.equal(JSON.stringify(records), original);
});

test("reports invalid embedded images rather than silently claiming they migrated", () => {
  const result = collectScriptImageReferences([{ id: "one", participantes: JSON.stringify({
    blocos: [{ noticias: [{ imagemUrl: "data:image/svg+xml;base64,AAAA" }] }],
  }) }]);
  assert.equal(result.invalidInlineReferences, 1);
  assert.equal(result.objects.size, 0);
  assert.equal(result.resolved().size, 0);
});

test("rejects unverified internal media references in an imported source", () => {
  const hash = "a".repeat(64);
  const source = `/__housemix_program_media/${hash}`;
  const records = [{ id: "one", participantes: JSON.stringify({ escaladaList: [{ imagemUrl: source }] }) }];
  const result = collectScriptImageReferences(records);
  assert.equal(result.resolved().size, 0);
  assert.equal(result.objects.size, 0);
  assert.equal(result.projected.length, 0);
});
