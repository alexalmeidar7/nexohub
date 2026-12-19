import { join } from "node:path";
import { runBackupCycle, mirrorStationPoint, readLatestBackupReceipt } from "./backup-cycle.mjs";
import { verifyDatabaseBackup } from "./database-backup.mjs";
import { backupStationDatabase } from "./station-database-backup.mjs";
import { backupStationFiles } from "./station-file-backup.mjs";
import { lstat,readFile } from "node:fs/promises";
import { createPublicKey } from "node:crypto";
import postgres from "postgres";
import { stationBackupConnection } from "./station-database-backup.mjs";
import { stagingRestoreConnection } from "./station-database-restore.mjs";
import { syncReserveAds,syncReserveInteractivity } from "./station-authority.mjs";

const DAY = 86_400_000;
const RETRY = 1_800_000;

export function startDailyBackup({ run, now = Date.now, onError = () => {}, onVerified = () => {}, schedule = setTimeout, cancel = clearTimeout, interval=DAY, retry=RETRY }) {
  let timer;
  let stopped = false;
  function arm(delay) {
    if (stopped) return;
    timer = schedule(tick, delay);
    timer?.unref?.();
  }
  async function tick() {
    if (stopped) return;
    try {
      const { completedAt,nextInterval=interval } = await run();
      if (!Number.isSafeInteger(completedAt)) throw new Error("invalid_backup_completion");
      if (stopped) return;
      onVerified(completedAt);
      arm(Math.max(1000, completedAt + nextInterval - now()));
    } catch {
      onError();
      arm(retry);
    }
  }
  arm(1000);
  return () => { stopped = true; cancel(timer); };
}

async function authorityFile(path){
  if(!path)throw Error("invalid_ads_replay_configuration");
  const stat=await lstat(path);
  if(!stat.isFile()||stat.size>65536)throw Error("invalid_ads_replay_configuration");
  return readFile(path);
}

export function startScheduledAdsReplay(env,{onError,onReplay=()=>{},run=runScheduledAdsReplay,schedule,cancel}={}){
  if(env.HOUSEMIX_AUTHORITY_ADS_REPLAY_APPROVED!=="true")return ()=>{};
  return startDailyBackup({interval:30000,retry:60000,onError,schedule,cancel,async run(){
    const result=await run(env);
    const completedAt=Date.now();
    if(result)onReplay({completedAt,copiedEvents:result.copiedEvents});
    return {completedAt,nextInterval:result?300000:30000};
  }});
}

export async function runScheduledAdsReplay(env){
  return runScheduledReserveReplay(env,"ADS",syncReserveAds);
}

export function startScheduledInteractivityReplay(env,{onError}={}){
  if(env.HOUSEMIX_AUTHORITY_INTERACTIVITY_REPLAY_APPROVED!=="true")return ()=>{};
  return startDailyBackup({interval:30000,retry:60000,onError,async run(){
    const result=await runScheduledInteractivityReplay(env);
    return {completedAt:Date.now(),nextInterval:result?300000:30000};
  }});
}

export async function runScheduledInteractivityReplay(env){
  return runScheduledReserveReplay(env,"INTERACTIVITY",syncReserveInteractivity);
}

async function runScheduledReserveReplay(env,domain,sync){
  const upstream=stationBackupConnection(env["HOUSEMIX_AUTHORITY_"+domain+"_SOURCE_URL"]);
  const staging=stagingRestoreConnection(env["HOUSEMIX_AUTHORITY_"+domain+"_STAGING_URL"]);
  const tenantId=env.HOUSEMIX_AUTHORITY_TENANT_ID,plan=env.HOUSEMIX_AUTHORITY_PLAN;
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(tenantId??"")||!["A","B","C"].includes(plan))
    throw Error("invalid_ads_replay_configuration");
  const target=postgres(staging.href,{max:1,connect_timeout:5,ssl:false});
  try{
    const [status]=await target`SELECT frozen,target_plan FROM housemix_local_authority WHERE tenant_id=${tenantId}`;
    if(!status?.frozen||status.target_plan!==plan)return;
    const freeze=await authorityFile(env.HOUSEMIX_AUTHORITY_FREEZE_FILE).catch(error=>{
      if(error.code==="ENOENT")return null;
      throw error;
    });
    if(!freeze)return;
    const sourceKey=createPublicKey(await authorityFile(env.HOUSEMIX_AUTHORITY_SOURCE_PUBLIC_KEY_FILE));
    const source=postgres(upstream.href,{max:1,connect_timeout:5,ssl:false});
    try{
      return await sync(source,target,{tenantId,plan,databaseName:staging.pathname.slice(1),
        freeze:JSON.parse(freeze),sourceKey});
    }finally{await source.end({timeout:5});}
  }finally{await target.end({timeout:5});}
}

export function startStationBackup(env, databaseUrl, { onError, onVerified, stationSlug, db }) {
  if (env.HOUSEMIX_BACKUP_CYCLE_APPROVED !== "true") return () => {};
  const nexo=env.NEXO_BACKUP_STREAM_APPROVED==="true";
  const mirrors=!nexo&&env.HOUSEMIX_FULL_MIRROR_APPROVED==="true";
  const interval=mirrors||nexo?3600000:DAY;
  const stops=[];
  if(mirrors)for(const node of ["B","C"]){
    let previous,checked=0;
    stops.push(startDailyBackup({interval:60000,retry:120000,onError:()=>console.warn("Station mirror unavailable",node),
      async run(){
        const directory=join(env.LOCALAPPDATA,"NexoHub","StationDatabaseBackup");
        const tenantId=env.HOUSEMIX_BACKUP_TENANT_ID,maxBytes=Number(env.HOUSEMIX_DB_BACKUP_MAX_BYTES);
        const standbyDirectory=env["HOUSEMIX_FULL_MIRROR_"+node];
        if(!standbyDirectory||env.HOUSEMIX_FULL_MIRROR_B?.toLowerCase()===env.HOUSEMIX_FULL_MIRROR_C?.toLowerCase()||
          !/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY??""))throw Error("invalid_mirror_configuration");
        const key=Buffer.from(env.HOUSEMIX_BACKUP_KEY,"hex");
        try{
          const latest=await readLatestBackupReceipt(directory,key,tenantId,maxBytes);
          if(!latest)throw Error("backup_pending");
          if(latest.backupId!==previous||Date.now()-checked>=3600000){
            const result=await mirrorStationPoint({directory,standbyDirectory,tenantId,key,maxBytes,
              transferBudget:Number(env.HOUSEMIX_BACKUP_TRANSFER_BUDGET_BYTES)});
            previous=result.backupId;
            checked=Date.now();
          }
          return {completedAt:Date.now()};
        }finally{key.fill(0);}
      }}));
  }
  stops.push(startDailyBackup({
    interval,
    onError,
    onVerified,
    async run() {
      if (!env.LOCALAPPDATA || !/^[a-f0-9]{64}$/i.test(env.HOUSEMIX_BACKUP_KEY ?? "") ||
          !/^[1-9]\d{0,11}$/.test(env.HOUSEMIX_DB_BACKUP_MAX_BYTES ?? "")) throw new Error("invalid_backup_configuration");
      const directory = join(env.LOCALAPPDATA, "NexoHub", "StationDatabaseBackup");
      const tenantId = env.HOUSEMIX_BACKUP_TENANT_ID;
      const key = Buffer.from(env.HOUSEMIX_BACKUP_KEY, "hex");
      const maxBytes = Number(env.HOUSEMIX_DB_BACKUP_MAX_BYTES);
      try {
        return await runBackupCycle({
          directory, tenantId, key, maxBytes,intervalMs:interval,
          guardRecovery: db && (recover => db.begin(async tx => {
            await tx`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId}::text, 84027))`;
            recover();
          })),
          backup: backupId => backupStationDatabase({ databaseUrl, directory, key, tenantId, backupId, maxBytes,
            pgDumpExecutable: env.HOUSEMIX_PG_DUMP || "pg_dump" }),
          verify: (path, backupId) => verifyDatabaseBackup({ path, backupId, tenantId, key, maxBytes }),
          completeFiles: async backupId => {
            if (!env.ProgramFiles || !stationSlug) return;
            const slug = await stationSlug(tenantId);
            if (!slug) throw new Error("backup_station_unavailable");
            const archive=await backupStationFiles({
              mediaDirectory: join(env.ProgramFiles, "House Mix Desktop", "arquivos_locais"),
              slug, directory, key, tenantId, backupId, maxBytes,
            });
            if(mirrors&&!archive)throw Error("missing_media_archive");
          },
        });
      } finally {
        key.fill(0);
      }
    },
  }));
  return ()=>stops.forEach(stop=>stop());
}
