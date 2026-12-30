import { swapPresenters } from "./presenter-swap.mjs";
import {stationZone} from "./station-zone.mjs";
import {findCuriosity} from "./music-texts.mjs";
import {renderLogosXml} from "./logos-xml.mjs";
import {
  projectLiveActivity, renderBatalhaXml, renderEnqueteXml, renderGeralXml, renderQuizXml, renderTclockShowsXml,
  renderVmixLiveXml, weatherFields,
} from "./vmix-xml.mjs";

const mediaReference = /\/__housemix_program_media\/([a-f0-9]{64})/g;
const kinds = {enquete: "poll", batalha: "battle", quiz: "quiz"};

// Each loader reads only what its file needs, inside one read-only snapshot.
const loaders = {
  async station(tx, tenant) {
    const [row] = await tx`SELECT slug,display_name FROM tenants WHERE id=${tenant}`;
    return {slug: row?.slug ?? "", stationName: row?.display_name ?? ""};
  },
  // Configurações da Empresa: the logo saved there is the station logo of geral.xml, as online.
  async profile(tx, tenant) {
    const [row] = await tx`SELECT data->>'logo' AS logo FROM housemix_commercial_records
      WHERE tenant_id=${tenant} AND domain='station-profile' AND NOT inactive LIMIT 1`;
    return {stationLogo: row?.logo ?? ""};
  },
  async programs(tx, tenant) {
    const rows = await tx`SELECT id,data FROM housemix_local_programs WHERE tenant_id=${tenant}
      AND NOT (data ? 'deleted_at' AND data->>'deleted_at' IS NOT NULL) ORDER BY id`;
    return (await swapPresenters(tx, tenant, rows)).map(row => ({...row.data, id: row.id}));
  },
  async presenters(tx, tenant) {
    const rows = await tx`SELECT id,data FROM housemix_presenter_catalog WHERE tenant_id=${tenant} ORDER BY id`;
    return rows.map(row => ({...row.data, id: row.id}));
  },
  async logos(tx, tenant) {
    const rows = await tx`SELECT id,data FROM housemix_commercial_records
      WHERE tenant_id=${tenant} AND domain='clients' AND NOT inactive ORDER BY id`;
    return rows.map(row => ({...row.data, id: row.data?.id ?? row.id}));
  },
  async history(tx, tenant, kind) {
    const rows = await tx`SELECT id,data FROM housemix_commercial_records
      WHERE tenant_id=${tenant} AND domain=${kind + "-history"} AND NOT inactive ORDER BY id`;
    return rows.map(row => ({...row.data, id: row.data?.id ?? row.id}));
  },
  // The most recent open activity created in the HMD takes precedence over the imported schedule.
  async live(tx, tenant, kind, now, timezone) {
    const rows = await tx`SELECT id,kind,state,title,choices,answer,scheduled_from,scheduled_until,media
      FROM housemix_interaction_activities WHERE tenant_id=${tenant} AND kind=${kind} AND state='open'
      ORDER BY scheduled_from DESC NULLS LAST,id LIMIT 20`;
    for (const row of rows) {
      const votes = kind === "battle" ? await tx`SELECT choice,sum(votes)::int AS votes FROM (
          SELECT choice,count(*) AS votes FROM housemix_interaction_votes WHERE tenant_id=${tenant} AND activity_id=${row.id} GROUP BY choice
          UNION ALL
          SELECT choice,count(*) FROM housemix_listener_votes WHERE tenant_id=${tenant} AND activity_id=${row.id} GROUP BY choice
        ) v GROUP BY choice` : [];
      const totals = [0, 1].map(choice => votes.find(vote => vote.choice === choice)?.votes ?? 0);
      const projected = projectLiveActivity(row, totals, now, timezone);
      if (projected) return projected;
    }
    return null;
  },
  async music(tx, tenant) {
    const [state] = await tx`SELECT data FROM housemix_local_music_state WHERE tenant_id=${tenant}`;
    const data = state?.data;
    if (data?.playable && data.musica) {
      const stored = data.curiosity ? "" : await findCuriosity(tx, tenant, data.artista, data.musica);
      return {music: {musica: data.musica, artista: data.artista, capa: data.cover || "", artista_img_url: ""},
        curiosity: data.curiosity || stored};
    }
    const [play] = await tx`SELECT musica,artista FROM housemix_local_music_plays WHERE tenant_id=${tenant}
      ORDER BY start_ms DESC LIMIT 1`;
    return {music: play ? {musica: play.musica, artista: play.artista, capa: "", artista_img_url: ""} : null, curiosity: ""};
  },
  // The last tempo.xml the primary published, the local copy of the cloud's stored weather file.
  async weather(tx, tenant) {
    const [row] = await tx`SELECT payload->>'xml' AS xml FROM sync_outbox
      WHERE tenant_id=${tenant} AND aggregate_type='desktop_weather_snapshot' AND aggregate_id='tempo.xml'
      ORDER BY payload->>'observed_at' DESC,created_at DESC LIMIT 1`;
    return row?.xml ?? "";
  },
  async scripts(tx, tenant) {
    const rows = await tx`SELECT r.data,r.created_at,s.id,o.source_record
      FROM housemix_local_scripts s
      JOIN housemix_local_script_revisions r ON r.tenant_id=s.tenant_id AND r.script_id=s.id AND r.version=s.version
      LEFT JOIN housemix_local_script_sources o ON o.tenant_id=s.tenant_id AND o.script_id=s.id AND o.applied_version<=s.version
      WHERE s.tenant_id=${tenant} AND coalesce(r.data->>'inactive','false')='false'
        AND lower(coalesce(r.data->>'studio','')) LIKE '%fm%'
        AND r.data->'raw'->>'agendado_para_envio' IS NULL
      ORDER BY r.created_at DESC,s.id LIMIT 10`;
    return rows.map(row => ({
      id: row.id, programa_nome: row.data.program ?? "", estudio: row.data.studio ?? "",
      data_programa: row.data.airDate ?? "", horario: row.data.airTime ?? "",
      subtitulo: (row.data.raw ?? row.source_record)?.subtitulo ?? "", participantes: (row.data.raw ?? row.source_record)?.participantes ?? null,
      updated_at: row.data.raw?.updated_at ?? new Date(row.created_at).toISOString(), xml_pushed_at: (row.data.raw ?? row.source_record)?.xml_pushed_at ?? "",
    }));
  },
};

async function snapshot(tx, tenant, kind, now, timezone) {
  if (kind === "enquete" || kind === "batalha" || kind === "quiz") {
    const domain = kinds[kind];
    const [station, rows, live] = await Promise.all([
      kind === "batalha" ? loaders.station(tx, tenant) : {}, loaders.history(tx, tenant, domain), loaders.live(tx, tenant, domain, now, timezone)]);
    return {...station, [{enquete: "polls", batalha: "battles", quiz: "quizzes"}[kind]]: rows, live};
  }
  if (kind === "logos") {
    const [programs, logos] = await Promise.all([loaders.programs(tx, tenant), loaders.logos(tx, tenant)]);
    return {programs, logos};
  }
  if (kind === "tclock-shows") {
    const [programs, weatherXml] = await Promise.all([loaders.programs(tx, tenant), loaders.weather(tx, tenant)]);
    const weather = weatherFields(weatherXml);
    return {programs, weather, city: weather?.cidade ?? ""};
  }
  if (kind === "vmix-live") {
    const [programs, presenters, logos, {music}] = await Promise.all([
      loaders.programs(tx, tenant), loaders.presenters(tx, tenant), loaders.logos(tx, tenant), loaders.music(tx, tenant)]);
    return {programs, presenters, logos, music: music && {titulo: music.musica, artista: music.artista, capa: music.capa}};
  }
  const [station, profile, programs, presenters, logos, music, weatherXml, scripts, battles, polls, quizzes, battle, poll, quiz] = await Promise.all([
    loaders.station(tx, tenant), loaders.profile(tx, tenant), loaders.programs(tx, tenant), loaders.presenters(tx, tenant), loaders.logos(tx, tenant),
    loaders.music(tx, tenant), loaders.weather(tx, tenant), loaders.scripts(tx, tenant),
    loaders.history(tx, tenant, "battle"), loaders.history(tx, tenant, "poll"), loaders.history(tx, tenant, "quiz"),
    loaders.live(tx, tenant, "battle", now, timezone), loaders.live(tx, tenant, "poll", now, timezone), loaders.live(tx, tenant, "quiz", now, timezone)]);
  return {...station, ...profile, programs, presenters, logos, ...music, weatherXml, city: weatherFields(weatherXml)?.cidade ?? "",
    scripts, battles, polls, quizzes, live: {battle, poll, quiz}};
}

const renderers = {
  enquete: renderEnqueteXml, batalha: renderBatalhaXml, quiz: renderQuizXml,
  "tclock-shows": renderTclockShowsXml, "vmix-live": renderVmixLiveXml, geral: renderGeralXml, logos: renderLogosXml,
};

/** Renders one feed from the local database; `now` is injectable for tests. */
export async function renderLocalVmixXml(db, tenant, kind, {canPublish, req, now = new Date()} = {}) {
  if (!Object.hasOwn(renderers, kind)) throw new Error("invalid_vmix_xml");
  const state = await db.begin("isolation level repeatable read read only", async tx => {
    if (canPublish && !await canPublish(tx, req, tenant)) return false;
    const timezone = await stationZone(tx, tenant);
    const value = {...await snapshot(tx, tenant, kind, now, timezone), timezone};
    // Only media present in the station store may be referenced: a missing
    // object would stop the desktop publisher from writing the whole file.
    const hashes = [...new Set([...JSON.stringify(value).matchAll(mediaReference)].map(match => match[1]))];
    const found = hashes.length ? await tx`SELECT sha256 FROM housemix_station_media
      WHERE tenant_id=${tenant} AND sha256=ANY(${tx.array(hashes)}::text[]) AND mime LIKE 'image/%'` : [];
    return {...value, available: new Set(found.map(row => row.sha256))};
  });
  if (state === false) return false;
  return renderers[kind](state, now);
}

export function registerVmixXmlRoutes(route, db, canPublish) {
  for (const kind of Object.keys(renderers)) {
    route("get", `/v1/programs/${kind}.xml`, async (req, res, tenant) => {
      const xml = await renderLocalVmixXml(db, tenant, kind, {canPublish, req});
      if (xml === false) return res.status(409).json({error: "station_authority_frozen"});
      return res.type("application/xml").send(xml);
    });
  }
}
