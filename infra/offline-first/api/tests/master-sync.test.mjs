// The station and the real master program (PHP), end to end. Needs php and an empty test database.
import assert from "node:assert/strict";
import test from "node:test";
import postgres from "postgres";
import { spawn, execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { applySchemaUpgrades } from "../schema-upgrades.mjs";
import { createMasterSync } from "../master-sync.mjs";
import { matchKey } from "../music-match.mjs";
import { rememberText } from "../music-texts.mjs";
import { stationSettingsId } from "../commercial-data.mjs";
const url = process.env.DATABASE_URL, php = (() => { try { execFileSync("php", ["-v"]); return true; } catch { return false; } })();
const local = url && ["127.0.0.1", "localhost"].includes(new URL(url).hostname) && new URL(url).pathname.endsWith("_test");
const root = resolve(import.meta.dirname, "../../../../hostinger/nexo-master");

test("songs are matched the same way here and on the site", { skip: !php }, () => {
  for (const [a, t] of [["Chitãozinho & Xororó", "EVIDENCIAS"], ["Xororo e Chitaozinho", "Evidências"], ["MARSHMELLO/KHALID", "NUMB"], ["Linkin Park", "Numb"], ["Zé Neto", "Largado - Ao Vivo"],
    ["AC/DC", "It’s a Long Way"], ["Beyoncé", "Halo (feat. X) [Remix]"], ["P!nk", "(Acoustic)"], ["", "x"]])
    assert.equal(execFileSync("php", ["-r", 'require $argv[1]; echo nx_chave($argv[2],$argv[3]);', join(root, "nome.php"), a, t]).toString(), matchKey(a, t));
  assert.equal(matchKey("Khalid feat. Marshmello", "Numb"), matchKey("MARSHMELLO/KHALID", "NUMB"));
  assert.notEqual(matchKey("Linkin Park", "Numb"), matchKey("MARSHMELLO/KHALID", "NUMB"));
});

test("stations send each song once and receive the shared text", { skip: !(local && php), timeout: 90_000 }, async () => {
  const db = postgres(url, { max: 4, onnotice: () => {} }), data = mkdtempSync(join(tmpdir(), "nx-")), port = 18990;
  const admin = "a".repeat(43), base = `http://127.0.0.1:${port}`;
  const server = spawn("php", ["-S", `127.0.0.1:${port}`, "-t", root], { stdio: "ignore", env: { ...process.env, NX_DADOS: data, NX_ADMIN: createHash("sha256").update(admin).digest("hex"), NX_PUBLICO: base, NX_CATALOGO: "http://127.0.0.1:1/" } });
  const manage = async body => { const r = await fetch(base + "/index.php?r=admin", { method: "POST", headers: { "X-Admin": admin }, body: JSON.stringify(body) }); assert.equal(r.status, 200, JSON.stringify(body)); return r.json(); };
  try {
    await applySchemaUpgrades(db);
    for (let n = 0; ; n++) { try { if ((await fetch(base + "/index.php?r=saude")).ok) break; } catch { if (n > 50) throw new Error("php"); } await new Promise(r => setTimeout(r, 100)); }
    const stations = [], hits = [];
    for (const [name, songs] of [["Rádio A", [["AMY WINEHOUSE", "BACK TO BLACK"], ["Chitãozinho & Xororó", "EVIDENCIAS"], ["Linkin Park", "Numb"]]],
      ["Rádio B", [["amy winehouse", "Back to Black "], ["Xororó e Chitãozinho", "Evidências (Ao Vivo)"], ["Marshmello/Khalid", "Numb"]]]]) {
      const id = randomUUID(), owner = randomUUID(), device = randomUUID();
      await db`INSERT INTO tenants(id,slug,display_name) VALUES(${id},${"m" + id.slice(0, 8)},${name})`;
      await db`INSERT INTO local_devices(id,tenant_id,device_key_hash,label,device_role,status) VALUES(${device},${id},${Buffer.from(randomUUID().replaceAll("-", ""))},'P','primary_server','active')`;
      await db`INSERT INTO housemix_station_imports(tenant_id,source_owner_id,source_station_id,source_digest) VALUES(${id},${owner},${randomUUID()},${"0".repeat(64)})`;
      await db`INSERT INTO housemix_music_imports(tenant_id,source_owner_id,source_station_id,source_digest,counts) SELECT tenant_id,source_owner_id,source_station_id,source_digest,'{}'::jsonb FROM housemix_station_imports WHERE tenant_id=${id}`;
      let at = 1700000000000;
      for (const [artista, musica] of songs) await db`INSERT INTO housemix_local_music_plays(tenant_id,start_ms,artista,musica,duration_seconds) VALUES(${id},${at += 1000},${artista},${musica},200)`;
      stations.push({ id, owner, device });
    }
    const errors = [];
    const sync = createMasterSync(db, { url: base + "/index.php", onError: e => errors.push(e.message), request: (u, o) => { hits.push(new URL(u).searchParams.get("r")); return fetch(u, o); } });
    const [a, b] = stations;
    // Nobody talks to the master before being authorized.
    assert.deepEqual(await sync.run(), { [a.id]: "pendente", [b.id]: "pendente" });
    assert.equal((await manage({ acao: "lista" })).musicas.length, 0);
    for (const s of stations) await manage({ acao: "estacao", id: s.owner, situacao: "autorizada" });
    await sync.run(); assert.deepEqual(errors, []);
    let list = await manage({ acao: "lista" });
    assert.equal(list.musicas.length, 5, "Amy once; Evidências and its live version joined");
    assert.equal(new Set(list.musicas.map(m => m.grupo)).size, 4);
    assert.deepEqual(list.musicas.find(m => m.chave === "amy winehouse|back to black").radios.split(", ").sort(), ["Rádio A", "Rádio B"]);
    hits.length = 0; await sync.run(); assert.ok(!hits.includes("musicas") && !hits.includes("tocadas"), "nothing goes twice");
    // One text written once reaches both stations, in the spelling of each one.
    await manage({ acao: "texto", chave: "chitaozinho+xororo|evidencias", texto: "Gravada em 1990." });
    await sync.run();
    const known = await db`SELECT tenant_id,artist_key,title_key,curiosity FROM housemix_local_music_curiosities ORDER BY title_key`;
    assert.deepEqual(new Set(known.map(r => r.title_key)), new Set(["evidencias", "evidências (ao vivo)"])); assert.ok(known.every(r => r.curiosity === "Gravada em 1990."));
    // A separated version stops sharing; a text written by a station fills an empty one and never replaces the master's.
    await manage({ acao: "separar", chave: "chitaozinho+xororo|evidencias~vivo" }); await sync.run();
    assert.equal((await db`SELECT 1 FROM housemix_local_music_curiosities WHERE tenant_id=${b.id}`).length, 0);
    await rememberText(db, a.id, "Linkin Park", "Numb", "Do álbum Meteora."); await rememberText(db, a.id, "Chitãozinho & Xororó", "EVIDENCIAS", "Outro texto");
    await sync.run(); list = await manage({ acao: "lista" });
    assert.equal(list.musicas.find(m => m.chave === "linkin park|numb").texto, "Do álbum Meteora.");
    assert.equal(list.musicas.find(m => m.chave === "chitaozinho+xororo|evidencias").texto, "Gravada em 1990.");
    assert.equal(list.musicas.find(m => m.chave === "khalid+marshmello|numb").texto, "");
    // Link Bio: images leave the local database once and the page answers without any login.
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), sha = createHash("sha256").update(png).digest("hex");
    await db`INSERT INTO housemix_station_media VALUES(${a.id},${sha},'image/png',${png})`;
    await db`INSERT INTO housemix_commercial_records(tenant_id,domain,id,version,inactive,data) VALUES(${a.id},'station-settings',${stationSettingsId},1,false,${db.json({ link_bio: { slug: "radio-a", published: true, station_name: "Rádio A", logo_url: "/__housemix_program_media/" + sha } })})`;
    await sync.run(); assert.deepEqual(errors, []);
    const page = await (await fetch(base + "/index.php?r=linkbio&slug=radio-a")).json();
    assert.equal(page.config.logo_url, `${base}/imagens/${sha}.png`); assert.equal(page.config.user_id, a.owner);
    assert.equal((await fetch(page.config.logo_url)).status, 200);
    hits.length = 0; await sync.run(); assert.ok(!hits.includes("linkbio") && !hits.includes("imagem"));
    // Player channels from the backup: only what is missing comes in, once, with the images kept in the station.
    const art = (await manage({ acao: "imagem", base64: png.toString("base64"), para: "tv" })).url, [own, gone, fresh, bare] = [1, 2, 3, 4].map(() => randomUUID());
    const canal = (id, url, extra = {}) => ({ id, name: "Canal " + url.slice(-1), url, type: "video_live", active: true, cover_url: "", background_url: null, logo_url: "", numero_canal: "1", sort_order: 0, is_hd: null, ...extra });
    const put = (id, data, inactive = false) => db`INSERT INTO housemix_commercial_records(tenant_id,domain,id,version,inactive,data) VALUES(${b.id},'channels',${id},1,${inactive},${db.json(data)})`;
    await put(own, { name: "Meu nome", url: "https://x/1", type: "video_live", active: true, logo_url: "https://y/logo.png" }); await put(gone, { name: "Apagado", url: "https://x/2", type: "video_live" }, true); await put(bare, { name: "Sem capa", url: "https://x/4", type: "video_live", active: true });
    await manage({ acao: "canais", dono: b.owner, nome: "Rádio B", canais: [canal(own, "https://x/9"), canal(gone, "https://x/2"), canal(fresh, "https://x/3", { cover_url: art, logo_url: "https://z/l.png" }), canal(bare, "https://x/8", { cover_url: art }), canal(randomUUID(), "https://x/1")] });
    await sync.run(); assert.deepEqual(errors, []);
    const channels = new Map((await db`SELECT id,version,inactive,data FROM housemix_commercial_records WHERE tenant_id=${b.id} AND domain='channels'`).map(r => [r.id, r]));
    assert.equal(channels.size, 4); assert.equal(channels.get(own).data.name, "Meu nome"); assert.equal(channels.get(gone).inactive, true);
    assert.equal(channels.get(fresh).data.cover_url, "/__housemix_program_media/" + sha); assert.equal(channels.get(fresh).data.logo_url, "https://z/l.png");
    assert.deepEqual([channels.get(bare).data.url, channels.get(bare).data.cover_url, channels.get(bare).version], ["https://x/4", "/__housemix_program_media/" + sha, 2]);
    await createMasterSync(db, { url: base + "/index.php", onError: e => errors.push(e.message) }).run(); assert.deepEqual(errors, []);
    assert.equal((await db`SELECT count(*)::int AS n FROM housemix_commercial_revisions WHERE tenant_id=${b.id} AND domain='channels'`)[0].n, 2);
    // Offline: the station keeps working and tries again later.
    const off = createMasterSync(db, { url: "http://127.0.0.1:1/", onError: () => {} }); assert.equal((await off.run())[a.id], "erro");
    // A wrong key never gets in, and never locks the right one out.
    assert.equal((await fetch(base + "/index.php?r=novas", { headers: { "X-Estacao": a.owner, "X-Chave": "x".repeat(43) } })).status, 401);
    assert.equal((await fetch(base + "/index.php?r=admin", { headers: { "X-Admin": "x" } })).status, 403);
  } finally { server.kill(); await db.end(); rmSync(data, { recursive: true, force: true }); rmSync(join(root, "imagens"), { recursive: true, force: true }); }
});
