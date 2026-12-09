import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import { programData } from "../program-routes.mjs";
import { appendProgramEvent } from "../program-journal.mjs";
import { prepareInlineStationMedia } from "../station-media-plan.mjs";

function checkUuid(value) {
  if (typeof value !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)) {
    throw new Error("invalid_station_binding");
  }
  return value;
}

export async function readStation(source, stationId, owner) {
  return source.begin("isolation level repeatable read read only", async tx => {
    const [station] = await tx`
      SELECT 1 FROM public.empresa_config WHERE id = ${stationId} AND user_id = ${owner}
    `;
    if (!station) throw new Error("source_station_owner_mismatch");
    const programs = await tx`
      SELECT to_jsonb(p) AS record FROM public.programas p WHERE p.user_id = ${owner} ORDER BY p.id LIMIT 501
    `;
    const presenters = await tx`
      SELECT to_jsonb(a) AS record FROM public.apresentadores a WHERE a.user_id = ${owner} ORDER BY a.id LIMIT 2001
    `;
    if (programs.length > 500 || presenters.length > 2000) throw new Error("station_import_capacity_exceeded");
    return { programs: programs.map(row => row.record), presenters: presenters.map(row => row.record) };
  });
}

export async function importStationPrograms({ source, target, binding, apply = false }) {
  const tenant = checkUuid(binding.tenantId);
  const stationId = checkUuid(binding.stationId);
  const owner = checkUuid(binding.ownerId);
  const snapshot = await readStation(source, stationId, owner);
  const digest = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  const media = prepareInlineStationMedia([...snapshot.programs, ...snapshot.presenters]);
  const presenterIds = new Set(snapshot.presenters.map(presenter => presenter.id));
  let missingPresenterLinks = 0;
  let unsupportedPrograms = 0;
  const programs = snapshot.programs.map((record, index) => {
    const { id, user_id, created_at, ...data } = media.projected[index];
    if (!programData(data) || Buffer.byteLength(JSON.stringify(data)) > 48 * 1024) unsupportedPrograms++;
    const links = new Set([data.apresentador_id, ...(data.apresentadores_ids || [])].filter(Boolean));
    for (const link of links) if (!presenterIds.has(link)) missingPresenterLinks++;
    return { id, data, record };
  });
  const projectedPresenters = media.projected.slice(programs.length);
  const unsupportedPresenters = projectedPresenters.filter(record =>
    Buffer.byteLength(JSON.stringify(record)) > 48 * 1024).length;
  const inlineMedia = media.counts;
  const counts = { programs: programs.length, presenters: snapshot.presenters.length, missingPresenterLinks, unsupportedPrograms, unsupportedPresenters, inlineMedia };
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
    if (receipt) {
      if (receipt.source_station_id !== stationId || receipt.source_owner_id !== owner || receipt.source_digest !== digest) {
        throw new Error("station_already_imported");
      }
      return { duplicate: true };
    }
    const [hasPrograms] = await tx`SELECT 1 FROM housemix_local_programs WHERE tenant_id = ${tenant} LIMIT 1`;
    if (hasPrograms) throw new Error("target_programs_already_exist");
    const [primary] = await tx`
      SELECT id FROM local_devices WHERE tenant_id = ${tenant} AND device_role = 'primary_server' AND status = 'active'
      ORDER BY created_at, id LIMIT 1 FOR SHARE
    `;
    if (!primary) throw new Error("target_primary_unavailable");
    await tx`
      INSERT INTO housemix_station_imports (tenant_id, source_station_id, source_owner_id, source_digest)
      VALUES (${tenant}, ${stationId}, ${owner}, ${digest})
    `;
    for (const [sha256, object] of media.objects) {
      await tx`
        INSERT INTO housemix_station_media (tenant_id, sha256, mime, content)
        VALUES (${tenant}, ${sha256}, ${object.mime}, ${object.bytes})
      `;
    }
    for (const [index, presenter] of snapshot.presenters.entries()) {
      await tx`
        INSERT INTO housemix_imported_presenters (tenant_id, id, source_record, display_record)
        VALUES (${tenant}, ${presenter.id}, ${tx.json(presenter)}, ${tx.json(projectedPresenters[index])})
      `;
    }
    for (const { id, data, record } of programs) {
      await tx`INSERT INTO housemix_local_programs (tenant_id, id, version, data) VALUES (${tenant}, ${id}, 1, ${tx.json(data)})`;
      await tx`
        INSERT INTO housemix_imported_program_sources (tenant_id, id, source_record)
        VALUES (${tenant}, ${id}, ${tx.json(record)})
      `;
      await appendProgramEvent(tx, { tenant, id, data, version: 1, device: primary.id, subject: owner, operation: randomUUID() });
    }
    return { duplicate: false };
  });
  return { ...counts, applied: !result.duplicate, ...result };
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
  if (process.argv.length > 3 || !["--preview", "--apply"].includes(mode)) throw new Error("invalid_import_mode");
  const sourceUrl = localDatabaseUrl(process.env.HOUSEMIX_IMPORT_SOURCE_URL, /^\/(?:nexohub_restaurado_\d{8}|housemix_test_source)$/);
  const targetUrl = mode === "--apply"
    ? localDatabaseUrl(process.env.HOUSEMIX_IMPORT_TARGET_URL, /^\/housemix_(?:local|test)$/) : null;
  if (targetUrl && targetUrl.hostname === sourceUrl.hostname && targetUrl.port === sourceUrl.port) {
    throw new Error("import_requires_separate_clusters");
  }
  const source = postgres(sourceUrl.href, { max: 1, connect_timeout: 5 });
  const target = targetUrl ? postgres(targetUrl.href, { max: 1, connect_timeout: 5 }) : null;
  try {
    const result = await importStationPrograms({
      source, target, apply: mode === "--apply",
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
