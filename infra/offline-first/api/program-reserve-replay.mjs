import { canonicalProgramJournalValue, programSnapshotDigest, scanProgramBackup } from "./program-backup-recovery.mjs";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const cursor = /^(0|[1-9]\d{0,18})$/;
const digest = /^[a-f0-9]{64}$/;
const staging = /^housemix_restore_[a-f0-9]{32}$/;
const validCursor = value => typeof value === "string" && cursor.test(value) && BigInt(value) <= 9223372036854775807n;
const payload = ({ sequence, id, program_id, version, data }) => ({ sequence, id, program_id, version, data });
const provenance = ({ sequence, device_id, operator_subject, operation_id, created_at }) =>
  ({ sequence, device_id, operator_subject, operation_id, created_at });

async function reconcileProvenance(tx, tenantId, batch) {
  const expected = batch.map(provenance);
  const present = await tx`SELECT sequence::text, device_id, operator_subject, operation_id,
    to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
    FROM housemix_reserve_program_provenance WHERE tenant_id = ${tenantId}
      AND sequence BETWEEN ${batch[0].sequence}::bigint AND ${batch.at(-1).sequence}::bigint
    ORDER BY sequence`;
  const bySequence = new Map(expected.map(event => [event.sequence, event]));
  for (const row of present) {
    if (canonicalProgramJournalValue(row) !== canonicalProgramJournalValue(bySequence.get(row.sequence))) {
      throw Error("reserve_replica_provenance_mismatch");
    }
    bySequence.delete(row.sequence);
  }
  const missing = [...bySequence.values()];
  if (!missing.length) return;
  const inserted = await tx`INSERT INTO housemix_reserve_program_provenance
      (tenant_id, sequence, device_id, operator_subject, operation_id, created_at)
    SELECT ${tenantId}, sequence, device_id, operator_subject, operation_id, created_at
    FROM jsonb_to_recordset(${tx.json(missing)}::jsonb)
      AS event(sequence bigint, device_id uuid, operator_subject text, operation_id uuid, created_at timestamptz)
    RETURNING sequence`;
  if (inserted.length !== missing.length) throw Error("reserve_replica_write_mismatch");
}

export async function replayReservePrograms(db, { directory, key, checkpoint, plan, databaseName }) {
  const { tenantId, cursor: expectedCursor, snapshotSha256, eventsSha256, format = "v1" } = checkpoint ?? {};
  if (typeof tenantId !== "string" || !uuid.test(tenantId) || !validCursor(expectedCursor) ||
      typeof snapshotSha256 !== "string" || !digest.test(snapshotSha256) ||
      typeof eventsSha256 !== "string" || !digest.test(eventsSha256) ||
      !["v1", "v2"].includes(format) || !["B", "C"].includes(plan) ||
      typeof databaseName !== "string" || !staging.test(databaseName)) {
    throw Error("invalid_reserve_checkpoint");
  }
  return db.begin(async tx => {
    const [identity] = await tx`SELECT current_database() AS name, current_setting('server_version_num')::int AS major`;
    if (identity?.name !== databaseName || identity.major < 170000 || identity.major >= 180000) {
      throw Error("reserve_database_mismatch");
    }
    const stations = await tx`SELECT id, status FROM tenants ORDER BY id LIMIT 2`;
    if (stations.length !== 1 || stations[0].id !== tenantId || stations[0].status !== "active") {
      throw Error("reserve_station_mismatch");
    }
    // This row serializes parallel replays and prevents authority activation
    // while the staging database is being checked.
    const [authority] = await tx`SELECT frozen, target_plan FROM housemix_local_authority
      WHERE tenant_id = ${tenantId} FOR UPDATE`;
    if (!authority?.frozen || authority.target_plan !== plan) throw Error("reserve_fence_required");

    const [head] = await tx`SELECT coalesce(max(sequence), 0)::text AS cursor FROM housemix_reserve_program_events
      WHERE tenant_id = ${tenantId}`;
    const existing = BigInt(head.cursor);
    if (existing > BigInt(expectedCursor)) throw Error("reserve_replica_ahead");
    let eventCount = 0;
    const recovered = await scanProgramBackup({
      directory, key, tenantId, expectedCursor, allowNewerBatches: true, format,
      onBatch: async batch => {
        const first = batch[0].sequence;
        const last = batch.at(-1).sequence;
        if (BigInt(first) <= existing) {
          const rows = await tx`SELECT sequence::text, id, program_id, version, data
            FROM housemix_reserve_program_events WHERE tenant_id = ${tenantId}
              AND sequence BETWEEN ${first}::bigint AND ${last}::bigint ORDER BY sequence`;
          const prefix = batch.filter(event => BigInt(event.sequence) <= existing).map(payload);
          if (canonicalProgramJournalValue(rows) !== canonicalProgramJournalValue(prefix)) {
            throw Error("reserve_replica_prefix_mismatch");
          }
        }
        const missing = batch.filter(event => BigInt(event.sequence) > existing).map(payload);
        if (missing.length) {
          const inserted = await tx`INSERT INTO housemix_reserve_program_events
            (tenant_id, sequence, id, program_id, version, data)
          SELECT ${tenantId}, sequence, id, program_id, version, data
          FROM jsonb_to_recordset(${tx.json(missing)}::jsonb)
            AS event(sequence bigint, id uuid, program_id uuid, version integer, data jsonb)
          RETURNING sequence`;
          if (inserted.length !== missing.length) throw Error("reserve_replica_write_mismatch");
          eventCount += inserted.length;
        }
        if (format === "v2") await reconcileProvenance(tx, tenantId, batch);
      },
    });
    if (recovered.snapshotSha256 !== snapshotSha256 || recovered.eventsSha256 !== eventsSha256) {
      throw Error("reserve_source_checkpoint_mismatch");
    }
    const programs = await tx`SELECT id, version, data FROM housemix_reserve_programs
      WHERE tenant_id = ${tenantId} ORDER BY id LIMIT 501`;
    if (programSnapshotDigest(programs) !== snapshotSha256) throw Error("reserve_replica_snapshot_mismatch");
    return { tenantId, plan, format, ...recovered, copiedEvents: eventCount };
  });
}
