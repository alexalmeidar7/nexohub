import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import { programData } from "../program-routes.mjs";
import { appendProgramEvent } from "../program-journal.mjs";
import { localizeEmbeddedImages, prepareInlineStationMedia, stationMediaFields } from "../station-media-plan.mjs";
import { prepareStorageMedia } from "../station-storage.mjs";
import { openStationArchive } from "../station-storage-archive.mjs";
import { collectScriptImageReferences } from "../station-script-media.mjs";
import { importStationScriptRows } from "./station-script-import.mjs";
import { readCommercialSource, importCommercialRows, readAdsReportSource, importAdsReportRows } from "./station-commercial-import.mjs";
import { campaignMediaReferences, commercialDigest, commercialImageType, commercialMediaFields, localCommercialHash } from "../commercial-data.mjs";

function checkUuid(value) {
  if (typeof value !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)) {
    throw new Error("invalid_station_binding");
  }
  return value;
}

async function readStationRows(tx, table, owner, capacity) {
  const records = [];
  let cursor = null;
  while (true) {
    const limit = Math.min(100, capacity - records.length + 1);
    const rows = await tx`
      SELECT item.id, to_jsonb(item) - ${table === "roteiros" ? ["share_token", "share_login"] : []}::text[] AS record
      FROM public.${tx(table)} item
      WHERE item.user_id = ${owner} AND (${cursor}::uuid IS NULL OR item.id > ${cursor}::uuid)
      ORDER BY item.id LIMIT ${limit}
    `;
    for (const { id, record } of rows) {
      if (record.id !== checkUuid(id) || record.user_id !== owner) throw new Error("source_station_owner_mismatch");
      records.push(record);
    }
    if (records.length > capacity) throw new Error("station_import_capacity_exceeded");
    if (rows.length < limit) return records;
    cursor = rows.at(-1).id;
  }
}

export async function readStation(source, stationId, owner) {
  return source.begin("isolation level repeatable read read only", async tx => {
    const [station] = await tx`
      SELECT 1 FROM public.empresa_config WHERE id = ${stationId} AND user_id = ${owner}
    `;
    if (!station) throw new Error("source_station_owner_mismatch");
    const programs = await readStationRows(tx, "programas", owner, 500);
    const presenters = await readStationRows(tx, "apresentadores", owner, 2000);
    const [optional] = await tx`SELECT to_regclass('public.roteiros') IS NOT NULL AS has_scripts`;
    const commercial = await readCommercialSource(tx, owner);
    const adsReport = await readAdsReportSource(tx, owner);
    const extra = {...(Object.keys(commercial).length ? { commercial } : {}), ...(adsReport ? { adsReport } : {})};
    if (!optional.has_scripts) return { programs, presenters, ...extra };
    const scripts = await readStationRows(tx, "roteiros", owner, 5000);
    return { programs, presenters, scripts, ...extra };
  });
}

function newRecords(stored, incoming, recordOf = record => record) {
  const source = new Map(incoming.map(row => [row.id, recordOf(row)]));
  for (const { id, source_record } of stored) {
    if (JSON.stringify(source.get(id)) !== JSON.stringify(source_record)) {
      throw new Error("incremental_source_conflict");
    }
    source.delete(id);
  }
  return incoming.filter(row => source.has(row.id));
}

async function previousMediaBindings(target, tenant, stationId, owner, incremental, scriptDigests, hasCommercial) {
  return target.begin("isolation level repeatable read read only", async tx => {
    const [binding] = await tx`
      SELECT t.status, imported.source_station_id, imported.source_owner_id
      FROM tenants t JOIN tenant_memberships member ON member.tenant_id = t.id
      LEFT JOIN housemix_station_imports imported ON imported.tenant_id = t.id
      WHERE t.id = ${tenant} AND member.user_subject = ${owner} AND member.role = 'owner'`;
    if (binding?.status !== "active" || (binding.source_station_id &&
        (binding.source_station_id !== stationId || binding.source_owner_id !== owner))) {
      throw new Error("target_owner_binding_missing");
    }
    if (binding.source_station_id && !incremental) return null;
    const programs = await tx`SELECT s.id, s.source_record, p.data AS display
      FROM housemix_imported_program_sources s JOIN housemix_local_programs p ON p.tenant_id=s.tenant_id AND p.id=s.id
      WHERE s.tenant_id=${tenant}`;
    const presenters = await tx`SELECT id, source_record, display_record AS display FROM housemix_imported_presenters WHERE tenant_id=${tenant}`;
    const objects = await tx`SELECT sha256 FROM housemix_station_media WHERE tenant_id=${tenant}`;
    const hashes = new Set(objects.map(row => row.sha256));
    const scripts = new Map();
    if (scriptDigests.size) {
      const rows = await tx`SELECT script_id, digest, media_references FROM housemix_local_script_sources
        WHERE tenant_id = ${tenant} AND digest = ANY(${tx.array([...scriptDigests.values()])}::text[])`;
      for (const row of rows) {
        if (scriptDigests.get(row.script_id) !== row.digest) continue;
        scripts.set(row.script_id, new Map(row.media_references
          .filter(link => link && hashes.has(link.sha256))
          .map(link => [link.source, link.sha256])));
      }
    }
    const commercial = hasCommercial ? await tx`SELECT s.domain,s.id,s.digest,s.source_record,r.data AS display
      FROM housemix_commercial_sources s JOIN housemix_commercial_records r ON r.tenant_id=s.tenant_id AND r.domain=s.domain AND r.id=s.id
      WHERE s.tenant_id=${tenant} AND s.applied_version IS NOT NULL` : [];
    return { programs, presenters, hashes, scripts, commercial };
  });
}

export async function importStationPrograms({ source, target, binding, apply = false, incremental = false, storage }) {
  const tenant = checkUuid(binding.tenantId);
  const stationId = checkUuid(binding.stationId);
  const owner = checkUuid(binding.ownerId);
  const snapshot = await (source.readStation ?? readStation)(source, stationId, owner);
  const { scripts = [], commercial = {}, adsReport, ...programSnapshot } = snapshot;
  const digest = createHash("sha256").update(JSON.stringify(programSnapshot)).digest("hex");
  const commercialEntries = Object.entries(commercial);
  const media = prepareInlineStationMedia([...snapshot.programs, ...snapshot.presenters, ...commercialEntries.flatMap(([, rows]) => rows)]);
  let commercialOffset = snapshot.programs.length + snapshot.presenters.length;
  const commercialProjected = Object.fromEntries(commercialEntries.map(([domain, rows]) => {
    const projected = media.projected.slice(commercialOffset, commercialOffset + rows.length);
    if(domain==="campaigns")for(const record of projected)record.media=structuredClone(record.media);
    if(domain==="studio-images")for(const record of projected)record.tvs=structuredClone(record.tvs);
    if(domain==="broadcast")for(const row of projected)row.manualInserts=structuredClone(row.manualInserts);
    if(domain==="agenda")for(const record of projected)record.artes_urls=structuredClone(record.artes_urls);
    const inlineFields=domain==="clients"?["logo_url"]:domain==="battle-history"?["artista1_imagem","artista2_imagem"]:
      domain==="quiz-history"?["imagem_resposta"]:[];
    for(const record of projected)for(const field of inlineFields){
      if(typeof record[field]!=="string"||!/^data:image\/(?:png|jpeg|webp|gif|avif);base64,/i.test(record[field]))continue;
      const inline=prepareInlineStationMedia([{imagem_url:record[field]}]);
      if(inline.counts.invalidReferences)continue;
      const reference=inline.projected[0].imagem_url;
      const hash=localCommercialHash(reference);
      const object=hash&&inline.objects.get(hash);
      if(!object||!commercialImageType(object.bytes,object.mime))continue;
      const previous=media.objects.get(hash);
      if(previous&&previous.mime!==object.mime)throw Error("media_mime_conflict");
      media.counts.references++;
      if(!previous){
        media.objects.set(hash,object);
        media.counts.uniqueObjects++;
        media.counts.uniqueBytes+=object.bytes.length;
      }
      record[field]=reference;
    }
    // Any other image inside the record (a scene, an insert, a rich text) also leaves it for the local media.
    for(const record of projected)for(const [field,value] of Object.entries(record)){
      if(value&&/data:image\//i.test(typeof value==="string"?value:JSON.stringify(value)))record[field]=localizeEmbeddedImages(value,(hash,object)=>{
        const previous=media.objects.get(hash);
        if(previous)return previous.mime===object.mime;
        if(!commercialImageType(object.bytes,object.mime))return false;
        media.objects.set(hash,object);
        media.counts.references++;media.counts.uniqueObjects++;media.counts.uniqueBytes+=object.bytes.length;
        return true;
      });
    }
    commercialOffset += rows.length;
    return [domain, projected];
  }));
  let storageStats;
  let scriptMedia;
  let scriptMediaReferences;
  function includeScriptMedia() {
    if (scriptMedia.invalidInlineReferences) throw new Error("unsupported_inline_script_media");
    for (const [hash, object] of scriptMedia.objects) {
      const existing = media.objects.get(hash);
      if (existing && existing.mime !== object.mime) throw new Error("station_media_conflict");
      if (!existing) media.objects.set(hash, object);
    }
    scriptMediaReferences = scriptMedia.resolved();
  }
  const backfills = { programs: new Map(), presenters: new Map() };
  if (apply && storage) {
    const scriptDigests = new Map(scripts.map(record =>
      [record.id, createHash("sha256").update(JSON.stringify(record)).digest("hex")]));
    const existing = await previousMediaBindings(target, tenant, stationId, owner, incremental, scriptDigests, commercialEntries.length > 0);
    if (existing) {
      const programIds = new Set(newRecords(existing.programs, snapshot.programs).map(row => row.id));
      const presenterIds = new Set(newRecords(existing.presenters, snapshot.presenters).map(row => row.id));
      const cached = new Map();
      for (const { source_record, display } of [...existing.programs, ...existing.presenters]) {
        for (const field of stationMediaFields) {
          const hash = /^\/__housemix_program_media\/([a-f0-9]{64})$/.exec(display?.[field] ?? "")?.[1];
          if (existing.hashes.has(hash) && typeof source_record[field] === "string") cached.set(source_record[field], hash);
        }
      }
      const projected = media.projected.slice(0, snapshot.programs.length + snapshot.presenters.length).filter((row, index) =>
        (index < snapshot.programs.length ? programIds : presenterIds).has(row.id));
      const knownCommercial = new Map(existing.commercial.map(row => [`${row.domain}:${row.id}:${row.digest}`, row]));
      for (const [domain, records] of commercialEntries) for (const [i, record] of records.entries()) {
        const display = commercialProjected[domain][i];
        const known = knownCommercial.get(`${domain}:${record.id}:${commercialDigest(record)}`);
        for (const field of commercialMediaFields) {
          const hash = localCommercialHash(known?.display?.[field]);
          if (hash && existing.hashes.has(hash)) display[field] = known.display[field];
        }
        if(domain==="agenda"&&Array.isArray(display.artes_urls)){
          display.artes_urls=display.artes_urls.map((url,index)=>{
            const match=known?.display?.artes_urls?.[index];
            const hash=localCommercialHash(match);
            return hash&&existing.hashes.has(hash)&&known.source_record.artes_urls?.[index]===url?match:url;
          });
        }
        projected.push(display);
      }
      const backfillRows = [];
      for (const type of ["programs", "presenters"]) {
        for (const row of existing[type]) {
          const deferred = Object.fromEntries(stationMediaFields
            .filter(field => typeof row.display?.[field] === "string" &&
              row.display[field] === row.source_record[field])
            .map(field => [field, row.display[field]]));
          if (!Object.keys(deferred).length) continue;
          const downloaded = { ...deferred };
          projected.push(downloaded);
          backfillRows.push({ type, id: row.id, deferred, downloaded });
        }
      }
      scriptMedia = collectScriptImageReferences(scripts, existing.scripts);
      storageStats = await prepareStorageMedia({ ...media, projected: [...projected, ...scriptMedia.projected] },
        { ...storage, cached, credentials: storage.credentials && { ...storage.credentials, owner },
          campaignAssets:(commercialProjected.campaigns??[]).flatMap(row=>campaignMediaReferences(row.media).map(reference=>({...reference,owner}))),
          agendaAssets:[
            ...(commercialProjected["studio-images"]??[]).flatMap(group=>Array.isArray(group.tvs)?
              group.tvs.map(row=>({row,field:"imagem_url",owner,studioGroup:group.id})):[]),
            ...(commercialProjected.agenda??[]).flatMap(row=>Array.isArray(row.artes_urls)?
              row.artes_urls.map((_,field)=>({row:row.artes_urls,field,owner})):[]),
            ...(commercialProjected["promo-screen"]??[]).map(row=>({row,field:"bg_image_url",owner,promoScreen:true})),
            ...(commercialProjected.clients??[]).map(row=>({row,field:"logo_url",owner,sponsor:true})),
            ...(commercialProjected.broadcast??[]).flatMap(row=>[
              {row,field:"assuntoBgUrl",owner,broadcast:true},
              ...(Array.isArray(row.manualInserts)?row.manualInserts.filter(item=>item&&typeof item==="object")
                .map(item=>({row:item,field:"imageUrl",owner,broadcast:true})):[]),
            ]),
          ] });
      includeScriptMedia();
      for (const { type, id, deferred, downloaded } of backfillRows) {
        const fields = Object.entries(downloaded)
          .filter(([field, value]) => value !== deferred[field])
          .map(([field, value]) => ({ field, original: deferred[field], value }));
        if (fields.length) backfills[type].set(id, fields);
      }
    }
  }
  if (apply && !scriptMediaReferences) {
    scriptMedia = collectScriptImageReferences(scripts);
    includeScriptMedia();
  }
  const presenterIds = new Set(snapshot.presenters.map(presenter => presenter.id));
  let missingPresenterLinks = 0;
  let unsupportedPrograms = 0;
  const programs = snapshot.programs.map((record, index) => {
    const { id, user_id, created_at, ...data } = media.projected[index];
    if (!programData(data) || Buffer.byteLength(JSON.stringify(data)) > 48 * 1024) unsupportedPrograms++;
    const links = new Set([data.apresentador_id, ...(data.apresentadores_ids || [])].filter(Boolean));
    // A presenter deleted at the station leaves its link behind in the program. The row is copied as it is and
    // counted: the screens show the program without that presenter, as online.
    for (const link of links) if (!presenterIds.has(link)) missingPresenterLinks++;
    return { id, data, record };
  });
  const projectedPresenters = media.projected.slice(programs.length, programs.length + snapshot.presenters.length);
  const unsupportedPresenters = projectedPresenters.filter(record =>
    Buffer.byteLength(JSON.stringify(record)) > 48 * 1024).length;
  const inlineMedia = media.counts;
  const counts = { programs: programs.length, presenters: snapshot.presenters.length,
    ...(snapshot.scripts ? { scripts: scripts.length } : {}),
    ...(commercialEntries.length ? { commercial: Object.fromEntries(commercialEntries.map(([domain, rows]) => [domain, rows.length])) } : {}),
    ...(adsReport ? { adsEvents: adsReport.length } : {}),
    missingPresenterLinks, unsupportedPrograms, unsupportedPresenters, inlineMedia };
  if (!apply) return { ...counts, applied: false };
  if (unsupportedPrograms) throw new Error("unsupported_source_programs");
  if (unsupportedPresenters) throw new Error("unsupported_source_presenters");
  if (inlineMedia.invalidReferences) throw new Error("unsupported_inline_media");

  const result = await target.begin(async tx => {
    const [active] = await tx`SELECT id FROM tenants WHERE id = ${tenant} AND status = 'active' FOR UPDATE`;
    if (!active) throw new Error("target_tenant_unavailable");
    const [member] = await tx`
      SELECT 1 FROM tenant_memberships WHERE tenant_id = ${tenant} AND user_subject = ${owner} AND role = 'owner'
    `;
    if (!member) throw new Error("target_owner_binding_missing");
    const [receipt] = await tx`
      SELECT source_station_id, source_owner_id, source_digest
      FROM housemix_station_imports WHERE tenant_id = ${tenant}
    `;
    let pendingPrograms = programs;
    let pendingPresenters = snapshot.presenters;
    const importScripts = async primaryId => scripts.length
      ? importStationScriptRows(tx, { tenant, owner, device: primaryId, records: scripts, mediaReferences: scriptMediaReferences })
      : {};
    if (receipt) {
      if (receipt.source_station_id !== stationId || receipt.source_owner_id !== owner) {
        throw new Error("station_already_imported");
      }
      if (!incremental) {
        if (receipt.source_digest !== digest) throw new Error("station_already_imported");
        return { duplicate: true };
      }
      pendingPrograms = newRecords(await tx`SELECT id, source_record FROM housemix_imported_program_sources WHERE tenant_id = ${tenant}`,
        programs, row => row.record);
      pendingPresenters = newRecords(await tx`SELECT id, source_record FROM housemix_imported_presenters WHERE tenant_id = ${tenant}`,
        snapshot.presenters);
      if (!adsReport && !commercialEntries.length && !scripts.length && !pendingPrograms.length && !pendingPresenters.length &&
          !backfills.programs.size && !backfills.presenters.size) return { duplicate: true };
    }
    const [local] = await tx`SELECT count(*)::int AS total FROM housemix_local_programs WHERE tenant_id = ${tenant}`;
    if (!receipt && local.total) throw new Error("target_programs_already_exist");
    if (local.total + pendingPrograms.length > 500) throw new Error("station_import_capacity_exceeded");
    const [primary] = await tx`
      SELECT id FROM local_devices WHERE tenant_id = ${tenant} AND device_role = 'primary_server' AND status = 'active'
      ORDER BY created_at, id LIMIT 1 FOR SHARE
    `;
    if (!primary) throw new Error("target_primary_unavailable");
    if (!receipt) await tx`
      INSERT INTO housemix_station_imports (tenant_id, source_station_id, source_owner_id, source_digest)
      VALUES (${tenant}, ${stationId}, ${owner}, ${digest})
    `;
    const scriptResult = await importScripts(primary.id);
    for (const [sha256, object] of media.objects) {
      const [inserted] = await tx`
        INSERT INTO housemix_station_media (tenant_id, sha256, mime, content)
        VALUES (${tenant}, ${sha256}, ${object.mime}, ${object.bytes})
        ON CONFLICT (tenant_id, sha256) DO NOTHING
        RETURNING sha256
      `;
      if (!inserted) {
        const [existing] = await tx`SELECT 1 FROM housemix_station_media
          WHERE tenant_id = ${tenant} AND sha256 = ${sha256} AND mime = ${object.mime} AND content = ${object.bytes}`;
        if (!existing) throw new Error("station_media_conflict");
      }
    }
    const presenterDisplay = new Map(projectedPresenters.map(record => [record.id, record]));
    for (const presenter of pendingPresenters) {
      await tx`
        INSERT INTO housemix_imported_presenters (tenant_id, id, source_record, display_record)
        VALUES (${tenant}, ${presenter.id}, ${tx.json(presenter)}, ${tx.json(presenterDisplay.get(presenter.id))})
      `;
    }
    for (const { id, data, record } of pendingPrograms) {
      await tx`INSERT INTO housemix_local_programs (tenant_id, id, version, data) VALUES (${tenant}, ${id}, 1, ${tx.json(data)})`;
      await tx`
        INSERT INTO housemix_imported_program_sources (tenant_id, id, source_record)
        VALUES (${tenant}, ${id}, ${tx.json(record)})
      `;
      await appendProgramEvent(tx, { tenant, id, data, version: 1, device: primary.id, subject: owner, operation: randomUUID() });
    }
    let updatedMediaRecords = 0;
    for (const [id, fields] of backfills.programs) {
      const [row] = await tx`SELECT data FROM housemix_local_programs WHERE tenant_id = ${tenant} AND id = ${id} FOR UPDATE`;
      const data = mergeImportedMedia(row?.data, fields);
      if (!data) continue;
      const [{ version }] = await tx`UPDATE housemix_local_programs SET data = ${tx.json(data)}, version = version + 1
        WHERE tenant_id = ${tenant} AND id = ${id} RETURNING version`;
      await appendProgramEvent(tx, { tenant, id, data, version, device: primary.id, subject: owner, operation: randomUUID() });
      updatedMediaRecords++;
    }
    for (const [id, fields] of backfills.presenters) {
      const [row] = await tx`SELECT display_record FROM housemix_imported_presenters WHERE tenant_id = ${tenant} AND id = ${id} FOR UPDATE`;
      const data = mergeImportedMedia(row?.display_record, fields);
      if (!data) continue;
      await tx`UPDATE housemix_imported_presenters SET display_record = ${tx.json(data)} WHERE tenant_id = ${tenant} AND id = ${id}`;
      updatedMediaRecords++;
    }
    const [integrity] = await tx`
      SELECT
        (SELECT count(*) FROM housemix_local_programs WHERE tenant_id = ${tenant}) = ${local.total + pendingPrograms.length} AND
        (SELECT count(*) FROM housemix_imported_program_sources source
          JOIN housemix_local_programs program ON program.tenant_id = source.tenant_id AND program.id = source.id
         WHERE source.tenant_id = ${tenant} AND source.source_record->>'id' = program.id::text
           AND source.source_record->>'user_id' = ${owner}) = ${programs.length} AND
        (SELECT count(*) FROM housemix_imported_presenters WHERE tenant_id = ${tenant}
           AND source_record->>'id' = id::text AND source_record->>'user_id' = ${owner}) = ${snapshot.presenters.length} AND
        (SELECT count(*) FROM housemix_station_media WHERE tenant_id = ${tenant}) >= ${media.objects.size} AND
        (SELECT count(*) FROM housemix_program_events WHERE tenant_id = ${tenant}) >= ${programs.length}
        AS verified
    `;
    if (!integrity?.verified) throw new Error("station_import_integrity_failure");
    if (scripts.length) {
      const [scriptIntegrity] = await tx`
        WITH expected AS (
          SELECT * FROM unnest(${tx.array(scripts.map(record => record.id))}::uuid[],
            ${tx.array(scripts.map(record => createHash("sha256").update(JSON.stringify(record)).digest("hex")))}::text[])
            AS input(script_id, digest)
        )
        SELECT NOT EXISTS (
          SELECT 1 FROM expected e
          LEFT JOIN housemix_local_script_sources s ON s.tenant_id = ${tenant}
            AND s.script_id = e.script_id AND s.digest = e.digest
          WHERE s.script_id IS NULL OR s.source_record->>'id' IS DISTINCT FROM e.script_id::text
            OR s.source_record->>'user_id' IS DISTINCT FROM ${owner}
            OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(s.media_references) ref
              WHERE NOT EXISTS (SELECT 1 FROM housemix_station_media m
                WHERE m.tenant_id = ${tenant} AND m.sha256 = ref->>'sha256')
            )
        ) AS verified
      `;
      if (!scriptIntegrity?.verified) throw new Error("station_script_import_integrity_failure");
    }
    const commercialResult = commercialEntries.length ? await importCommercialRows(tx, {tenant, owner, device: primary.id, source: commercial, projected: commercialProjected}) : null;
    const adsResult = adsReport ? await importAdsReportRows(tx,tenant,adsReport) : null;
    const noCommercialChanges = !commercialResult || Object.values(commercialResult).every(value => value === 0);
    const noChanges = receipt && noCommercialChanges && !adsResult?.initialized && !adsResult?.inserted && !pendingPrograms.length && !pendingPresenters.length && !updatedMediaRecords &&
      !scriptResult.importedScripts && !scriptResult.scriptConflicts && !scriptResult.updatedScriptMedia;
    if (noChanges && !backfills.programs.size && !backfills.presenters.size) return { duplicate: true, ...scriptResult, ...(commercialResult ? { commercialResult } : {}) };
    return { duplicate: false, importedPrograms: pendingPrograms.length, importedPresenters: pendingPresenters.length,
      updatedMediaRecords, ...scriptResult, ...(commercialResult ? { commercialResult } : {}), ...(adsResult ? { adsResult } : {}) };
  });
  return { ...counts, ...(storageStats ? { storage: storageStats } : {}), applied: !result.duplicate, ...result };
}

function mergeImportedMedia(current, fields) {
  if (!current) return null;
  const patch = Object.fromEntries(fields.filter(({ field, original }) => current[field] === original)
    .map(({ field, value }) => [field, value]));
  return Object.keys(patch).length ? { ...current, ...patch } : null;
}

function localDatabaseUrl(value, databasePattern) {
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !/^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(url.hostname) ||
      url.hostname.split(".").some(octet => Number(octet) > 255) ||
      !databasePattern.test(url.pathname) || url.search || url.hash) {
    throw new Error("invalid_local_database_endpoint");
  }
  return url;
}

async function runCli() {
  const [mode = "--preview"] = process.argv.slice(2);
  if (process.argv.length > 3 || !["--preview", "--apply", "--incremental"].includes(mode)) throw new Error("invalid_import_mode");
  const apply = mode !== "--preview";
  const archiveFile = process.env.HOUSEMIX_IMPORT_STORAGE_MANIFEST;
  if (Boolean(archiveFile) !== Boolean(process.env.HOUSEMIX_IMPORT_STORAGE_MANIFEST_SHA256)) throw Error("missing_archive_receipt");
  const archive = archiveFile ? await openStationArchive(archiveFile, process.env.HOUSEMIX_IMPORT_STORAGE_MANIFEST_SHA256, {
    origin: process.env.HOUSEMIX_IMPORT_STORAGE_ORIGIN,
    tenantId: process.env.HOUSEMIX_IMPORT_TENANT_ID,
    stationId: process.env.HOUSEMIX_IMPORT_STATION_ID,
    ownerId: process.env.HOUSEMIX_IMPORT_OWNER_ID,
  }) : undefined;
  const sourceUrl = localDatabaseUrl(process.env.HOUSEMIX_IMPORT_SOURCE_URL, /^\/(?:nexohub_restaurado_\d{8}|housemix_test_source)$/);
  const targetUrl = apply
    ? localDatabaseUrl(process.env.HOUSEMIX_IMPORT_TARGET_URL, /^\/housemix_(?:local|test)$/) : null;
  if (targetUrl && targetUrl.hostname === sourceUrl.hostname && targetUrl.port === sourceUrl.port) {
    throw new Error("import_requires_separate_clusters");
  }
  const source = postgres(sourceUrl.href, { max: 1, connect_timeout: 5 });
  const target = targetUrl ? postgres(targetUrl.href, { max: 1, connect_timeout: 5 }) : null;
  try {
    const result = await importStationPrograms({
      source, target, apply, incremental: mode === "--incremental",
      storage: process.env.HOUSEMIX_IMPORT_STORAGE_ORIGIN ? {
        archive,
        origin: process.env.HOUSEMIX_IMPORT_STORAGE_ORIGIN,
        maxBytes: Number(process.env.HOUSEMIX_IMPORT_STORAGE_MAX_BYTES ?? 0),
        maxRequests: Number(process.env.HOUSEMIX_IMPORT_STORAGE_MAX_REQUESTS ?? 0),
        credentials: process.env.HOUSEMIX_IMPORT_STORAGE_USER_TOKEN ? {
          accessToken: process.env.HOUSEMIX_IMPORT_STORAGE_USER_TOKEN,
          apiKey: process.env.HOUSEMIX_IMPORT_STORAGE_PUBLISHABLE_KEY,
        } : undefined,
      } : undefined,
      binding: {
        tenantId: process.env.HOUSEMIX_IMPORT_TENANT_ID,
        stationId: process.env.HOUSEMIX_IMPORT_STATION_ID,
        ownerId: process.env.HOUSEMIX_IMPORT_OWNER_ID,
      },
    });
    console.log(JSON.stringify(result));
  } finally {
    await Promise.all([source.end({ timeout: 5 }), target?.end({ timeout: 5 })]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch(error => {
    const message = /^[a-z][a-z0-9_]+$/.test(error.message) ? error.message : "station_import_failed";
    console.error(message);
    process.exitCode = 1;
  });
}
