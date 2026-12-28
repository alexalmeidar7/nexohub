import assert from "node:assert/strict";
import test from "node:test";
import postgres from "postgres";
import { randomUUID } from "node:crypto";
import { applySchemaUpgrades } from "../schema-upgrades.mjs";
import { blockRules, cleanStation, judge } from "../music-cleaning.mjs";
import { validTrack } from "../music-state.mjs";
import { blockedImages } from "../music-texts.mjs";
const station = { name: "INTERATIVA FM", programs: ["Papo Cabeça", "Maratona", "Bom Dia"] };
const v = (artista, musica, seconds, more = {}) => judge({ artista, musica, seconds, plays: 5, perDay: 1, known: false, ...more }, station)?.verdict ?? null;
test("whole words only", () => {
  assert.equal(validTrack("Artista", "Trampolim", ["RAMP"]), true); for (const t of ["RAMP 01", "RAMP01", "RAMPS", "x_ramp"]) assert.equal(validTrack("A", t, ["ramp"]), false, t);
  assert.equal(validTrack("A", "Avião", ["avi"]), true); assert.equal(validTrack("A", "B", { words: [], songs: new Set(["a\nb"]) }), false);
});
test("certain, doubt and song", () => {
  for (const [a, t, s, more] of [["INTERATIVA FM", "VH PROMOÇÃO VERÃO", 14], ["INTERATIVA FM", "ABERTURA PAPO CABEÇA", 25], ["MARATONA", "MARATONA BLOCO 02", 1680], ["X", "PREFIXO HORA CERTA", 12], ["X", "QUALQUER", 12, { perDay: 20 }], ["Papo Cabeça", "Programa", 3000]]) assert.equal(v(a, t, s, more), "bloqueada", t);
  for (const [a, t, s] of [["ORQUESTRA", "TEMA DE ABERTURA", 210], ["VÁRIOS", "MEGAMIX ANOS 80", 840], ["THE XX", "INTRO", 127], ["Fulano", "Maratona", 200], ["Titãs", "Comercial", 190], ["Artista", "Spot", 0]]) assert.equal(v(a, t, s), "duvida", t);
  for (const [a, t, s] of [["Djavan", "Oceano", 240], ["Zé Neto", "Bloco do Eu Sozinho", 200], ["Pink Floyd", "Echoes", 700], ["Cantor", "Bom Diana", 180], ["VHS Beach", "Sunset", 200], ["Legião Urbana", "Tempo Perdido", 0]]) assert.equal(v(a, t, s), null, t);
  assert.equal(v("THE XX", "INTRO", 127, { known: true }), null);
  // Under 20 seconds is blocked alone; a fault of the reading or a song already confirmed is not.
  assert.equal(v("991 CANTADAS", "06A 991", 12), "bloqueada"); assert.equal(v("Djavan", "Oceano", 1), null); assert.equal(v("Djavan", "Oceano", 15, { known: true }), "duvida");
});
const url = process.env.DATABASE_URL, local = url && ["127.0.0.1", "localhost"].includes(new URL(url).hostname) && new URL(url).pathname.endsWith("_test");
test("the robot blocks the exact song and never what the person released", { skip: !local }, async t => {
  const db = postgres(url, { onnotice: () => {} }); t.after(() => db.end()); await applySchemaUpgrades(db);
  const tenant = randomUUID(); await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenant},${"r-" + tenant.slice(0, 6)},'Interativa FM')`;
  const play = async (a, m, s, n) => { for (let i = 0; i < n; i++) await db`INSERT INTO housemix_local_music_plays(tenant_id,start_ms,artista,musica,duration_seconds) VALUES(${tenant},${Date.now() - Math.floor(Math.random() * 8e7) - i * 1000},${a},${m},${s})`; };
  await play("Interativa FM", "VH Verão", 12, 3); await play("Djavan", "Oceano", 240, 2); await play("The XX", "Intro", 127, 2);
  assert.equal((await cleanStation(db, tenant)).changed, 2); assert.equal((await cleanStation(db, tenant)).changed, 0);
  let rules = await blockRules(db, tenant); assert.equal(validTrack("INTERATIVA FM", "vh verão", rules), false); assert.equal(validTrack("Djavan", "Oceano", rules), true); assert.equal(validTrack("The XX", "Intro", rules), true);
  assert.ok(await blockedImages(db, tenant, "Interativa FM", "VH Verão")); assert.equal(await blockedImages(db, tenant, "Djavan", "Oceano"), null);
  await db`UPDATE housemix_music_cleaning SET verdict='liberada',decided=true WHERE tenant_id=${tenant} AND title_key='vh verão'`; await cleanStation(db, tenant);
  rules = await blockRules(db, tenant); assert.equal(validTrack("Interativa FM", "VH Verão", rules), true);
});
