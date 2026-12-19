import { lstat, readFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import postgres from "postgres";
import { replayReservePrograms } from "../program-reserve-replay.mjs";
import { stationBackupConnection } from "../station-database-backup.mjs";
import { stagingRestoreConnection } from "../station-database-restore.mjs";

async function main(env) {
  const directory = env.HOUSEMIX_JOURNAL_REPLICA_DESTINATION ?? "";
  const receipt = env.HOUSEMIX_JOURNAL_CHECKPOINT_FILE ?? "";
  const plan = env.HOUSEMIX_AUTHORITY_PLAN;
  if (env.HOUSEMIX_JOURNAL_REPLAY_APPROVED !== "true" || !["B", "C"].includes(plan) ||
      !isAbsolute(directory) || !isAbsolute(receipt) || !/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY ?? "")) {
    throw Error("reserve_replay_not_approved");
  }
  const active = stationBackupConnection(env.HOUSEMIX_DB_BACKUP_URL);
  const target = stagingRestoreConnection(env.HOUSEMIX_RESTORE_TARGET_URL);
  if ((active.port || "5432") === (target.port || "5432")) throw Error("restore_requires_separate_cluster");
  const info = await lstat(receipt);
  if (!info.isFile() || info.size > 4096) throw Error("invalid_reserve_checkpoint");
  const checkpoint = JSON.parse(await readFile(receipt, "utf8"));
  if (checkpoint?.verified !== true || checkpoint.tenantId !== env.HOUSEMIX_BACKUP_TENANT_ID ||
      (checkpoint.format !== undefined && !["v1", "v2"].includes(checkpoint.format))) {
    throw Error("invalid_reserve_checkpoint");
  }

  const key = Buffer.from(env.HOUSEMIX_BACKUP_KEY, "hex");
  const db = postgres(target.href, { max: 1, connect_timeout: 5, ssl: false });
  try {
    const result = await replayReservePrograms(db, { directory, key, checkpoint, plan, databaseName: target.pathname.slice(1) });
    console.log(JSON.stringify(result));
  } finally {
    key.fill(0);
    await db.end();
  }
}

main(process.env).catch(error => {
  console.error(/^[a-z][a-z0-9_]+$/.test(error.message) ? error.message : "reserve_replay_failed");
  process.exitCode = 1;
});
