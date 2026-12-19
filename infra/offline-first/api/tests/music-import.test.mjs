// Only synthetic source and target; raw originals survive projection.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import postgres from "postgres";
import {importStationMusic} from "../scripts/import-station-music.mjs";
const url=new URL(process.env.DATABASE_URL);
if(url.pathname!=="/housemix_test"||!["localhost","127.0.0.1"].includes(url.hostname))throw Error("Requires disposable DB");
const db=postgres(url.href,{max:3});
try{
  await db`CREATE TABLE IF NOT EXISTS public.empresa_config (id uuid PRIMARY KEY, user_id uuid NOT NULL UNIQUE)`;
  await db`CREATE TABLE IF NOT EXISTS public.user_settings(user_id uuid PRIMARY KEY,dashboard_items jsonb,cenario_config jsonb,
    infomusic_excecoes text,music_source_mode text,music_xml_url text)`;
  await db`CREATE TABLE public.infomusic (id uuid PRIMARY KEY,user_id uuid,artista text,musica text,curiosidade text,created_at timestamptz)`;
  await db`CREATE TABLE public.infomusic_excecoes (id uuid PRIMARY KEY,user_id uuid,termo text)`;
  await db`CREATE TABLE public.musicas_tocadas (id uuid PRIMARY KEY,user_id uuid,artista text,musica text,created_at timestamptz,playback_start_ms bigint)`;
  await db`CREATE TABLE public.music_curiosity_catalog (id uuid PRIMARY KEY,artista text,musica text,curiosidade text,created_at timestamptz)`;
  const owner=randomUUID(),station=randomUUID(),other=randomUUID(),canonical=randomUUID(),legacy=randomUUID(),blocked=randomUUID();
  const [tenant]=await db`INSERT INTO tenants(slug,display_name) VALUES(${"music-import-"+randomUUID()},'Synthetic import') RETURNING id`;
  await db`INSERT INTO tenant_memberships(tenant_id,user_subject,role) VALUES(${tenant.id},${owner},'owner')`;
  await db`INSERT INTO public.empresa_config(id,user_id) VALUES(${station},${owner})`;
  await db`INSERT INTO public.user_settings(user_id,infomusic_excecoes,music_source_mode,music_xml_url)
    VALUES(${owner},'VINHETA, ','pasta',''),(${other},'other','pasta','')`;
  await db`INSERT INTO public.infomusic VALUES(${randomUUID()},${owner},'Artist','Song','Station text',now()),(${randomUUID()},${owner},'Other','Pending','',now()),(${randomUUID()},${other},'Private','Song','Other station',now())`;
  await db`INSERT INTO public.music_curiosity_catalog VALUES(${randomUUID()},'Artist','Song','Shared text',now())`;
  await db`INSERT INTO public.infomusic_excecoes VALUES(${randomUUID()},${owner},'EBS'),(${randomUUID()},${other},'private')`;
  await db`INSERT INTO public.musicas_tocadas VALUES(${canonical},${owner},'Artist','Song',now(),${Date.now()-1000}),(${legacy},${owner},'Other','Pending',now()-interval '1 day',null),(${blocked},${owner},'Vinheta','Station',now(),null),(${randomUUID()},${other},'Private','Song',now(),null)`;
  const binding={tenantId:tenant.id,stationId:station,ownerId:owner};
  const run=(apply,overrides={})=>importStationMusic({source:db,target:db,apply,binding:{...binding,...overrides}});
  const preview=await run(false);
  assert.equal(preview.history,3);assert.equal(preview.curiosity,2);assert.equal(preview.shared_catalog,1);
  assert.equal(preview.canonicalPlays,1);assert.equal(preview.legacyPlays,1);assert.equal(preview.excludedHistory,1);
  assert.equal(preview.knownCuriosities,1);assert.equal(preview.blockedTerms,2);
  assert.equal((await db`SELECT 1 FROM housemix_music_imports WHERE tenant_id=${tenant.id}`).length,0);
  await assert.rejects(run(true,{ownerId:other}),/source_station_owner_mismatch/);
  assert.equal((await run(true)).applied,true);assert.equal((await run(true)).duplicate,true);
  const archived=await db`SELECT kind,id,record FROM housemix_music_source_rows WHERE tenant_id=${tenant.id} ORDER BY kind,id`;
  assert.equal(archived.length,preview.archiveRows);
  assert(archived.some(row=>row.id===blocked&&row.record.artista==="Vinheta"));
  assert(!archived.some(row=>row.record.user_id===other));
  assert.equal((await db`SELECT id FROM housemix_local_music_plays WHERE tenant_id=${tenant.id}`)[0].id,canonical);
  assert.equal((await db`SELECT id FROM housemix_local_music_legacy_plays WHERE tenant_id=${tenant.id}`)[0].id,legacy);
  assert.equal((await db`SELECT curiosity FROM housemix_local_music_curiosities WHERE tenant_id=${tenant.id}`)[0].curiosity,"Shared text");
  const incremental=()=>importStationMusic({source:db,target:db,apply:true,incremental:true,binding});
  const newPlay=randomUUID(), locallyBlocked=randomUUID();
  await db`INSERT INTO housemix_local_music_blocked(tenant_id,term) VALUES(${tenant.id},'local ban')`;
  await db`UPDATE housemix_local_music_curiosities SET curiosity='Local edit' WHERE tenant_id=${tenant.id}`;
  await db`INSERT INTO public.musicas_tocadas VALUES
    (${newPlay},${owner},'Another Artist','Another Song',now(),null),
    (${locallyBlocked},${owner},'Local Ban','Hidden track',now(),null)`;
  assert.equal((await incremental()).addedSourceRows,2);
  assert.equal((await incremental()).duplicate,true);
  assert.equal((await db`SELECT 1 FROM housemix_local_music_legacy_plays WHERE tenant_id=${tenant.id} AND id=${newPlay}`).length,1);
  assert.equal((await db`SELECT 1 FROM housemix_local_music_legacy_plays WHERE tenant_id=${tenant.id} AND id=${locallyBlocked}`).length,0);
  assert.equal((await db`SELECT 1 FROM housemix_music_source_rows WHERE tenant_id=${tenant.id} AND id=${locallyBlocked}`).length,1);
  assert.equal((await db`SELECT curiosity FROM housemix_local_music_curiosities WHERE tenant_id=${tenant.id}`)[0].curiosity,"Local edit");
  assert.equal((await db`SELECT 1 FROM housemix_local_music_state WHERE tenant_id=${tenant.id}`).length,0);
  await db`UPDATE public.musicas_tocadas SET musica='Changed source' WHERE id=${newPlay}`;
  await assert.rejects(incremental(),/music_incremental_source_conflict/);
  console.log("PASS: music archive, shared catalog priority, owner isolation, legacy IDs and idempotent import");
}finally{await db.end({timeout:5});}
