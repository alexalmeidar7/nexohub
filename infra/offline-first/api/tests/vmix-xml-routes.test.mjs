// Reads the six vMix files from a disposable database (DATABASE_URL must end in /housemix_test).
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import postgres from "postgres";
import {registerVmixXmlRoutes, renderLocalVmixXml} from "../vmix-xml-routes.mjs";

const url = new URL(process.env.DATABASE_URL);
if (url.pathname !== "/housemix_test") throw new Error("Requires disposable housemix_test");
const db = postgres(url.href, {max: 3, onnotice: () => {}});
const now = new Date("2026-12-21T17:30:20Z"); // Monday 14:30:20 in São Paulo

async function station(name) {
  const [tenant] = await db`INSERT INTO tenants (slug,display_name) VALUES (${"xml-" + randomUUID().slice(0, 8)},${name}) RETURNING id,slug`;
  const [device] = await db`INSERT INTO local_devices (tenant_id,label,device_role,device_key_hash,status)
    VALUES (${tenant.id},'primary','primary_server',${createHash("sha256").update(randomUUID()).digest()},'active') RETURNING id`;
  await db`INSERT INTO housemix_station_imports (tenant_id,source_station_id,source_owner_id,source_digest)
    VALUES (${tenant.id},${randomUUID()},${randomUUID()},repeat('c',64))`;
  return {...tenant, device: device.id};
}
const record = (tenant, domain, data, inactive = false) => db`INSERT INTO housemix_commercial_records (tenant_id,domain,id,version,inactive,data)
  VALUES (${tenant},${domain},${randomUUID()},1,${inactive},${db.json(data)})`;

try {
  const a = await station("Rádio Local A"), b = await station("Rádio Local B");
  const image = Buffer.from("local artwork");
  const hash = createHash("sha256").update(image).digest("hex");
  await db`INSERT INTO housemix_station_media (tenant_id,sha256,mime,content) VALUES (${a.id},${hash},'image/png',${image})`;
  const media = `/__housemix_program_media/${hash}`, absent = `/__housemix_program_media/${"e".repeat(64)}`;
  const [program, presenter, deleted] = [randomUUID(), randomUUID(), randomUUID()];
  await db`INSERT INTO housemix_local_programs (tenant_id,id,version,data) VALUES
    (${a.id},${program},1,${db.json({nome: "Tarde Local", estudio: "Estúdio FM", horario_inicio: "12:00", horario_fim: "18:00",
      dias_semana: ["Segunda"], ativo: true, selo: media, thumb: absent, apresentadores_ids: [presenter]})}),
    (${a.id},${deleted},1,${db.json({nome: "Excluído", estudio: "FM", horario_inicio: "00:00", horario_fim: "23:59",
      dias_semana: ["Segunda"], ativo: true, deleted_at: "2026-12-01T00:00:00Z"})}),
    (${b.id},${randomUUID()},1,${db.json({nome: "Outra emissora", estudio: "FM", horario_inicio: "00:00", horario_fim: "23:59",
      dias_semana: ["Segunda"], ativo: true})})`;
  await db`INSERT INTO housemix_commercial_records (tenant_id,domain,id,version,data)
    VALUES (${a.id},'presenters',${presenter},1,${db.json({nome: "Locutora Local", foto: media, ativo: true, instagram: "@local"})})`;
  await record(a.id, "clients", {id: randomUUID(), nome: "Patrocínio Local", logo_url: media, programa_id: program,
    data_final: "2099-12-31", created_at: "2026-01-01T00:00:00Z", ativo: true, excluido: false});
  await record(a.id, "poll-history", {pergunta: "Enquete importada", resposta1: "Sim", resposta2: "Não",
    resposta_correta: 1, data_enquete: "2026-12-21", horario_inicio: "14:00", horario_fim: "15:00"});
  await record(a.id, "poll-history", {pergunta: "Inativa", resposta1: "x", resposta2: "y",
    data_enquete: "2026-12-21", horario_inicio: "00:00", horario_fim: "23:59"}, true);
  await record(b.id, "poll-history", {pergunta: "De outra emissora", resposta1: "x", resposta2: "y",
    data_enquete: "2026-12-21", horario_inicio: "00:00", horario_fim: "23:59"});
  await record(a.id, "quiz-history", {pergunta: "Quiz importado", resposta1: "1", resposta2: "2", resposta_correta: 2,
    data_quiz: "2026-12-21", horario_inicio: "14:00", horario_fim: "16:00", imagem_resposta: absent, created_at: "2026-12-20T00:00:00Z"});
  await db`INSERT INTO housemix_local_music_state (tenant_id,sequence,data) VALUES (${a.id},1,${db.json({
    artista: "Artista Local", musica: "Faixa Local", cover: media, playable: true, curiosity: ""})})`;
  await db`INSERT INTO housemix_local_music_curiosities (tenant_id,artist_key,title_key,curiosity)
    VALUES (${a.id},'artista local','faixa local','Curiosidade guardada')`;
  await db`INSERT INTO housemix_local_music_plays (tenant_id,start_ms,artista,musica,duration_seconds)
    VALUES (${b.id},${Date.parse("2026-12-21T17:00:00Z")},'Última de B','Faixa B',200)`;
  const tempo = "<previsao><disponivel>1</disponivel><cidade>Goiânia</cidade><temperatura>30°C</temperatura>" +
    "<descricao>Nublado</descricao><icone_url>https://cdn.invalid/nuvem.png</icone_url></previsao>";
  await db`INSERT INTO sync_outbox (tenant_id,origin_device_id,aggregate_type,aggregate_id,operation,payload,idempotency_key)
    VALUES (${a.id},${a.device},'desktop_weather_snapshot','tempo.xml','upsert',
      ${db.json({xml: tempo, observed_at: "2026-12-21T17:29:00.000Z"})},${randomUUID()})`;
  const script = randomUUID();
  await db`INSERT INTO housemix_local_scripts (tenant_id,id,version) VALUES (${a.id},${script},1)`;
  await db`INSERT INTO housemix_local_script_revisions (tenant_id,script_id,version,operation_id,sequence,device_id,operator_subject,data)
    VALUES (${a.id},${script},1,${randomUUID()},1,${a.device},'owner',${db.json({program: "Tarde Local", studio: "Estúdio FM",
      airDate: "2026-12-21", airTime: "12:00", title: "Roteiro", text: "Texto"})})`;
  await db`INSERT INTO housemix_local_script_sources (tenant_id,script_id,digest,applied_version,source_record)
    VALUES (${a.id},${script},repeat('d',64),1,${db.json({subtitulo: "Especial local",
      participantes: JSON.stringify({participantes: [{nome: "Convidado", cargo: "Músico"}], blocos: [{noticias: [{titulo: "Notícia local"}]}]})})})`;

  const render = (tenant, kind, options = {}) => renderLocalVmixXml(db, tenant, kind, {now, ...options});

  const geral = await render(a.id, "geral");
  for (const fragment of [`<estacao_slug>${a.slug}</estacao_slug>`, "<musica_atual_titulo>Faixa Local</musica_atual_titulo>",
    "<musica_atual_artista>Artista Local</musica_atual_artista>", "<musica_atual_curiosidade>Curiosidade guardada</musica_atual_curiosidade>",
    "<programa_atual_nome>Tarde Local</programa_atual_nome>", `<programa_atual_logo_url>/v1/programs/media/${hash}</programa_atual_logo_url>`,
    "<apresentador_atual_nome>Locutora Local</apresentador_atual_nome>", "<previsao_tempo_cidade>Goiânia</previsao_tempo_cidade>",
    "<previsao_tempo_atual_disponivel>1</previsao_tempo_atual_disponivel>", "<previsao_tempo_atual_temperatura>30°C</previsao_tempo_atual_temperatura>",
    "<roteiro_ativo>1</roteiro_ativo>", "<roteiro_subtitulo>Especial local</roteiro_subtitulo>",
    "<roteiro_participantes_participante_1_nome>Convidado</roteiro_participantes_participante_1_nome>",
    "<roteiro_blocos_bloco_1_noticia_1_titulo>Notícia local</roteiro_blocos_bloco_1_noticia_1_titulo>",
    "<enquete_ativa>1</enquete_ativa>", "<enquete_pergunta>Enquete importada</enquete_pergunta>",
    "<quiz_pergunta>Quiz importado</quiz_pergunta>", "<patrocinadores_programa_no_ar_patrocinador_nome>Patrocínio Local</patrocinadores_programa_no_ar_patrocinador_nome>",
    `<patrocinadores_programa_no_ar_patrocinador_logo_url>/v1/programs/media/${hash}</patrocinadores_programa_no_ar_patrocinador_logo_url>`]) {
    assert.ok(geral.includes(fragment), fragment);
  }
  assert.ok(!geral.includes("Excluído") && !geral.includes("Outra emissora") && !geral.includes("Inativa"));
  // A media object missing from the station store is left out instead of blocking the file.
  assert.match(await render(a.id, "quiz"), /<imagem_resposta><\/imagem_resposta>/);
  assert.match(await render(a.id, "tclock-shows"), /<clima_temperatura>30°C<\/clima_temperatura>[\s\S]*<programa_thumb><\/programa_thumb>/);
  const live = await render(a.id, "vmix-live");
  assert.match(live, new RegExp(`<titulo>Faixa Local</titulo>\\s*<artista>Artista Local</artista>\\s*<capa>/v1/programs/media/${hash}</capa>`));
  assert.match(live, /<nome>Patrocínio Local<\/nome>/);
  // logos.xml: the on-air program's sponsor, with the station media reference the publisher materializes.
  const logos = await render(a.id, "logos");
  assert.match(logos, /^(?:<\?xml[^?]*\?>\s*)?<estudio>/);
  assert.ok(logos.includes("Tarde Local") && logos.includes("Patrocínio Local") && logos.includes(`/v1/programs/media/${hash}`), logos);
  assert.ok(!(await render(b.id, "logos")).includes("Patrocínio Local"));
  assert.match(await render(a.id, "enquete"), /<pergunta>Enquete importada<\/pergunta>/);
  assert.match(await render(a.id, "batalha"), /<emissora>Rádio Local A<\/emissora>\s*<artista1_nome><\/artista1_nome>/);

  // Station B sees only its own rows: last play when nothing is on air, nothing from A.
  const other = await render(b.id, "geral");
  assert.ok(other.includes("<musica_atual_titulo>Faixa B</musica_atual_titulo>"));
  assert.ok(other.includes("<previsao_tempo_atual_disponivel>0</previsao_tempo_atual_disponivel>"));
  assert.ok(!/Local|Goiânia/.test(other));
  assert.match(await render(b.id, "enquete"), /<pergunta>De outra emissora<\/pergunta>/);

  // An activity opened in the HMD replaces the imported battle, with local and listener votes.
  const battle = randomUUID();
  await db`INSERT INTO local_operator_accounts (tenant_id,user_subject,email,password_verifier,role)
    VALUES (${a.id},'operator-1','operator1@local.invalid','synthetic','operator'),(${a.id},'operator-2','operator2@local.invalid','synthetic','operator')`;
  await db`INSERT INTO housemix_interaction_activities (tenant_id,id,kind,version,state,title,choices,media)
    VALUES (${a.id},${battle},'battle',2,'open','A / B',${db.json(["Banda A - Canção A", "Banda B - Canção B"])},${db.json({first: media})})`;
  await db`INSERT INTO housemix_interaction_votes (tenant_id,activity_id,operator_subject,choice)
    VALUES (${a.id},${battle},'operator-1',0),(${a.id},${battle},'operator-2',1)`;
  const listener = randomUUID();
  await db`INSERT INTO housemix_listener_credentials (tenant_id,listener_id,credential_hash,expires_at)
    VALUES (${a.id},${listener},${createHash("sha256").update(listener).digest()},now()+interval '1 day')`;
  await db`INSERT INTO housemix_listener_votes (tenant_id,activity_id,listener_id,operation_id,choice)
    VALUES (${a.id},${battle},${listener},${randomUUID()},0)`;
  const battleXml = await render(a.id, "batalha");
  for (const fragment of ["<artista1_nome>Banda A</artista1_nome>", "<artista1_musica>Canção A</artista1_musica>",
    "<artista1_porcentagem>67%</artista1_porcentagem>", "<artista2_porcentagem>33%</artista2_porcentagem>",
    `<artista1_imagem>/v1/programs/media/${hash}</artista1_imagem>`]) assert.ok(battleXml.includes(fragment), fragment);
  assert.match(await render(a.id, "geral"), /<batalha_ativa>1<\/batalha_ativa>[\s\S]*<batalha_artista1_porcentagem>67%<\/batalha_artista1_porcentagem>/);

  // The routes answer XML, and refuse the publication when the station authority is frozen.
  const routes = new Map();
  registerVmixXmlRoutes((method, path, handler) => routes.set(path, handler), db, async (_tx, req) => !req.frozen);
  assert.deepEqual([...routes.keys()].sort(), ["batalha", "enquete", "geral", "logos", "quiz", "tclock-shows", "vmix-live"]
    .map(kind => `/v1/programs/${kind}.xml`).sort());
  const call = async frozen => {
    let status = 200, mime, body;
    const res = {type: value => { mime = value; return res; }, status: value => { status = value; return res; },
      json: value => { body = value; return res; }, send: value => { body = value; return res; }};
    await routes.get("/v1/programs/enquete.xml")({frozen}, res, a.id);
    return {status, mime, body};
  };
  const served = await call(false);
  assert.equal(served.mime, "application/xml");
  assert.match(served.body, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<items>/);
  assert.deepEqual(await call(true), {status: 409, mime: undefined, body: {error: "station_authority_frozen"}});
  console.log("vmix-xml routes: ok");
} finally {
  await db.end();
}
