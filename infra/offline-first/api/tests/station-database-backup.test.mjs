import {execFileSync} from "node:child_process";
const workers=process.env.HOUSEMIX_TEST_WORKERS;
function runWorker(name,data){
  const result=execFileSync(process.execPath,[join(workers,name+".mjs")],{input:JSON.stringify(data),timeout:30000,windowsHide:true,encoding:"utf8"});
  return JSON.parse(result.trim());
}
import {advanceHandoff} from "../automatic-handoff.mjs";
import {restoreReceivedPoint} from "../restore-received-point.mjs";
// CI-only disposable databases. This is not a production restore command.
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash, generateKeyPairSync } from "node:crypto";
import { restoreStationDatabase, stagingRestoreConnection } from "../station-database-restore.mjs";
import { mkdtemp, readFile, rm,writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { backupStationDatabase, stationBackupConnection } from "../station-database-backup.mjs";
import {freezeStation,readyStation,activateStation,syncReserveAds,syncReserveInteractivity} from "../station-authority.mjs";
import {planAuthorityTransfer} from "../authority-control.mjs";
import { verifyDatabaseBackup } from "../database-backup.mjs";
import {mkdir} from "node:fs/promises";
import {runBackupCycle,mirrorStationPoint} from "../backup-cycle.mjs";
import {backupStationFiles} from "../station-file-backup.mjs";
import {capturePoint,pullPoints} from "../nexo-stream.mjs";
import {evidencePublisher,evidenceMonitor} from "../nexo-evidence.mjs";
import {EventEmitter} from "node:events";
import { runScheduledAdsReplay,runScheduledInteractivityReplay } from "../scheduled-backup.mjs";

const origin = new URL(process.env.DATABASE_URL);
if (origin.pathname !== "/housemix_test" || !["localhost", "127.0.0.1"].includes(origin.hostname)) throw new Error("Requires disposable housemix_test");
origin.hostname = "127.0.0.1";
const root = postgres(origin.href, { max: 1 });
const source = new URL(origin), restore = new URL(origin);
const reserveC = new URL(origin);
const returnA = new URL(origin);
source.pathname = "/housemix_test_backup_source";
restore.pathname = "/housemix_restore_" + randomUUID().replaceAll("-", "");
reserveC.pathname = "/housemix_restore_" + randomUUID().replaceAll("-", "");
returnA.pathname = "/housemix_restore_" + randomUUID().replaceAll("-", "");
const directory = await mkdtemp(join(tmpdir(), "housemix-pgdump-ci-"));
const key = randomBytes(32), tenantId = randomUUID(), backupId = randomUUID();
const staging=new URL(origin);
staging.pathname="/housemix_restore_"+randomUUID().replaceAll("-","");
let db, restored, emergency, reconciledA, stage;
try {
  assert.throws(() => stationBackupConnection("postgres://test:secret@example.invalid/housemix_local"), /invalid_station_backup_database/);
  assert.throws(() => stationBackupConnection(origin.href), /invalid_station_backup_database/);
  await root.unsafe("CREATE DATABASE housemix_test_backup_source");
  await root.unsafe("CREATE DATABASE " + restore.pathname.slice(1));
  await root.unsafe("CREATE DATABASE "+staging.pathname.slice(1));
  stage=postgres(staging.href,{max:1});
  db = postgres(source.href, { max: 1 });
  restored = postgres(restore.href, { max: 1 });
  for (const migration of ["001_local_control_plane", "002_one_time_device_enrollment", "003_local_operator_auth", "004_local_programs", "005_local_station_import", "006_local_station_media", "007_local_music", "008_local_music_import", "009_local_music_catalog", "010_local_music_blocked", "011_local_authority_fence", "012_local_scripts", "013_local_commercial", "014_local_interactivity", "017_local_listener_votes", "018_local_ad_campaigns", "019_local_ads_reporting", "029_local_interaction_schedule", "030_local_interaction_media", "031_listener_vote_changes", "032_station_access", "033_authority_takeover", "034_authority_row_journal"]) {
    await stage.unsafe(await readFile(`infra/offline-first/schema/${migration}.sql`, "utf8"));
    await db.unsafe(await readFile(`infra/offline-first/schema/${migration}.sql`, "utf8"));
  }
  const program = randomUUID(), device = randomUUID(), operation = randomUUID();
  const data = { nome: "Synthetic station", ativo: false, deleted_at: "2026-12-09T00:00:00Z" };
  await db`INSERT INTO tenants (id, slug, display_name) VALUES (${tenantId}, 'synthetic-backup', 'Synthetic backup')`;
  await db`INSERT INTO local_devices (id, tenant_id, label, device_role, device_key_hash, status) VALUES (${device}, ${tenantId}, 'Test', 'primary_server', ${randomBytes(32)}, 'active')`;
  await db`INSERT INTO housemix_local_programs (tenant_id,id,version,data) VALUES (${tenantId},${program},1,${db.json(data)})`;
  await db`INSERT INTO housemix_program_events (tenant_id,sequence,program_id,device_id,operator_subject,operation_id,version,data) VALUES (${tenantId},1,${program},${device},'synthetic',${operation},1,${db.json(data)})`;
  const media = randomBytes(256), sha = createHash("sha256").update(media).digest("hex");
  await db`INSERT INTO housemix_access_log(tenant_id,revision,digest,event_kind) VALUES(${tenantId},1,${sha},'license')`;
  await db`INSERT INTO housemix_access_policy(tenant_id,user_subject,modules,enabled,revision) VALUES(${tenantId},'',ARRAY['music'],true,1)`;
  await db`INSERT INTO housemix_station_imports (tenant_id,source_station_id,source_owner_id,source_digest) VALUES (${tenantId},${randomUUID()},${randomUUID()},${sha})`;
  await db`INSERT INTO housemix_station_media (tenant_id,sha256,mime,content) VALUES (${tenantId},${sha},'image/png',${media})`;
  const campaign=randomUUID(), importedEvent=randomUUID(), liveEvent=randomUUID();
  await db`INSERT INTO housemix_commercial_records(tenant_id,domain,id,version,inactive,data)
    VALUES(${tenantId},'campaigns',${campaign},1,false,${db.json({name:"Synthetic campaign"})})`;
  await db`INSERT INTO housemix_ads_report_sources(tenant_id) VALUES (${tenantId})`;
  await db`INSERT INTO housemix_ads_report_events(tenant_id,id,campaign_id,event_type,source_record) VALUES
    (${tenantId},${importedEvent},${campaign},'impression',${db.json({id:importedEvent,device:"fixture"})}),
    (${tenantId},${liveEvent},${campaign},'qr_open',${db.json({source:"player",placement:"home_banner",bucket:10})})`;
  const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519'),admin=generateKeyPairSync('ed25519');
  await db`INSERT INTO housemix_local_authority(tenant_id,plan,epoch) VALUES(${tenantId},'A',1)`;
  const poll=randomUUID(),listener=randomUUID(),voteOperation=randomUUID();
  await db`INSERT INTO local_operator_accounts(tenant_id,user_subject,email,password_verifier,role)
    VALUES(${tenantId},'synthetic','fixture@example.invalid','fixture','owner')`;
  const pollDraft={kind:"poll",state:"draft",title:"Fixture poll",choices:["A","B"],answer:null};
  await db`INSERT INTO housemix_interaction_activities(tenant_id,id,version,kind,state,title,choices)
    VALUES(${tenantId},${poll},1,'poll','draft',${pollDraft.title},${db.json(pollDraft.choices)})`;
  await db`INSERT INTO housemix_interaction_changes(tenant_id,sequence,operation_id,operation_kind,object_id,operator_subject,request,result)
    VALUES(${tenantId},1,${randomUUID()},'activity',${poll},'synthetic',${db.json(pollDraft)},${db.json({id:poll,version:1,state:"draft"})})`;
  const opts = { databaseUrl: source.href, directory, key, tenantId, backupId, maxBytes: 16 * 1024 * 1024,
    pgDumpExecutable: process.env.HOUSEMIX_PG_DUMP || "pg_dump" };
  await assert.rejects(backupStationDatabase({ ...opts, tenantId: randomUUID() }), /station_backup_requires_one_tenant/);
  const result = await backupStationDatabase(opts);
  const verified = await verifyDatabaseBackup({ ...opts, path: result.path });
  assert.equal(verified.sha256, result.sha256);
  const mediaDirectory=join(directory,"media"),slug="station-r3";
  await mkdir(join(mediaDirectory,slug),{recursive:true});
  await writeFile(join(mediaDirectory,slug,"station.xml"),"<station/>");
  const sourceDir=join(directory,"outbox"),receiver=join(directory,"central");
  const proofKeys=generateKeyPairSync("ed25519"),proofFile=join(directory,"proof.pem"),keyFile=join(directory,"stream.key");
  await writeFile(proofFile,proofKeys.privateKey.export({format:"pem",type:"pkcs8"}));
  await writeFile(keyFile,key.toString("hex"));
  const publisher=evidencePublisher(db,{NEXO_BACKUP_EVIDENCE_DIR:directory,HOUSEMIX_AUTHORITY_PLAN:"A",
    NEXO_BACKUP_SIGNING_KEY_FILE:proofFile,NEXO_BACKUP_STREAM_KEY_FILE:keyFile,NEXO_BACKUP_SLUG:"synthetic-backup"});
  await publisher.publish();
  const proofPath=join(directory,"A.json");
  const identity=JSON.parse(await readFile(proofPath,"utf8")).data;
  assert.equal(identity.tenantId,tenantId);
  const monitor=evidenceMonitor({...identity,keys:{A:proofKeys.publicKey},nexo:{keyFile,evidence:{A:proofPath}},
    current:{plan:"A",epoch:"1"}},f=>readFile(f,"utf8"));
  try{
    await monitor.refresh();
    assert.ok(monitor.matches("fixture@example.invalid"));
    assert.equal(monitor.serving().state,"unknown");
    for(const statusCode of [403,200]){
      const response=Object.assign(new EventEmitter(),{statusCode});
      publisher.observe({device:{tenant_id:tenantId,device_role:"primary_server"},path:"/v1/programs",operatorVerified:true},response);
      response.emit("finish");await publisher.publish();await monitor.refresh();
      assert.equal(monitor.serving().state,statusCode===200?"observed":"unknown");
    }
    assert.equal(monitor.serving(Date.now()+40000).state,"unknown");
    console.log("PASS: owner email from PostgreSQL, signed successful requests and expiry");
  }finally{monitor.close();}
  await mkdir(join(mediaDirectory,"synthetic-backup"));
  const news=join(mediaDirectory,"synthetic-backup","news.xml");
  await writeFile(news,"<news/>");
  const capture=()=>capturePoint({db,root:sourceDir,tenant:tenantId,key,media:mediaDirectory,slug:"synthetic-backup"});
  const pull=()=>pullPoints({source:sourceDir,root:receiver,tenant:tenantId,key,budget:128*1024*1024});
  assert.equal((await capture()).cursor,1);
  assert.equal((await pull()).cursor,1);
  assert.equal((await capture()).cursor,1);
  assert.equal((await pull()).writtenBytes,0);
  await writeFile(news,"<news>two</news>");
  assert.equal((await capture()).cursor,2);
  await writeFile(news,"<news>three</news>");
  const newest=await capture();
  assert.equal(newest.cursor,3);
  assert.equal((await pull()).cursor,3);
  const recover={root:receiver,tenant:tenantId,key,expected:newest,staging:staging.href,target:"B",mediaParent:directory};
  await assert.rejects(restoreReceivedPoint({...recover,expected:{...newest,cursor:1}}),/unexpected_point/);
  await assert.rejects(restoreReceivedPoint({...recover,staging:source.href}),/invalid_staging/);
  await assert.rejects(restoreReceivedPoint({...recover,mediaParent:news}),e=>["ENOTDIR","ENOENT","EACCES","EINVAL"].includes(e.code));
  const [empty]=await stage`SELECT count(*)::int AS n FROM tenants`;
  assert.equal(empty.n,0);
  console.log("PASS failed media publication rolls back all staging rows");
  const staged=workers?runWorker("restore-received-point",{...recover,key:undefined,keyFile}):await restoreReceivedPoint(recover);
  assert.equal(await readFile(join(staged.media,"news.xml"),"utf8"),"<news>three</news>");
  const [locked]=await stage`SELECT frozen,target_plan FROM housemix_local_authority`;
  assert.equal(locked.frozen,true);assert.equal(locked.target_plan,"B");
  await assert.rejects(restoreReceivedPoint(recover),/staging_not_empty/);
  console.log("PASS transactional point recovery, verified media, stale checkpoint rejection, frozen staging");
  console.log("PASS: encrypted full public schema and incremental media catch-up");
  const pair={...opts,directory:join(directory,"A"),transferBudget:opts.maxBytes*2};
  const point=await runBackupCycle({...pair,
    backup:id=>backupStationDatabase({...pair,backupId:id}),
    verify:(path,id)=>verifyDatabaseBackup({...pair,path,backupId:id}),
    completeFiles:id=>backupStationFiles({...pair,mediaDirectory,slug,backupId:id})});
  for(const plan of ["B","C"]){
    const standbyDirectory=join(directory,plan);
    await mkdir(standbyDirectory);
    const replica=await mirrorStationPoint({...pair,standbyDirectory});
    assert.equal(replica.backupId,point.backupId);
    assert.ok(replica.copiedBytes>0);
    assert.equal((await mirrorStationPoint({...pair,standbyDirectory})).copiedBytes,0);
  }
  const mirrorPath=join(directory,"B",tenantId,point.backupId+".pgdump.gcm");
  const mirrorReceipt=await verifyDatabaseBackup({...opts,path:mirrorPath,backupId:point.backupId});
  console.log("PASS: PostgreSQL and media mirrored to B and C with zero bytes on retry");
  assert.throws(()=>stagingRestoreConnection(source.href),/invalid_staging_restore_database/);
  const restoreOpts={databaseUrl:restore.href,path:result.path,key,receipt:verified,maxBytes:opts.maxBytes,pgRestoreExecutable:process.env.HOUSEMIX_PG_RESTORE||"pg_restore"};
  await assert.rejects(restoreStationDatabase({...restoreOpts,receipt:{...verified,sha256:"0".repeat(64)}}),/restore_receipt_mismatch/);
  const recovered=await restoreStationDatabase({...restoreOpts,path:mirrorPath,receipt:mirrorReceipt});
  assert.equal(recovered.verified,true);assert.equal(recovered.promoted,false);
  await assert.rejects(restoreStationDatabase(restoreOpts),/restore_target_not_empty/);
  for (const table of ["tenants", "local_devices", "housemix_local_programs", "housemix_program_events", "housemix_station_imports", "housemix_station_media", "housemix_ads_report_sources", "housemix_ads_report_events"]) {
    assert.deepEqual(await restored.unsafe(`SELECT * FROM ${table}`), await db.unsafe(`SELECT * FROM ${table}`), `restored ${table}`);
  }
  const [ads]=await restored`SELECT count(*)::int AS total FROM housemix_ads_report_events e
    JOIN housemix_commercial_records c ON c.tenant_id=e.tenant_id AND c.domain='campaigns' AND c.id=e.campaign_id
    WHERE e.tenant_id=${tenantId} AND c.id=${campaign}`;
  assert.equal(ads.total,2);
  let incremental=randomUUID();
  while([importedEvent,liveEvent].some(id=>id.slice(0,2)===incremental.slice(0,2)))incremental=randomUUID();
  await db`INSERT INTO housemix_ads_report_events(tenant_id,id,campaign_id,event_type,source_record)
    VALUES (${tenantId},${incremental},${campaign},'impression',${db.json({source:"player",placement:"home_banner",bucket:11})})`;
  await db`UPDATE housemix_interaction_activities SET version=2,state='open' WHERE tenant_id=${tenantId} AND id=${poll}`;
  await db`INSERT INTO housemix_interaction_changes(tenant_id,sequence,operation_id,operation_kind,object_id,operator_subject,request,result)
    VALUES(${tenantId},2,${randomUUID()},'activity',${poll},'synthetic',${db.json({...pollDraft,state:"open"})},${db.json({id:poll,version:2,state:"open"})}),
      (${tenantId},3,${randomUUID()},'vote',${poll},NULL,'{}',${db.json({id:poll,choice:1})})`;
  await db`INSERT INTO housemix_listener_credentials(tenant_id,listener_id,credential_hash,expires_at)
    VALUES(${tenantId},${listener},${randomBytes(32)},now()+interval '1 day')`;
  await db`INSERT INTO housemix_listener_votes(tenant_id,activity_id,listener_id,operation_id,choice)
    VALUES(${tenantId},${poll},${listener},${voteOperation},1)`;
  const freeze=await freezeStation(db,{tenantId,plan:'A',target:'B',nodeKey:a.privateKey});
  await freezeStation(restored,{tenantId,plan:'A',target:'B',nodeKey:a.privateKey});
  const sync={tenantId,plan:'B',databaseName:restore.pathname.slice(1),freeze,sourceKey:a.publicKey};
  const freezeFile=join(directory,"frozen.json"),publicKeyFile=join(directory,"source.pem");
  await writeFile(freezeFile,JSON.stringify(freeze),{flag:"wx"});
  await writeFile(publicKeyFile,a.publicKey.export({format:"pem",type:"spki"}),{flag:"wx"});
  const delta=await runScheduledAdsReplay({HOUSEMIX_AUTHORITY_ADS_SOURCE_URL:source.href,
    HOUSEMIX_AUTHORITY_ADS_STAGING_URL:restore.href,HOUSEMIX_AUTHORITY_TENANT_ID:tenantId,
    HOUSEMIX_AUTHORITY_PLAN:"B",HOUSEMIX_AUTHORITY_FREEZE_FILE:freezeFile,HOUSEMIX_AUTHORITY_SOURCE_PUBLIC_KEY_FILE:publicKeyFile});
  assert.equal(delta.copiedEvents,1);
  assert.equal(delta.transferredEvents,1);
  const retry=await syncReserveAds(db,restored,sync);
  assert.equal(retry.copiedEvents,0);
  assert.equal(retry.transferredEvents,0);
  assert.equal(retry.totalEvents,3);
  const interaction=await runScheduledInteractivityReplay({
    HOUSEMIX_AUTHORITY_INTERACTIVITY_SOURCE_URL:source.href,HOUSEMIX_AUTHORITY_INTERACTIVITY_STAGING_URL:restore.href,
    HOUSEMIX_AUTHORITY_TENANT_ID:tenantId,HOUSEMIX_AUTHORITY_PLAN:"B",
    HOUSEMIX_AUTHORITY_FREEZE_FILE:freezeFile,HOUSEMIX_AUTHORITY_SOURCE_PUBLIC_KEY_FILE:publicKeyFile,
  });
  assert.deepEqual(interaction.tables.housemix_interaction_activities,{copied:1,total:1});
  assert.deepEqual(interaction.tables.housemix_listener_votes,{copied:1,total:1});
  const replayed=await syncReserveInteractivity(db,restored,sync);
  assert.ok(Object.values(replayed.tables).every(table=>table.copied===0));
  const [preservedVote]=await restored`SELECT operation_id,choice FROM housemix_listener_votes WHERE tenant_id=${tenantId}`;
  assert.deepEqual(preservedVote,{operation_id:voteOperation,choice:1});
  const ready=await readyStation(restored,{tenantId,plan:'B',freeze,sourceKey:a.publicKey,nodeKey:b.privateKey});
  const {grant}=planAuthorityTransfer({current:{tenantId,plan:'A',epoch:'1'},freeze,ready,sourceKey:a.publicKey,targetKey:b.publicKey,adminKey:admin.privateKey});
  const c=generateKeyPairSync("ed25519");
  const nodes={A:a.publicKey,B:b.publicKey,C:c.publicKey};
  const state={current:{tenantId,plan:"A",epoch:"1"},history:[]};
  async function handoff(targetDb,plan,nodeKey,freeze,ready,grant){
    const stateDirectory=await mkdtemp(join(directory,"gateway-")),proofDirectory=join(directory,"proofs");
    await mkdir(proofDirectory,{recursive:true});
    const options={tenantId,slug:"synthetic-backup",plan,nodeKey,nodes,adminKey:admin.publicKey,stateDirectory,proofDirectory};
    const epoch=state.current.epoch,base=join(proofDirectory,tenantId+"."+epoch);
    const path=join(stateDirectory,tenantId+".authority.json");
    await writeFile(path,JSON.stringify(state),{flag:"wx"});
    await writeFile(base+".freeze.json",JSON.stringify(freeze),{flag:"wx"});
    if(plan==="C"){
      await assert.rejects(advanceHandoff(targetDb,options),/invalid_target/);
      options.enableC=true;
    }
    assert.equal((await advanceHandoff(targetDb,options)).state,"awaiting_grant");
    assert.equal((await advanceHandoff(targetDb,options)).state,"awaiting_grant");
    const request=JSON.parse(await readFile(base+".request.json","utf8"));
    assert.deepEqual(request.ready,ready);
    state.history.push({freeze,ready,grant});
    state.current={tenantId,plan,epoch:String(+epoch+1)};
    const nextDir=await mkdtemp(join(directory,"granted-"));
    await writeFile(join(nextDir,tenantId+".authority.json"),JSON.stringify(state),{flag:"wx"});
    options.stateDirectory=nextDir;
    if(workers){
      async function pem(name,key,type){
        const path=join(nextDir,name+".pem");
        await writeFile(path,key.export({format:"pem",type}),{mode:0o600,flag:"wx"});
        return path;
      }
      const publicKeys={};
      for(const id of Object.keys(nodes))publicKeys[id]=await pem(id,nodes[id],"spki");
      const result=runWorker("automatic-handoff",{tenantId,slug:options.slug,plan,proofDirectory,stateDirectory:nextDir,
        staging:({B:restore,C:reserveC,A:returnA})[plan].href,enableC:options.enableC,publicKeys,
        nodeKeyFile:await pem("node",nodeKey,"pkcs8"),adminPublicKeyFile:await pem("admin",admin.publicKey,"spki")});
      assert.equal(result.state,"active");
      console.log("PASS compiled worker "+plan);
    }else assert.equal((await advanceHandoff(targetDb,options)).state,"active");
    assert.equal((await advanceHandoff(targetDb,options)).epoch,state.current.epoch);
    console.log("PASS automatic signed handoff and idempotent restart to "+plan);
  }
  await handoff(restored,"B",b.privateKey,freeze,ready,grant);
  await assert.rejects(db`UPDATE housemix_local_programs SET version=2 WHERE tenant_id=${tenantId}`,/station_authority_frozen/);
  await restored`UPDATE housemix_local_programs SET version=2 WHERE tenant_id=${tenantId}`;
  // Clone the disposable B snapshot before its next write, then catch C up
  // through the same signed fence used for the first transfer.
  await restored.end({timeout:5});
  await root.unsafe("CREATE DATABASE "+reserveC.pathname.slice(1)+" TEMPLATE "+restore.pathname.slice(1));
  restored=postgres(restore.href,{max:1});
  emergency=postgres(reserveC.href,{max:1});
  await restored`UPDATE housemix_interaction_activities SET version=3,state='closed' WHERE tenant_id=${tenantId} AND id=${poll}`;
  await restored`INSERT INTO housemix_interaction_changes(tenant_id,sequence,operation_id,operation_kind,object_id,operator_subject,request,result)
    VALUES(${tenantId},4,${randomUUID()},'activity',${poll},'synthetic',${restored.json({...pollDraft,state:"closed"})},
      ${restored.json({id:poll,version:3,state:"closed"})})`;

  const freezeB=await freezeStation(restored,{tenantId,plan:'B',target:'C',nodeKey:b.privateKey});
  await freezeStation(emergency,{tenantId,plan:'B',target:'C',nodeKey:b.privateKey});
  const contextC={tenantId,plan:'C',databaseName:reserveC.pathname.slice(1),freeze:freezeB,sourceKey:b.publicKey};
  await assert.rejects(readyStation(emergency,{...contextC,nodeKey:c.privateKey}),/authority_restore_mismatch/);
  await syncReserveInteractivity(restored,emergency,contextC);
  const readyC=await readyStation(emergency,{...contextC,nodeKey:c.privateKey});
  const grantC=planAuthorityTransfer({current:{tenantId,plan:'B',epoch:'2'},freeze:freezeB,ready:readyC,
    sourceKey:b.publicKey,targetKey:c.publicKey,adminKey:admin.privateKey}).grant;
  await handoff(emergency,"C",c.privateKey,freezeB,readyC,grantC);
  await assert.rejects(restored`UPDATE housemix_interaction_activities SET title='stale B' WHERE tenant_id=${tenantId}`,/station_authority_frozen/);
  const [current]=await emergency`SELECT a.plan,a.epoch::text,p.state,p.version FROM housemix_local_authority a
    JOIN housemix_interaction_activities p USING(tenant_id) WHERE a.tenant_id=${tenantId}`;
  assert.deepEqual(current,{plan:"C",epoch:"3",state:"closed",version:3});
  await emergency.end({timeout:5});
  await root.unsafe("CREATE DATABASE "+returnA.pathname.slice(1)+" TEMPLATE "+reserveC.pathname.slice(1));
  emergency=postgres(reserveC.href,{max:1});
  reconciledA=postgres(returnA.href,{max:1});
  const freezeC=await freezeStation(emergency,{tenantId,plan:"C",target:"A",nodeKey:c.privateKey});
  await freezeStation(reconciledA,{tenantId,plan:"C",target:"A",nodeKey:c.privateKey});
  // The original A still carries epoch 1. It must not be used as the target
  // for an epoch 3 transfer, even if the same node key will be reused.
  await assert.rejects(readyStation(db,{tenantId,plan:"A",freeze:freezeC,sourceKey:c.publicKey,nodeKey:a.privateKey}),
    /authority_restore_mismatch/);
  const readyA=await readyStation(reconciledA,{tenantId,plan:"A",freeze:freezeC,sourceKey:c.publicKey,nodeKey:a.privateKey});
  const grantA=planAuthorityTransfer({current:{tenantId,plan:"C",epoch:"3"},freeze:freezeC,ready:readyA,
    sourceKey:c.publicKey,targetKey:a.publicKey,adminKey:admin.privateKey}).grant;
  await handoff(reconciledA,"A",a.privateKey,freezeC,readyA,grantA);
  for(const copy of [restored,emergency,reconciledA]){
    const [policy]=await copy`SELECT digest,modules,enabled FROM housemix_access_policy JOIN housemix_access_log USING(tenant_id,revision)
      WHERE tenant_id=${tenantId} AND user_subject='' AND revision=1`;
    assert.equal(policy.digest,sha);
    assert.equal(policy.enabled,true);
    assert.deepEqual([...policy.modules],["music"]);
  }
  console.log("PASS access cursor and license restored on B, C and return A");
  const [returned]=await reconciledA`SELECT a.plan,a.epoch::text,p.state,v.operation_id FROM housemix_local_authority a
    JOIN housemix_interaction_activities p USING(tenant_id)
    JOIN housemix_listener_votes v ON v.tenant_id=p.tenant_id AND v.activity_id=p.id WHERE a.tenant_id=${tenantId}`;
  assert.deepEqual(returned,{plan:"A",epoch:"4",state:"closed",operation_id:voteOperation});
  await db`INSERT INTO tenants (slug,display_name) VALUES ('second-station','Second synthetic station')`;
  await assert.rejects(backupStationDatabase({ ...opts, backupId: randomUUID() }), /station_backup_requires_one_tenant/);
  console.log("PASS: encrypted backup, ADS and interactivity replay, frozen digest and isolated A/B/C/A promotion");
} finally {
  key.fill(0);
  await Promise.all([db?.end({ timeout: 5 }), restored?.end({ timeout: 5 }), emergency?.end({timeout:5}),
    stage?.end({timeout:5}), reconciledA?.end({timeout:5}), root.end({ timeout: 5 })]);
  await rm(directory, { recursive: true, force: true });
}
