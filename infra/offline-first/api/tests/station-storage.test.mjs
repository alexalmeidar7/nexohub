import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { prepareStorageMedia } from "../station-storage.mjs";
import { openStationArchive } from "../station-storage-archive.mjs";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("a pinned station archive resolves signed media offline and rejects altered bytes and foreign owners", async () => {
  const root = await mkdtemp(join(tmpdir(),"station-archive-"));
  const binding = {origin,ownerId:randomUUID(),stationId:randomUUID(),tenantId:randomUUID()};
  const key = "a".repeat(64);
  const folder = join(root,"objects","aa");
  await mkdir(folder,{recursive:true});
  const file = join(root,"archive.json");
  const path = "/storage/v1/object/authenticated/art/logo";
  const manifest = JSON.stringify({...binding,objects:[{path,key,sha256:digest,bytes:3,mime:"image/png"}]});
  const receipt = createHash("sha256").update(manifest).digest("hex");
  await writeFile(file,manifest,{flag:"wx"});
  await assert.rejects(openStationArchive(file,receipt,{...binding,ownerId:randomUUID()}),/scope/);
  await assert.rejects(openStationArchive(file,"0".repeat(64),binding),/mismatch/);
  const archive = await openStationArchive(file,receipt,binding);
  const options = {origin,archive,maxBytes:3,maxRequests:0,fetchObject:()=>assert.fail("unexpected network")};
  const record = {capa:origin+"/storage/v1/object/sign/art/logo?token=expired"};
  await writeFile(join(folder,key),"bad",{flag:"wx"});
  await assert.rejects(prepareStorageMedia({objects:new Map(),projected:[record]},options),/digest/);
  await writeFile(join(folder,key),"art");
  const media = {objects:new Map(),projected:[record]};
  const result = await prepareStorageMedia(media,options);
  assert.equal(result.requests,0);
  assert.equal(result.archiveReads,1);
  assert.equal(record.capa,"/__housemix_program_media/"+digest);
  assert.equal(media.objects.get(digest).bytes.toString(),"art");
});

const origin = "https://stationfixture.supabase.co";
const object = name => `${origin}/storage/v1/object/public/station-art/${name}`;
const digest = createHash("sha256").update("art").digest("hex");
const image = () => new Response("art", { headers: { "content-length": "3", "content-type": "image/png" } });

test("migrates only referenced public Storage artwork and stores one copy of repeated bytes", async () => {
  const records = [{ capa: object("one"), selo: object("one"), thumb: object("two"),
    foto: "https://anotherfixture.supabase.co/storage/v1/object/public/station-art/private",
    background_url: object("signed") + "?token=synthetic" }];
  const media = { projected: records, objects: new Map() };
  const requests = [];
  const result = await prepareStorageMedia(media, { origin, maxBytes: 6, maxRequests: 2,
    fetchObject: async (url, options) => { requests.push(url); assert.equal(options.redirect, "error"); return image(); } });
  assert.deepEqual(requests, [object("one"), object("two")]);
  assert.deepEqual(result, { requests: 2, bytes: 6, cached: 0, deferred: 0 });
  assert.equal(records[0].capa, `/__housemix_program_media/${digest}`);
  assert.equal(records[0].thumb, records[0].capa);
  assert.equal(records[0].selo, records[0].capa);
  assert.equal(media.objects.size, 1);
  assert.match(records[0].foto, /anotherfixture/);
  assert.match(records[0].background_url, /token=synthetic/);
});

test("reuses verified hashes and makes no additional requests after a throttling response", async () => {
  const cacheUrl = object(digest + ".png");
  const records = [{ capa: cacheUrl, selo: object("busy"), thumb: object("later") }];
  const stats = await prepareStorageMedia({ projected: records, objects: new Map() }, {
    origin, maxBytes: 10, maxRequests: 3, cached: new Map([[cacheUrl, digest]]),
    fetchObject: async url => {
      assert.equal(url, object("busy"));
      return new Response(null, { status: 429 });
    },
  });
  assert.deepEqual(stats, { requests: 1, bytes: 0, cached: 1, deferred: 2 });
  assert.equal(records[0].capa, `/__housemix_program_media/${digest}`);
  assert.equal(records[0].thumb, object("later"));
});

test("uses the station owner's scoped session only for private objects at the configured origin", async () => {
  const jwt = claims => Buffer.from("{}").toString("base64url") + "." +
    Buffer.from(JSON.stringify(claims)).toString("base64url") + ".synthetic";
  const owner = "station-owner";
  const claims = { iss: origin + "/auth/v1", sub: owner, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 300 };
  const accessToken = jwt(claims);
  const apiKey = "sb_publishable_testfixture";
  const privateAsset = origin + "/storage/v1/object/authenticated/station-art/private.png";
  const record = {
    capa: origin + "/storage/v1/object/sign/station-art/private.png?token=expired-synthetic-link",
    selo: privateAsset,
    thumb: object("public.png"),
    foto: privateAsset.replace("stationfixture", "untrustedfixture"),
  };
  const requests = [];
  const media = { projected: [record], objects: new Map() };
  const options = { origin, maxBytes: 6, maxRequests: 2, credentials: { owner, accessToken, apiKey },
    fetchObject: async (url, fetchOptions) => { requests.push([url, fetchOptions.headers]); return image(); } };
  for (const invalid of [
    { owner: "other-owner", apiKey, accessToken },
    { owner, apiKey: jwt({ role: "service_role" }), accessToken },
    { owner, apiKey, accessToken: jwt({ ...claims, exp: 1 }) },
  ]) await assert.rejects(prepareStorageMedia(media, { ...options, credentials: invalid }), /invalid_station_storage_session/);
  assert.equal(requests.length, 0);
  await prepareStorageMedia(media, options);
  assert.deepEqual(requests, [
    [privateAsset, { "accept-encoding": "identity", apikey: apiKey, authorization: "Bearer " + accessToken }],
    [object("public.png"), { "accept-encoding": "identity" }],
  ]);
  assert.equal(record.capa, `/__housemix_program_media/${digest}`);
  assert.equal(record.selo, record.capa);
  assert.match(record.foto, /untrustedfixture/);
});
