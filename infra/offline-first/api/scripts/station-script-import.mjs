import { createHash, randomUUID } from "node:crypto";
import { appendScriptRevision } from "../script-routes.mjs";

const htmlEntities = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };

function scriptText(source) {
  return String(source ?? "")
    .replace(/<br\b[^>]*>|<\/(?:p|div|li|td|tr|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#\d+|#x[a-f\d]+|[a-z]+);/gi, (match, symbol) => {
      if (!symbol.startsWith("#")) return Object.hasOwn(htmlEntities, symbol) ? htmlEntities[symbol] : match;
      const code = /^#x/i.test(symbol) ? Number.parseInt(symbol.slice(2), 16) : Number(symbol.slice(1));
      return code > 0 && code <= 0x10FFFF && !(code >= 0xD800 && code <= 0xDFFF) ? String.fromCodePoint(code) : match;
    })
    .trim();
}

function displayScript(record) {
  return {
    title: record.titulo ?? "",
    program: record.programa_nome ?? "",
    studio: record.estudio ?? "",
    airDate: record.data_programa ?? "",
    airTime: String(record.horario ?? "").slice(0, 5),
    text: scriptText(record.conteudo_html),
    inactive: false,
  };
}

export async function importStationScriptRows(tx, { tenant, owner, device, records, mediaReferences }) {
  const entries = records.map(record => ({
    record, digest: createHash("sha256").update(JSON.stringify(record)).digest("hex"),
  }));
  if (!entries.length) return { importedScripts: 0, scriptConflicts: 0, updatedScriptMedia: 0 };
  const knownRows = await tx`
    SELECT input.script_id, local.version, known.applied_version,
      known.source_record->>'updated_at' AS source_updated, seen.media_references
    FROM unnest(
      ${tx.array(entries.map(({ record }) => record.id))}::uuid[],
      ${tx.array(entries.map(({ digest }) => digest))}::text[]
    ) AS input(script_id, digest)
    LEFT JOIN housemix_local_scripts local ON local.tenant_id = ${tenant} AND local.id = input.script_id
    LEFT JOIN housemix_local_script_sources known
      ON (known.tenant_id, known.script_id, known.applied_version) = (local.tenant_id, local.id, local.version)
    LEFT JOIN housemix_local_script_sources seen
      ON seen.tenant_id = ${tenant} AND seen.script_id = input.script_id AND seen.digest = input.digest
  `;
  const byId = new Map(knownRows.map(row => [row.script_id, row]));
  let importedScripts = 0;
  let scriptConflicts = 0;
  let updatedScriptMedia = 0;
  for (const { record, digest } of entries) {
    const prior = byId.get(record.id);
    const media = mediaReferences?.get(record.id) ?? [];
    if (prior?.media_references != null) {
      const known = new Set(prior.media_references.map(link => link.source));
      const added = media.filter(link => !known.has(link.source));
      if (added.length) {
        await tx`UPDATE housemix_local_script_sources
          SET media_references = media_references || ${tx.json(added)}
          WHERE tenant_id = ${tenant} AND script_id = ${record.id} AND digest = ${digest}`;
        updatedScriptMedia++;
      }
      continue;
    }
    const sourceTime = Date.parse(record.updated_at);
    const previousTime = Date.parse(prior?.source_updated);
    const diverged = prior?.version != null && (prior.applied_version == null || !Number.isFinite(sourceTime) ||
      !Number.isFinite(previousTime) || sourceTime <= previousTime);
    const appliedVersion = diverged ? null : (prior?.version ?? 0) + 1;
    if (appliedVersion !== null) {
      await appendScriptRevision(tx, { tenant, id: record.id, version: appliedVersion,
        operationId: randomUUID(), device, subject: owner, data: displayScript(record) });
      importedScripts++;
    } else {
      scriptConflicts++;
    }
    await tx`
      INSERT INTO housemix_local_script_sources
        (tenant_id, script_id, digest, applied_version, source_record, media_references)
      VALUES (${tenant}, ${record.id}, ${digest}, ${appliedVersion}, ${tx.json(record)},
        ${tx.json(media)})
    `;
  }
  return { importedScripts, scriptConflicts, updatedScriptMedia };
}
