import { createHash, randomUUID } from "node:crypto";
import { commercialImageType } from "./commercial-data.mjs";
import { appendCommercialRevision, storeCommercialMedia } from "./commercial-routes.mjs";

const embedded = /^data:(image\/(?:png|jpeg|gif|webp|avif));base64,([A-Za-z0-9+/=]+)$/;
/**
 * A company logo saved inside the record itself (earlier versions did it when the upload failed) becomes an image of
 * the station's store, so geral.xml, broadcast.xml and the secondaries can use it. Nothing else of the record changes.
 */
export async function storeEmbeddedLogos(db) {
  const rows = await db`SELECT tenant_id,id FROM housemix_commercial_records WHERE domain='station-profile' AND NOT inactive AND data->>'logo' LIKE 'data:image/%'`;
  let changed = 0;
  for (const { tenant_id: tenant, id } of rows) await db.begin(async tx => {
    const [row] = await tx`SELECT version,data FROM housemix_commercial_records WHERE tenant_id=${tenant} AND domain='station-profile' AND id=${id} FOR UPDATE`;
    const match = embedded.exec(row?.data?.logo ?? ""), bytes = match && Buffer.from(match[2], "base64");
    if (!bytes || !commercialImageType(bytes, match[1])) return;
    const [device] = await tx`SELECT id FROM local_devices WHERE tenant_id=${tenant} AND device_role='primary_server' AND status='active' ORDER BY created_at,id LIMIT 1`;
    if (!device) return;
    const sha = createHash("sha256").update(bytes).digest("hex");
    await storeCommercialMedia(tx, tenant, sha, match[1], bytes);
    await appendCommercialRevision(tx, { tenant, domain: "station-profile", id, version: row.version + 1, device: device.id, subject: "station-logo",
      operationId: randomUUID(), inactive: false, data: { ...row.data, logo: `/__housemix_program_media/${sha}` }, request: { kind: "import_media" } });
    changed++;
  });
  return changed;
}
