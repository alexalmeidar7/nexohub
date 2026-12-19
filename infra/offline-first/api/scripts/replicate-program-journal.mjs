import { replicateProgramJournal } from "../program-backup.mjs";

async function main(env) {
  if (env.HOUSEMIX_JOURNAL_REPLICA_APPROVED !== "true" ||
      !/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY ?? "") ||
      !/^(0|[1-9]\d{0,15})$/.test(env.HOUSEMIX_JOURNAL_REPLICA_MAX_BYTES ?? "")) {
    throw Error("invalid_replica_configuration");
  }
  const key = Buffer.from(env.HOUSEMIX_BACKUP_KEY, "hex");
  try {
    const result = await replicateProgramJournal({
      source: env.HOUSEMIX_JOURNAL_REPLICA_SOURCE ?? "",
      destination: env.HOUSEMIX_JOURNAL_REPLICA_DESTINATION ?? "",
      tenantId: env.HOUSEMIX_BACKUP_TENANT_ID ?? "",
      maxBytes: Number(env.HOUSEMIX_JOURNAL_REPLICA_MAX_BYTES),
      format: env.HOUSEMIX_JOURNAL_PRESERVE_PROVENANCE === "true" ? "v2" : "v1",
      key,
    });
    console.log(JSON.stringify(result));
  } finally {
    key.fill(0);
  }
}

main(process.env).catch(error => {
  console.error(/^[a-z][a-z0-9_]+$/.test(error.message) ? error.message : "program_replica_failed");
  process.exitCode = 1;
});
