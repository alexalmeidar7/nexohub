import { join } from "node:path";
import { backupProgramsThroughCheckpoint } from "../program-backup-checkpoint.mjs";

async function main(env) {
  const origin = new URL(env.HOUSEMIX_BACKUP_API_URL);
  const tenant = env.HOUSEMIX_BACKUP_TENANT_ID;
  const format = env.HOUSEMIX_JOURNAL_PRESERVE_PROVENANCE === "true" ? "v2" : "v1";
  if (!["http:", "https:"].includes(origin.protocol) || !/^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(origin.hostname) ||
      origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenant ?? "") ||
      !/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY ?? "") || !env.LOCALAPPDATA ||
      !/^[a-z0-9_-]{32,256}$/i.test(env.HOUSEMIX_BACKUP_DEVICE_KEY ?? "") ||
      !/^[a-z0-9_-]{40,64}$/i.test(env.HOUSEMIX_BACKUP_OPERATOR_SESSION ?? "")) {
    throw new Error("invalid_backup_configuration");
  }
  async function request(path) {
    const response = await fetch(new URL(path, origin), {
      redirect: "error", signal: AbortSignal.timeout(8000), headers: {
        authorization: `Bearer ${env.HOUSEMIX_BACKUP_DEVICE_KEY}`,
        "x-housemix-operator-session": env.HOUSEMIX_BACKUP_OPERATOR_SESSION,
      },
    });
    if (!response.ok) throw new Error("backup_request_failed");
    return response.json();
  }
  const { device } = await request("/v1/me");
  if (device?.device_role !== "standby_server" || device.tenant_id !== tenant) throw new Error("backup_device_not_authorized");
  const secret = Buffer.from(env.HOUSEMIX_BACKUP_KEY, "hex");
  try {
    const result = await backupProgramsThroughCheckpoint({
      directory: join(env.LOCALAPPDATA, "NexoHub", format === "v2" ? "ProgramJournalBackupV2" : "ProgramJournalBackup", tenant),
      key: secret,
      tenantId: tenant,
      loadCheckpoint: () => request("/v1/programs/backup-checkpoint"),
      format,
      loadPage: (after, through) => request(format === "v2"
        ? `/v1/programs/backup-events?after=${after}&through=${through}`
        : `/v1/programs/changes?after=${after}`),
    });
    console.log(JSON.stringify({ tenantId: tenant, format, ...result }));
  } finally {
    secret.fill(0);
  }
}

main(process.env).catch(error => {
  console.error(/^[a-z][a-z0-9_]+$/.test(error.message) ? error.message : "program_backup_failed");
  process.exitCode = 1;
});
