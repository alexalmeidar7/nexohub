import {registerTeleprompterRoutes} from "../teleprompter-routes.mjs";
import {registerStudioImagesRoutes,studioImagesXml} from "../studio-images-routes.mjs";
import {registerBroadcastRoutes,renderBroadcastXml} from "../broadcast-routes.mjs";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import postgres from "postgres";
import { importStationPrograms, readStation } from "../scripts/import-station-programs.mjs";
import { planInlineStationMedia } from "../station-media-plan.mjs";
import { appendScriptRevision,registerScriptRoutes } from "../script-routes.mjs";
import { registerCommercialRoutes, runBlitzExpiryCycle } from "../commercial-routes.mjs";
import { registerLocalGoogleCalendar } from "../local-google-calendar.mjs";

const url = new URL(process.env.DATABASE_URL);
if (url.pathname !== "/housemix_test") throw new Error("Requires disposable housemix_test");
const db = postgres(url.href, { max: 3 });
try {
  await db`CREATE TABLE IF NOT EXISTS public.empresa_config (id uuid PRIMARY KEY, user_id uuid NOT NULL UNIQUE)`;
  await db`CREATE TABLE public.apresentadores (id uuid PRIMARY KEY, user_id uuid NOT NULL, nome text)`;
  await db`
    CREATE TABLE public.programas (
      id uuid PRIMARY KEY, user_id uuid NOT NULL, nome text, estudio text,
      horario_inicio text, horario_fim text, dias_semana text[], ativo boolean, variavel boolean,
      data_variavel date, apresentadores_ids uuid[], selo text, deleted_at timestamptz, created_at timestamptz
    )
  `;
  const owner = randomUUID(), station = randomUUID(), other = randomUUID(), program = randomUUID();
  const presenter = randomUUID(), missingPresenter = randomUUID();
  const originalMedia = "data:image/png;base64,YQ==";
  const mediaHash = createHash("sha256").update("a").digest("hex");
  const [tenant] = await db`
    INSERT INTO tenants (slug, display_name) VALUES (${`import-${randomUUID()}`}, 'Synthetic station')
    RETURNING id
  `;
  await db`INSERT INTO tenant_memberships (tenant_id, user_subject, role) VALUES (${tenant.id}, ${owner}, 'owner')`;
  await db`INSERT INTO local_devices (tenant_id, label, device_role, device_key_hash, status)
          VALUES (${tenant.id}, 'Synthetic primary', 'primary_server', decode(repeat('12',32),'hex'), 'active')`;
  await db`INSERT INTO public.empresa_config (id, user_id) VALUES (${station}, ${owner})`;
  await db`INSERT INTO public.apresentadores VALUES (${presenter}, ${owner}, 'Synthetic presenter'), (${randomUUID()}, ${other}, 'Other station')`;
  await db`
    INSERT INTO public.programas VALUES (
      ${program}, ${owner}, 'Synthetic program', 'FM', '08:00', '09:00', ARRAY['Segunda'], false, true,
      '2026-12-09', ARRAY[${presenter}, ${missingPresenter}]::uuid[], ${originalMedia},
      '2026-12-09T12:00:00Z', '2026-12-01T12:00:00Z'
    )
  `;
  const binding = { tenantId: tenant.id, stationId: station, ownerId: owner };
  const run = (apply, overrides = {}) => importStationPrograms({ source: db, target: db, apply, binding: { ...binding, ...overrides } });
  const [{has_settings}] = await db`SELECT to_regclass('public.user_settings') IS NOT NULL AS has_settings`;
  const preview = await run(false);
  assert.deepEqual(preview, { programs: 1, presenters: 1, missingPresenterLinks: 1,
    commercial:{...(has_settings ? {"ads-categories":0,"promo-screen":0,broadcast:0,"station-settings":0} : {}),"station-profile":1},
    unsupportedPrograms: 0, unsupportedPresenters: 0,
    inlineMedia: { references: 1, invalidReferences: 0, uniqueObjects: 1, uniqueBytes: 1 }, applied: false });
  assert.deepEqual(planInlineStationMedia([{ selo: "data:image/png;base64,YQ==", thumb: "data:image/png;base64,YQ==" },
    { foto: "data:image/svg+xml;base64,Yg==", capa: "data:image/png;base64,Yw==" }]),
  { references: 4, invalidReferences: 1, uniqueObjects: 2, uniqueBytes: 2 });
  assert.equal((await db`SELECT 1 FROM housemix_station_imports WHERE tenant_id = ${tenant.id}`).length, 0);
  await assert.rejects(run(true, { ownerId: other }), /source_station_owner_mismatch/);
  assert.equal((await run(true)).applied, true);
  assert.equal((await run(true)).duplicate, true);
  const [row] = await db`
    SELECT p.id, p.data, e.sequence::text, s.source_record
    FROM housemix_local_programs p
    JOIN housemix_program_events e ON e.tenant_id = p.tenant_id AND e.program_id = p.id
    JOIN housemix_imported_program_sources s ON s.tenant_id = p.tenant_id AND s.id = p.id
    WHERE p.tenant_id = ${tenant.id}
  `;
  assert.equal(row.id, program);
  assert.equal(row.sequence, "1");
  assert.deepEqual(row.data.apresentadores_ids, [presenter, missingPresenter]);
  assert.equal(row.data.selo, `/__housemix_program_media/${mediaHash}`);
  assert.equal(row.source_record.selo, originalMedia);
  const [blob] = await db`SELECT content, mime FROM housemix_station_media WHERE tenant_id = ${tenant.id} AND sha256 = ${mediaHash}`;
  assert.deepEqual(blob, { content: Buffer.from("a"), mime: "image/png" });
  assert.equal(row.data.data_variavel, "2026-12-09");
  assert.ok(row.data.deleted_at);
  assert.equal(row.source_record.user_id, owner);
  assert.equal((await db`SELECT 1 FROM housemix_imported_presenters WHERE tenant_id = ${tenant.id}`).length, 1);
  await db`UPDATE public.programas SET nome = 'Changed synthetic source' WHERE id = ${program}`;
  await assert.rejects(run(true), /station_already_imported/);
  const origin = "https://stationfixture.supabase.co";
  const external = origin + "/storage/v1/object/public/station-art/" + createHash("sha256").update("image").digest("hex") + ".png";
  let downloads = 0;
  const incremental = () => importStationPrograms({ source: db, target: db, apply: true, incremental: true, binding,
    storage: { origin, maxBytes: 5, maxRequests: 1, fetchObject: async url => {
      assert.equal(url, external);
      downloads++;
      return new Response("image", { headers: { "content-type": "image/png", "content-length": "5" } });
    } },
  });
  await assert.rejects(incremental(), /incremental_source_conflict/);
  await db`UPDATE public.programas SET nome = 'Synthetic program' WHERE id = ${program}`;
  await db`UPDATE housemix_local_programs SET data = data || '{"nome":"Edited offline"}'::jsonb WHERE tenant_id = ${tenant.id} AND id = ${program}`;
  await db`INSERT INTO public.apresentadores (id, user_id, nome)
           SELECT gen_random_uuid(), ${owner}, 'Synthetic presenter ' || n FROM generate_series(1, 100) AS n`;
  const paged = await readStation(db, station, owner);
  assert.equal(paged.presenters.length, 101);
  assert.equal(new Set(paged.presenters.map(row => row.id)).size, 101);
  assert.ok(paged.presenters.every(row => row.user_id === owner));
  assert.equal(paged.programs[0].id, program);
  const insertWithStorage = id => db`INSERT INTO public.programas
           SELECT ${id}, user_id, 'New synthetic program', estudio, horario_inicio, horario_fim, dias_semana,
                  ativo, variavel, data_variavel, apresentadores_ids, ${external}, deleted_at, created_at
           FROM public.programas WHERE id = ${program}`;
  const nextProgram = randomUUID();
  await insertWithStorage(nextProgram);
  const additional = await incremental();
  assert.equal(additional.importedPrograms, 1);
  assert.equal(additional.importedPresenters, 100);
  assert.equal(additional.storage.bytes, 5);
  assert.equal((await incremental()).duplicate, true);
  await insertWithStorage(randomUUID());
  assert.equal((await incremental()).storage.cached, 1);
  assert.equal(downloads, 1);
  const [externalRecord] = await db`SELECT p.data->>'selo' AS asset, s.source_record->>'selo' AS original
    FROM housemix_local_programs p JOIN housemix_imported_program_sources s USING (tenant_id, id)
    WHERE p.tenant_id=${tenant.id} AND p.id=${nextProgram}`;
  assert.equal(externalRecord.asset, "/__housemix_program_media/" + createHash("sha256").update("image").digest("hex"));
  assert.equal(externalRecord.original, external);
  const [prior] = await db`SELECT data->>'nome' AS nome FROM housemix_local_programs WHERE tenant_id = ${tenant.id} AND id = ${program}`;
  assert.equal(prior.nome, "Edited offline");
  const [last] = await db`SELECT sequence::text FROM housemix_program_events WHERE tenant_id = ${tenant.id} AND program_id = ${nextProgram}`;
  assert.equal(last.sequence, "2");
  const deferred = randomUUID();
  await insertWithStorage(deferred);
  const withBudget = maxRequests => importStationPrograms({
    source: db, target: db, apply: true, incremental: true, binding,
    storage: { origin, maxBytes: 5, maxRequests },
  });
  // Use a different key so the first import cannot serve it from the cache.
  const unversioned = origin + "/storage/v1/object/public/station-art/deferred.png";
  await db`UPDATE public.programas SET selo = ${unversioned} WHERE id = ${deferred}`;
  assert.equal((await withBudget(0)).storage.deferred, 1);
  await db`UPDATE housemix_local_programs SET data = data || '{"nome":"Edited after import"}'::jsonb, version = 2
    WHERE tenant_id = ${tenant.id} AND id = ${deferred}`;
  const recovered = await importStationPrograms({
    source: db, target: db, apply: true, incremental: true, binding,
    storage: { origin, maxBytes: 5, maxRequests: 1, fetchObject: async requested => {
      assert.equal(requested, unversioned);
      return new Response("image", { headers: { "content-type": "image/png", "content-length": "5" } });
    } },
  });
  assert.equal(recovered.updatedMediaRecords, 1);
  assert.equal(recovered.importedPrograms, 0);
  const [repaired] = await db`SELECT version, data FROM housemix_local_programs WHERE tenant_id = ${tenant.id} AND id = ${deferred}`;
  assert.equal(repaired.version, 3);
  assert.equal(repaired.data.nome, "Edited after import");
  assert.equal(repaired.data.selo, externalRecord.asset);
  await db`CREATE TABLE public.roteiros (
    id uuid PRIMARY KEY, user_id uuid NOT NULL, titulo text, programa_nome text, estudio text,
    data_programa date, horario text, conteudo_html text, updated_at timestamptz,
    share_token text, share_login text
  )`;
  const scriptId = randomUUID();
  const fixtureTime = '2026-12-09T10:00:00Z';
  await db`INSERT INTO public.roteiros VALUES
    (${scriptId}, ${owner}, 'Original', 'News', 'FM', '2026-12-09', '12:00', '<p>A &amp; B</p>', ${fixtureTime}, 'credential', 'login'),
    (${randomUUID()}, ${other}, 'Outside tenant', 'News', 'FM', '2026-12-09', '12:00', '', ${fixtureTime}, NULL, NULL)`;
  await db`ALTER TABLE public.roteiros ADD COLUMN participantes text, ADD COLUMN tickertitulos text`;
  await db`UPDATE public.roteiros SET tickertitulos='Headline A | Headline B' WHERE id=${scriptId}`;
  const scriptImage = origin + "/storage/v1/object/public/station-art/script-image.png";
  const embeddedScriptImage = "data:image/png;base64," + Buffer.from("embedded artwork").toString("base64");
  const embeddedHash = createHash("sha256").update("embedded artwork").digest("hex");
  await db`UPDATE public.roteiros SET participantes = ${JSON.stringify({
    blocos: [{ noticias: [{ imagemUrl: scriptImage }, { imagemUrl: embeddedScriptImage }] }],
  })} WHERE id = ${scriptId}`;
  const importScripts = () => importStationPrograms({ source: db, target: db, apply: true, incremental: true, binding });
  assert.equal((await importScripts()).importedScripts, 1);
  assert.equal((await importScripts()).duplicate, true);
  const [embedded] = await db`SELECT content FROM housemix_station_media
    WHERE tenant_id = ${tenant.id} AND sha256 = ${embeddedHash}`;
  assert.deepEqual(embedded.content, Buffer.from("embedded artwork"));
  const [scriptOrigin] = await db`SELECT source_record FROM housemix_local_script_sources
    WHERE tenant_id = ${tenant.id} AND script_id = ${scriptId}`;
  assert.equal(scriptOrigin.source_record.conteudo_html, '<p>A &amp; B</p>');
  assert.equal(Object.hasOwn(scriptOrigin.source_record, "share_token"), false);
  assert.equal(Object.hasOwn(scriptOrigin.source_record, "share_login"), false);
  let scriptDownloads = 0;
  const importScriptMedia = () => importStationPrograms({
    source: db, target: db, apply: true, incremental: true, binding,
    storage: { origin, maxBytes: 5, maxRequests: 1, fetchObject: async url => {
      assert.equal(url, scriptImage);
      scriptDownloads++;
      return new Response("image", { headers: { "content-type": "image/png", "content-length": "5" } });
    } },
  });
  assert.equal((await importScriptMedia()).updatedScriptMedia, 1);
  assert.equal((await importScriptMedia()).duplicate, true);
  assert.equal(scriptDownloads, 1);
  const [scriptMedia] = await db`SELECT media_references FROM housemix_local_script_sources
    WHERE tenant_id = ${tenant.id} AND script_id = ${scriptId}`;
  assert.deepEqual(scriptMedia.media_references, [
    { source: embeddedScriptImage, sha256: embeddedHash },
    { source: scriptImage, sha256: createHash("sha256").update("image").digest("hex") },
  ]);
  await db`UPDATE public.roteiros SET titulo = 'Automatic update', updated_at = '2026-12-09T11:00:00Z' WHERE id = ${scriptId}`;
  assert.equal((await importScripts()).importedScripts, 1);
  const [script] = await db`SELECT data FROM housemix_local_script_revisions WHERE tenant_id = ${tenant.id} AND version = 2`;
  assert.equal(script.data.text, 'A & B');
  const [device] = await db`SELECT id FROM local_devices WHERE tenant_id = ${tenant.id}`;
  await db.begin(tx => appendScriptRevision(tx, { tenant: tenant.id, id: scriptId, version: 3,
    operationId: randomUUID(), device: device.id, subject: owner, data: { ...script.data, title: "Local edit" } }));
  await db`UPDATE public.roteiros SET titulo = 'Conflicting remote edit', updated_at = '2026-12-09T11:30:00Z' WHERE id = ${scriptId}`;
  assert.equal((await importScripts()).scriptConflicts, 1);
  assert.equal((await importScripts()).duplicate, true);
  const [localScript] = await db`SELECT data FROM housemix_local_script_revisions WHERE tenant_id = ${tenant.id} AND version = 3`;
  assert.equal(localScript.data.title, 'Local edit');
  assert.equal((await db`SELECT 1 FROM housemix_local_script_sources WHERE tenant_id = ${tenant.id} AND applied_version IS NULL`).length, 1);
  const stale = randomUUID();
  await insertWithStorage(stale);
  const staleUrl = origin + "/storage/v1/object/public/station-art/stale.png";
  await db`UPDATE public.programas SET selo = ${staleUrl} WHERE id = ${stale}`;
  await withBudget(0);
  const replacedLocally = origin + "/storage/v1/object/public/station-art/edited.png";
  await importStationPrograms({
    source: db, target: db, apply: true, incremental: true, binding,
    storage: { origin, maxBytes: 5, maxRequests: 1, fetchObject: async requested => {
      assert.equal(requested, staleUrl);
      await db`UPDATE housemix_local_programs SET data = jsonb_set(data, '{selo}', to_jsonb(${replacedLocally}::text)), version = 2
        WHERE tenant_id = ${tenant.id} AND id = ${stale}`;
      return new Response("image", { headers: { "content-type": "image/png", "content-length": "5" } });
    } },
  });
  const [localImage] = await db`SELECT version, data->>'selo' AS asset FROM housemix_local_programs
    WHERE tenant_id = ${tenant.id} AND id = ${stale}`;
  assert.deepEqual(localImage, { version: 2, asset: replacedLocally });
  assert.equal((await withBudget(0)).duplicate, true);
  await db`CREATE TABLE public.testemunhais (id uuid PRIMARY KEY, user_id uuid NOT NULL, texto text, data_inicio date, data_fim date, programa_ids uuid[])`;
  await db`CREATE TABLE public.promocoes (id uuid PRIMARY KEY, user_id uuid NOT NULL, nome text, texto text, data_inicio date, data_fim date, imagem_url text)`;
  const citation = randomUUID(), promo = randomUUID();
  await db`INSERT INTO public.testemunhais VALUES (${citation},${owner},'Original citation','2026-12-09','2026-12-31',ARRAY[${program}]::uuid[]),(${randomUUID()},${other},'Other station','2026-12-09','2026-12-31',ARRAY[]::uuid[])`;
  await db`INSERT INTO public.promocoes VALUES (${promo},${owner},'Original promotion','Synthetic','2026-12-09','2026-12-31',${originalMedia})`;
  const migrated = await importScripts();
  assert.equal(migrated.commercialResult.imported,2);
  const rows = await db`SELECT domain,id,data FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND domain<>'station-profile' ORDER BY domain`;
  assert.equal(rows.length,2);
  const [profile] = await db`SELECT count(*)::int AS n FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND domain='station-profile'`;
  assert.equal(profile.n,1,"the station profile is imported once");
  assert.equal(rows[0].id,citation);
  assert.equal(rows[1].data.imagem_url,`/__housemix_program_media/${mediaHash}`);
  assert.equal((await importScripts()).duplicate,true);
  await db`UPDATE public.testemunhais SET texto='Changed remote' WHERE id=${citation}`;
  assert.equal((await importScripts()).commercialResult.conflicts,1);
  assert.equal((await db`SELECT data->>'texto' AS texto FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND id=${citation}`)[0].texto,'Original citation');
  assert.equal((await importScripts()).duplicate,true);
  const campaign=randomUUID(), otherCampaign=randomUUID(), adsEvent=randomUUID();
  await db`CREATE TABLE IF NOT EXISTS public.user_settings(user_id uuid PRIMARY KEY,dashboard_items jsonb,cenario_config jsonb,
    infomusic_excecoes text,music_source_mode text,music_xml_url text)`;
  const category={id:randomUUID(),name:"Local",kind:"news"};
  const promoConfig={bg_type:"cor",bg_color:"#111222",bg_image_url:"",bg_opacity:50,gradient_color_a:"#112233",
    gradient_color_b:"#223344",gradient_angle:135,btn_color_a:"#333333",btn_color_b:"#444444",
    btn_text_color:"#ffffff",card_style:"rounded",card_border_color:"#ffffff",header_text_color:"#ffffff",show_audience:true};
  await db`INSERT INTO public.user_settings(user_id,dashboard_items,cenario_config) VALUES (${owner},${db.json({smart_break_categories_v1:[category]})},
    ${db.json({tela_promo_bg:promoConfig,broadcast:{assunto:"Imported title",tickerNews:false}})})`;

  await db`CREATE TABLE public.player_ads_campaigns(id uuid PRIMARY KEY,user_id uuid NOT NULL,media jsonb)`;
  await db`INSERT INTO public.player_ads_campaigns VALUES (${campaign},${owner},'[]'),(${otherCampaign},${other},'[]')`;
  await db`CREATE TABLE public.player_ads_events(id uuid PRIMARY KEY,campaign_id uuid NOT NULL,event_type text NOT NULL)`;
  await db`INSERT INTO public.player_ads_events VALUES (${adsEvent},${campaign},'impression'),(${randomUUID()},${otherCampaign},'click')`;
  assert.deepEqual((await importScripts()).adsResult,{inserted:1,initialized:true});
  const importedAds=await db`SELECT id FROM housemix_ads_report_events WHERE tenant_id=${tenant.id}`;
  assert.deepEqual(Array.from(importedAds,row=>row.id),[adsEvent]);
  const [categoryRecord]=await db`SELECT data FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND domain='ads-categories'`;
  assert.deepEqual(categoryRecord.data.categories,[category]);
  assert.equal((await importScripts()).duplicate,true);
  const agenda=randomUUID(), blitz=randomUUID(), client=randomUUID(), participant=randomUUID(), legacyHistory=randomUUID();
  await db`CREATE TABLE public.agenda_eventos(id uuid PRIMARY KEY,user_id uuid NOT NULL,descricao text,data date NOT NULL,artes_urls text[])`;
  await db`CREATE TABLE public.agenda_participantes(id uuid PRIMARY KEY,user_id uuid NOT NULL,evento_id uuid NOT NULL,nome text)`;
  await db`CREATE TABLE public.blitz_promocionais(id uuid PRIMARY KEY,user_id uuid NOT NULL,agenda_evento_id uuid,cliente text)`;
  await db`CREATE TABLE public.logos_patrocinadores(id uuid PRIMARY KEY,user_id uuid NOT NULL,nome text,excluido boolean,logo_url text)`;
  const agendaOrigin="https://fixture.supabase.co";
  const art=agendaOrigin+"/storage/v1/object/public/empresa-assets/agenda/"+owner+"/event.png";
  const foreignArt=agendaOrigin+"/storage/v1/object/public/empresa-assets/agenda/"+other+"/other.png";
  await db`INSERT INTO public.agenda_eventos VALUES(${agenda},${owner},'Synthetic agenda','2026-12-12',${db.array([art,foreignArt])}::text[])`;
  await db`INSERT INTO public.agenda_participantes VALUES
    (${participant},${owner},${agenda},'Same station'),(${randomUUID()},${other},${agenda},'Another station')`;
  await db`INSERT INTO public.blitz_promocionais VALUES(${blitz},${owner},${agenda},'Synthetic client')`;
  const studioId=randomUUID();
  await db`CREATE TABLE public.cenario_estudio_web(id uuid PRIMARY KEY,user_id uuid NOT NULL,nome text,
    orientation text,tv_count int,content jsonb)`;
  await db`INSERT INTO public.cenario_estudio_web VALUES (${studioId},${owner},'Web layout','horizontal',2,
    ${db.json({gradient:true})})`;
  const imageStudioId=randomUUID(),primaryScreenId=randomUUID(),secondaryScreenId=randomUUID();
  await db`CREATE TABLE public.cenario_estudio_grupos(id uuid PRIMARY KEY,user_id uuid NOT NULL,
    nome text,rows int,cols int,programa_ids uuid[])`;
  await db`CREATE TABLE public.cenario_estudio_tvs(id uuid PRIMARY KEY,user_id uuid NOT NULL,
    grupo_id uuid,posicao int,imagem_url text)`;
  await db`INSERT INTO public.cenario_estudio_grupos VALUES (${imageStudioId},${owner},'Wall',1,2,'{}')`;
  await db`INSERT INTO public.cenario_estudio_tvs VALUES
    (${primaryScreenId},${owner},${imageStudioId},0,''),
    (${secondaryScreenId},${owner},${imageStudioId},1,''),
    (${randomUUID()},${other},${imageStudioId},2,'')`;
  const legacyLogo=Buffer.from([137,80,78,71,13,10,26,10,1,2,3,4]);
  await db`INSERT INTO public.logos_patrocinadores VALUES(${client},${owner},'Synthetic client',true,${"data:image/png;base64,"+legacyLogo.toString("base64")})`;
  await db`CREATE TABLE public.blitz_promocionais_historico(id uuid PRIMARY KEY,user_id uuid NOT NULL,
    blitz_id uuid,cliente text,acao text,created_at timestamptz,motivo text)`;
  await db`INSERT INTO public.blitz_promocionais_historico VALUES
    (${legacyHistory},${owner},${blitz},'Synthetic client','editada',now(),'Legacy history'),
    (${randomUUID()},${other},${blitz},'Other station','criada',now(),'Other history')`;
  const legacyTp=randomUUID();
  await db`CREATE TABLE public.teleprompters(id uuid PRIMARY KEY,user_id uuid NOT NULL,nome text,estudio text,ativo boolean)`;
  await db`INSERT INTO public.teleprompters VALUES
    (${legacyTp},${owner},'Main TP','FM',true),(${randomUUID()},${other},'Other TP','FM',true)`;
  const historyFixtures=[
    ["poll","enquetes_agendadas","Pergunta da enquete"],
    ["battle","batalhas_agendadas","Artista A / Artista B"],
    ["quiz","quiz_agendados","Pergunta do quiz"],
  ];
  const archiveIds=new Map();
  for(const [kind,table,title] of historyFixtures){
    const id=randomUUID();
    archiveIds.set(kind,id);
    await db`CREATE TABLE public.${db(table)} (id uuid PRIMARY KEY,user_id uuid NOT NULL,pergunta text,
      artista1_nome text,artista2_nome text)`;
    await db`INSERT INTO public.${db(table)} VALUES
      (${id},${owner},${kind==="battle"?null:title},'Artista A','Artista B'),
      (${randomUUID()},${other},'Outside station',null,null)`;
  }
  await db`CREATE TABLE public.player_poll_votes(poll_id uuid,radio_user_id uuid,answer_index int)`;
  await db`INSERT INTO public.player_poll_votes VALUES
    (${archiveIds.get("poll")},${owner},0),(${archiveIds.get("poll")},${other},1)`;
  await db`CREATE SCHEMA nexo_tv_private`;
  await db`CREATE TABLE nexo_tv_private.battle_votes_v24(battle_id uuid,voter_id uuid,choice int)`;
  const voter=randomUUID();
  await db`INSERT INTO nexo_tv_private.battle_votes_v24 VALUES
    (${archiveIds.get("battle")},${voter},1),(${archiveIds.get("battle")},${voter},1),
    (${archiveIds.get("battle")},${randomUUID()},2),(${randomUUID()},${randomUUID()},2)`;
  await db`ALTER TABLE public.quiz_agendados ADD COLUMN data_quiz date,
    ADD COLUMN horario_inicio time,ADD COLUMN horario_fim time,ADD COLUMN resposta_correta integer`;
  await db`UPDATE public.quiz_agendados SET data_quiz=(now() AT TIME ZONE 'America/Sao_Paulo')::date,
    horario_inicio='23:59',horario_fim='00:00',resposta_correta=1 WHERE id=${archiveIds.get("quiz")}`;
  assert.equal((await importScripts()).commercialResult.imported,10);
  const staff=await db`SELECT domain,id,data,inactive FROM housemix_commercial_records WHERE tenant_id=${tenant.id}
    AND domain IN ('agenda','blitz','clients') ORDER BY domain`;
  assert.equal(staff[0].id,agenda);
  assert.deepEqual(staff[0].data.participantes.map(row=>row.id),[participant]);
  assert.equal(staff[1].id,blitz);
  assert.equal(staff[1].data.agenda_evento_id,agenda);
  assert.equal(staff[2].id,client);
  assert.equal(staff[2].inactive,true);
  assert.equal((await importScripts()).duplicate,true);
  const image=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
  const arts=await importStationPrograms({source:db,target:db,apply:true,incremental:true,binding,storage:{
    origin:agendaOrigin,maxBytes:1024,maxRequests:10,fetchObject:async url=>{
      assert.equal(url,art);
      return new Response(image,{headers:{"content-type":"image/png","content-length":String(image.length)}});
    },
  }});
  assert.equal(arts.commercialResult.mediaBackfills,1);
  const [localArts]=await db`SELECT data->'artes_urls' AS refs FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND domain='agenda' AND id=${agenda}`;
  assert.deepEqual(localArts.refs,[`/__housemix_program_media/${createHash("sha256").update(image).digest("hex")}`,foreignArt]);
  const [legacySponsor]=await db`SELECT data FROM housemix_commercial_records
    WHERE tenant_id=${tenant.id} AND domain='clients' AND id=${client}`;
  assert.equal(legacySponsor.data.logo_url,`/__housemix_program_media/${createHash("sha256").update(legacyLogo).digest("hex")}`);
  const [primary]=await db`SELECT id FROM local_devices WHERE tenant_id=${tenant.id} AND device_role='primary_server'`;
  const routes=new Map();
  registerCommercialRoutes((method,path,handler)=>routes.set(method+" "+path,handler),db,async()=>({role:"owner",user_subject:owner}));
  const newClient=randomUUID();
  async function writeCatalogue(domain,id,body) {
    let status=200,response;
    const res={status:value=>{status=value;return res;},json:value=>{response=value;}};
    await routes.get("put /v1/programs/commercial/:domain/:id")({
      params:{domain,id},body,device:{id:primary.id,device_role:"primary_server"},
    },res,tenant.id,{role:"owner"});
    return {status,response};
  }
  const writeClient=body=>writeCatalogue("clients",newClient,body);
  const create={expectedVersion:0,operationId:randomUUID(),inactive:false,data:{nome:"New client",telefone:"1234",ativo:true}};
  assert.equal((await writeClient(create)).status,201);
  assert.equal((await writeClient(create)).response.duplicate,true);
  assert.equal((await writeClient({...create,operationId:randomUUID()})).status,409);
  assert.equal((await writeClient({expectedVersion:1,operationId:randomUUID(),inactive:true,data:null})).response.inactive,true);
  const [archived]=await db`SELECT data FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND id=${newClient} AND inactive`;
  assert.equal(archived.data.telefone,"1234");
  const ops=(expectedVersion,data,inactive=false)=>({expectedVersion,data,inactive,operationId:randomUUID()});
  const sponsorId=randomUUID();
  const sponsorImage=`/__housemix_program_media/${createHash("sha256").update(image).digest("hex")}`;
  const sponsor={nome:"Sponsor",ativo:true,logo_url:sponsorImage,data_final:"2026-12-31",excluido:false};
  assert.equal((await writeCatalogue("clients",sponsorId,ops(0,{...sponsor,programa_id:randomUUID()}))).response.error,"commercial_program_link_missing");
  assert.equal((await writeCatalogue("clients",sponsorId,ops(0,{...sponsor,logo_url:"/__housemix_program_media/"+"a".repeat(64)}))).response.error,"commercial_media_missing");
  assert.equal((await writeCatalogue("clients",sponsorId,ops(0,sponsor))).status,201);
  const hidden=await writeCatalogue("clients",sponsorId,ops(1,{ativo:false,excluido:true,excluido_at:"2026-12-12T12:00:00Z"}));
  assert.equal(hidden.response.data.logo_url,sponsorImage);
  assert.equal(hidden.response.data.excluido,true);
  const restored=await writeCatalogue("clients",sponsorId,ops(2,{ativo:true,excluido:false,excluido_at:null}));
  assert.equal(restored.response.data.logo_url,sponsorImage);
  assert.equal(restored.response.data.excluido,false);
  const agendaEdit=ops(2,{participantes:[{id:participant,nome:"Edited guest",instagram:"@local"},{nome:"New guest"}]});
  const eventEdit=await writeCatalogue("agenda",agenda,agendaEdit);
  assert.equal(eventEdit.response.version,3);
  assert.equal(eventEdit.response.data.participantes[0].id,participant);
  const guest=eventEdit.response.data.participantes[1].id;
  assert.equal((await writeCatalogue("agenda",agenda,agendaEdit)).response.data.participantes[1].id,guest);
  assert.equal((await writeCatalogue("agenda",agenda,ops(3,{participantes:[{id:randomUUID(),nome:"Other"}]}))).status,400);
  assert.equal((await writeCatalogue("agenda",agenda,ops(3,null,true))).response.error,"commercial_agenda_linked");
  const newBlitz=randomUUID();
  const createBlitz=ops(0,{dia:"2026-12-12",horario:"13:00",horario_fim:"14:00",cliente:"Station client"});
  const booked=await writeCatalogue("blitz",newBlitz,createBlitz);
  assert.equal(booked.status,201);
  const linked=booked.response.data.agenda_evento_id;
  assert.equal((await writeCatalogue("blitz",newBlitz,createBlitz)).response.data.agenda_evento_id,linked);
  assert.equal((await writeCatalogue("agenda",linked,ops(1,{descricao:"Edited in Agenda"}))).status,200);
  assert.equal((await writeCatalogue("blitz",newBlitz,ops(1,{realizada:true}))).response.data.agenda_evento_id,linked);
  const [confirmed]=await db`SELECT version,data FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND domain='agenda' AND id=${linked}`;
  assert.equal(confirmed.version,3);
  assert.equal(confirmed.data.status,"concluido");
  assert.equal(confirmed.data.descricao,"Edited in Agenda");
  assert.equal((await writeCatalogue("blitz",newBlitz,ops(2,{realizada:false}))).response.data.agenda_evento_id,linked);
  assert.equal((await writeCatalogue("blitz",newBlitz,ops(3,null,true))).response.inactive,true);
  const [cancelled]=await db`SELECT data FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND domain='agenda' AND id=${linked}`;
  assert.equal(cancelled.data.status,"cancelado");
  registerScriptRoutes((method,path,handler)=>routes.set(method+" "+path,handler),db,async()=>({role:"owner"}));
  async function readCatalogue(path,query={},params={}){
    let status=200,response;
    const res={status:value=>{status=value;return res;},json:value=>{response=value;}};
    await routes.get("get "+path)({query,params,device:{device_role:"primary_server"}},res,tenant.id,{role:"owner"});
    return {status,response};
  }
  for(const [kind,,title] of historyFixtures){
    const archive=await readCatalogue("/v1/programs/interaction-history",{kind});
    assert.deepEqual(archive.response.rows.map(({id,title})=>({id,title})),[{id:archiveIds.get(kind),title}]);
    if(kind==="poll")assert.deepEqual(archive.response.rows[0].totals,[1,0,0,0]);
    if(kind==="battle")assert.deepEqual(archive.response.rows[0].counts,[1,1]);
    if(kind==="quiz")assert.equal(archive.response.rows[0].answer,null);
  }
  assert.equal((await readCatalogue("/v1/programs/interaction-history",{kind:"unauthorized"})).status,400);
  const tpList=await readCatalogue("/v1/programs/commercial/:domain",{},{domain:"teleprompters"});
  assert.deepEqual(tpList.response.rows.map(row=>row.id),[legacyTp]);
  const tp=tpList.response.rows[0];
  const liveText=await writeCatalogue("teleprompters",tp.id,ops(tp.version,{texto_atual:"Local script",is_html:false}));
  assert.equal(liveText.response.data.texto_atual,"Local script");
  assert.equal(liveText.response.data.nome,tp.data.nome);
  const toggleTp=await writeCatalogue("teleprompters",tp.id,ops(liveText.response.version,{nome:tp.data.nome,estudio:tp.data.estudio,ativo:false}));
  assert.equal(toggleTp.response.data.texto_atual,"Local script");
  assert.equal(toggleTp.response.data.ativo,false);
  registerTeleprompterRoutes((method,path,handler)=>routes.set(method+" "+path,handler),db,async()=>({role:"operator",user_subject:owner}));
  async function ensureTp(role="operator"){
    let status=200,data;
    const res={status:value=>{status=value;return res;},json:value=>{data=value;}};
    await routes.get("post /v1/programs/teleprompter-active")({device:{id:primary.id,device_role:"primary_server"}},
      res,tenant.id,{role});
    return {status,data};
  }
  assert.equal((await ensureTp("viewer")).status,403);
  const reactivated=await ensureTp();
  assert.equal(reactivated.data.id,tp.id);
  assert.equal(reactivated.data.data.ativo,true);
  assert.equal(reactivated.data.data.texto_atual,"Local script");
  assert.equal((await ensureTp()).data.version,reactivated.data.version);
  assert.equal((await writeCatalogue("teleprompters",tp.id,ops(reactivated.data.version,null,true))).response.inactive,true);
  const createdTp=await ensureTp();
  assert.notEqual(createdTp.data.id,tp.id);
  assert.equal(createdTp.data.version,1);
  assert.equal((await ensureTp()).data.id,createdTp.data.id);
  const imageStudio=(await readCatalogue("/v1/programs/commercial/:domain",{},{domain:"studio-images"})).response.rows[0];
  assert.deepEqual(imageStudio.data.tvs.map(tv=>tv.id),[primaryScreenId,secondaryScreenId]);
  const imageEdit={nome:"Wall revised",rows:2,cols:2,programa_ids:[],art:sponsorImage};
  assert.equal((await writeCatalogue("studio-images",imageStudioId,ops(imageStudio.version,{...imageEdit,programa_ids:[randomUUID()]}))).response.error,
    "commercial_program_link_missing");
  const updatedWall=await writeCatalogue("studio-images",imageStudioId,ops(imageStudio.version,imageEdit));
  assert.deepEqual(updatedWall.response.data.tvs.map(tv=>tv.id),[primaryScreenId,secondaryScreenId]);
  assert.equal(updatedWall.response.data.tvs[0].imagem_url,sponsorImage);
  assert.equal((await writeCatalogue("studio-images",imageStudioId,ops(updatedWall.response.version,null,true))).response.inactive,true);
  const publicationAllowed=async(_tx,req)=>!req.blockPublication;
  registerStudioImagesRoutes((method,path,handler)=>routes.set(method+" "+path,handler),db,publicationAllowed);
  async function readImages(tenantId,blockPublication=false){
    let body;
    const response={type:()=>response,send:value=>{body=value;},
      status:status=>({json:value=>{body={status,...value};}})};
    await routes.get("get /v1/programs/studio-images.xml")({blockPublication},response,tenantId);
    return body;
  }
  assert.match(await readImages(tenant.id),/<cenarios_estudio>/);
  assert.deepEqual(await readImages(tenant.id,true),{status:409,error:"station_authority_frozen"});
  assert.doesNotMatch(await readImages(randomUUID()),/\.png/);
  const wallHash=sponsorImage.slice(-64);
  const wallXml=studioImagesXml([{id:"fm",nome:"FM",estudio:"FM",dias_semana:["Sexta"],horario_inicio:"23:00",horario_fim:"01:00"}],
    [{rows:2,cols:2,programa_ids:["fm"],hash:wallHash}],new Date("2026-12-12T03:30:00Z"));
  assert.ok(wallXml.includes(`<background_url>/v1/programs/media/${wallHash}.png</background_url>`));
  assert.match(wallXml,/<nome>TVS ATRAS ANCORA<\/nome>\s*<url><\/url>/);
  const studio=(await readCatalogue("/v1/programs/commercial/:domain",{},{domain:"studio-web"})).response.rows[0];
  assert.equal(studio.id,studioId);
  async function readScene(tenantId){
    let status=200,body;
    const response={status:value=>{status=value;return response;},json:value=>{body=value;}};
    await routes.get("get /v1/programs/commercial/studio-web/:id")({params:{id:studioId}},response,tenantId);
    return {status,body};
  }
  assert.equal((await readScene(tenant.id)).body.id,studioId);
  assert.equal((await readScene(randomUUID())).status,404);
  const scene={nome:"Updated wall",orientation:"vertical",tv_count:3,content:{gradient:true,placements:{sponsors:[{x:50,y:25,scale:100}]}}};
  assert.equal((await writeCatalogue("studio-web",studioId,ops(studio.version,{...scene,content:{gradientStart:"url(https://invalid.example)"}}))).status,400);
  assert.equal((await writeCatalogue("studio-web",studioId,ops(studio.version,scene))).response.data.tv_count,3);
  assert.equal((await writeCatalogue("studio-web",studioId,ops(studio.version+1,null,true))).response.inactive,true);
  assert.equal((await readScene(tenant.id)).status,404);
  const broadcast=(await readCatalogue("/v1/programs/commercial/:domain",{},{domain:"broadcast"})).response.rows[0];
  assert.equal(broadcast.data.assunto,"Imported title");
  const revisedBroadcast=await writeCatalogue("broadcast",broadcast.id,ops(broadcast.version,{assunto:"Local title"}));
  assert.equal(revisedBroadcast.response.data.tickerNews,false);
  assert.equal(revisedBroadcast.response.data.assunto,"Local title");
  const pulse={mode:"next",triggered_at:"2026-12-12T10:00:00Z",expires_at:"2026-12-12T10:00:45Z"};
  const pulsed=await writeCatalogue("broadcast",broadcast.id,ops(revisedBroadcast.response.version,{aSeguirPulse:pulse}));
  assert.deepEqual(pulsed.response.data.aSeguirPulse,pulse);
  assert.equal(pulsed.response.data.assunto,"Local title");
  assert.equal((await writeCatalogue("broadcast",broadcast.id,ops(pulsed.response.version,{
    aSeguirPulse:{...pulse,expires_at:"2026-12-12T12:00:00Z"},
  }))).status,400);
  registerBroadcastRoutes((method,path,handler)=>routes.set(method+" "+path,handler),db,publicationAllowed);
  async function readBroadcast(tenantId,blockPublication=false) {
    let status=200,mime,body;
    const response={type:value=>{mime=value;return response;},status:value=>{status=value;return response;},
      json:value=>{body=value;},send:value=>{body=value;}};
    await routes.get("get /v1/programs/broadcast.xml")({blockPublication},response,tenantId);
    return {status,mime,body};
  }
  assert.equal((await readBroadcast(tenant.id,true)).status,409);
  const localInsert={id:randomUUID(),name:"Local insert",imageUrl:sponsorImage,startDate:"2026-12-12",endDate:"2026-12-12",
    startTime:"00:00",endTime:"01:00",occurrencesPerDay:1,durationSeconds:30,weekdays:["Sábado"],enabled:true};
  const savedInsert=await writeCatalogue("broadcast",broadcast.id,ops(pulsed.response.version,{manualInserts:[localInsert]}));
  assert.deepEqual(savedInsert.response.data.manualInserts,[localInsert]);
  assert.equal((await writeCatalogue("broadcast",broadcast.id,ops(savedInsert.response.version,{
    manualInserts:[{...localInsert,imageUrl:"https://external.example/image.png"}],
  }))).response.error,"commercial_media_missing");
  const fired=await writeCatalogue("broadcast",broadcast.id,ops(savedInsert.response.version,{
    manualInsertNowId:localInsert.id,manualInsertNowUntil:new Date(Date.now()+30000).toISOString(),
  }));
  assert.equal(fired.response.data.manualInsertNowId,localInsert.id);
  const feed=await readBroadcast(tenant.id);
  assert.equal(feed.mime,"application/xml");
  assert.match(feed.body,/<items>\s*<dados>/);
  assert.match(feed.body,/<titulo>Local title<\/titulo>/);
  assert.equal((await readBroadcast(randomUUID())).status,404);
  const onAir={id:"overnight",nome:"A & B",estudio:"FM",dias_semana:["Sexta"],horario_inicio:"23:00",horario_fim:"01:00"};
  const next={id:"morning",nome:"Morning",estudio:"FM",dias_semana:["Sábado"],horario_inicio:"06:00",horario_fim:"08:00"};
  const snapshot={config:{assunto:"<title>",aSeguirEnabled:true,
      aSeguirPulse:{mode:"next",triggered_at:"2026-12-12T03:30:00Z",expires_at:"2026-12-12T03:30:45Z"}},
    programs:[onAir,next],presenters:[],logos:[]};
  assert.match(renderBroadcastXml(snapshot,new Date("2026-12-12T03:30:15Z")),/<programa_nome>A &amp; B<\/programa_nome>/);
  assert.match(renderBroadcastXml(snapshot,new Date("2026-12-12T03:30:15Z")),/<aseguir_t2>Morning<\/aseguir_t2>/);
  assert.match(renderBroadcastXml(snapshot,new Date("2026-12-12T03:30:45Z")),/<aseguir_t2><\/aseguir_t2>/);
  assert.match(renderBroadcastXml(snapshot,new Date("2026-12-12T03:30:45Z")),/<titulo>&lt;title&gt;<\/titulo>/);
  const scheduled=renderBroadcastXml({...snapshot,config:{manualInserts:[localInsert]}},new Date("2026-12-12T03:30:15Z"));
  assert.match(scheduled,new RegExp("<insert_live>/v1/programs/media/[a-f0-9]{64}</insert_live>"));
  const expiredInsert=renderBroadcastXml({...snapshot,config:{manualInserts:[localInsert]}},new Date("2026-12-12T03:30:30Z"));
  assert.match(expiredInsert,/<insert_live><\/insert_live>/);
  const promoScreen=(await readCatalogue("/v1/programs/commercial/:domain",{},{domain:"promo-screen"})).response.rows[0];
  assert.equal(promoScreen.data.bg_color,promoConfig.bg_color);
  const revisedPromo=await writeCatalogue("promo-screen",promoScreen.id,ops(promoScreen.version,{...promoConfig,bg_color:"#333444"}));
  assert.equal(revisedPromo.response.data.bg_color,"#333444");
  assert.equal((await writeCatalogue("promo-screen",promoScreen.id,ops(promoScreen.version,{...promoConfig}))).status,409);
  const history=await readCatalogue("/v1/programs/blitz-history");
  assert.deepEqual(history.response.rows.filter(row=>row.blitz_id===newBlitz).map(row=>row.acao),["excluida","reaberta","encerrada","criada"]);
  assert.ok(history.response.rows.some(row=>row.id===legacyHistory&&row.motivo==="Legacy history"));
  assert.equal(history.response.rows.some(row=>row.motivo==="Other history"),false);
  const expiredId=randomUUID();
  const overdue=await writeCatalogue("blitz",expiredId,ops(0,{dia:"2000-01-01",horario:"12:00",cliente:"Overdue"}));
  const expiryEvents=[];
  const notifyExpiry=station=>expiryEvents.push(station);
  assert.equal(await runBlitzExpiryCycle(db,notifyExpiry,"C"),false);
  assert.deepEqual(expiryEvents,[]);
  assert.equal(await runBlitzExpiryCycle(db,notifyExpiry),false);
  assert.deepEqual(expiryEvents,[tenant.id]);
  assert.equal(await runBlitzExpiryCycle(db,notifyExpiry),false);
  assert.deepEqual(expiryEvents,[tenant.id]);
  const expired=await readCatalogue("/v1/programs/blitz-history");
  assert.ok(expired.response.rows.some(row=>row.blitz_id===expiredId&&row.acao==="expirada"));
  const [dueAgenda]=await db`SELECT data FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND id=${overdue.response.data.agenda_evento_id}`;
  assert.equal(dueAgenda.data.status,"concluido");
  const matching=await readCatalogue("/v1/programs/scripts",{program:"News",airDate:"2026-12-09"});
  assert.equal(matching.response.rows.find(row=>row.id===scriptId)?.data.tickerTitles,"Headline A | Headline B");
  const ticker=await readCatalogue("/v1/programs/scripts",{ticker:"1",selected:scriptId});
  assert.equal(ticker.response.rows[0].id,scriptId);
  assert.equal(ticker.response.next,null);
  assert.equal((await readCatalogue("/v1/programs/scripts",{program:"News",airDate:"2026-12-10"})).response.rows.length,0);
  const agendaPage=await readCatalogue("/v1/programs/commercial/:domain",{},{domain:"agenda"});
  assert.equal(agendaPage.response.canWrite,true);
  assert.ok(agendaPage.response.rows.some(row=>row.id===agenda&&row.data.participantes.length===2));
  await db`INSERT INTO local_operator_accounts(tenant_id,user_subject,email,password_verifier,role)
    VALUES (${tenant.id},${owner},'fixture@example.test','fixture-only','owner'),
    (${tenant.id},${other},'other@example.test','fixture-only','viewer')`;
  const calendar=new Map();
  let tokenExchanges=0;
  registerLocalGoogleCalendar({
    get:(path,...handlers)=>calendar.set("GET "+path,handlers.at(-1)),
    post:(path,...handlers)=>calendar.set("POST "+path,handlers.at(-1)),
  },db,()=>{},async request=>({user_subject:request.get("x-housemix-operator-session")}),
  {origin:"https://local.example",clientId:"fixture",clientSecret:"fixture",storageKey:"ab".repeat(32)},
  async(url,options)=>{
    if(url==="https://oauth2.googleapis.com/token"){
      tokenExchanges++;
      assert.ok(options.body.get("code_verifier")||options.body.get("refresh_token")==="fixture-refresh");
      return Response.json({access_token:"fixture-access",refresh_token:"fixture-refresh",expires_in:3600});
    }
    assert.equal(options.headers.Authorization,"Bearer fixture-access");
    return Response.json({items:[{id:"external-1",summary:"Google fixture",start:{date:"2026-12-12"},end:{date:"2026-12-13"}}]});
  });
  async function google(method,route,query={},subject=owner){
    let status=200,response;
    const res={set:()=>res,status:code=>{status=code;return res;},type:()=>res,
      send:value=>{response=value;},json:value=>{response=value;}};
    await calendar.get(method+" /v1/agenda/google/"+route)({query,device:{tenant_id:tenant.id,id:primary.id},get:()=>subject},res);
    return {status,response};
  }
  const connectUrl=new URL((await google("POST","connect")).response.url);
  assert.equal(connectUrl.searchParams.get("code_challenge_method"),"S256");
  const callback={state:connectUrl.searchParams.get("state"),code:"fixture-code"};
  assert.equal((await google("GET","callback",callback)).status,200);
  assert.equal((await google("GET","callback",callback)).status,400);
  const range={timeMin:"2026-12-11T00:00:00Z",timeMax:"2026-12-14T00:00:00Z"};
  assert.equal((await google("GET","events",range,other)).response.connected,false);
  assert.equal((await google("GET","events",range)).response.events[0].summary,"Google fixture");
  assert.equal((await google("GET","events",range)).response.events.length,1);
  assert.equal(tokenExchanges,2);
  assert.equal((await google("POST","disconnect")).response.connected,false);
  assert.equal((await google("GET","events",range)).response.connected,false);
  const [secret]=await db`SELECT encrypted_refresh,active FROM housemix_google_calendar_links WHERE tenant_id=${tenant.id} AND user_subject=${owner}`;
  assert.equal(secret.encrypted_refresh.includes("fixture-refresh"),false);
  assert.equal(secret.active,false);
  console.log("PASS: station preview, owner check, atomic import, exact IDs and idempotency");
} finally {
  await db.end({ timeout: 5 });
}
