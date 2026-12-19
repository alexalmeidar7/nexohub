import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {frozenDigest,freezeStation,readyStation,activateStation} from '../station-authority.mjs';
import {planAuthorityTransfer} from '../authority-control.mjs';
import {executeSchedule,scheduledActions} from "../vmix-scheduler.mjs";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const url=new URL(process.env.DATABASE_URL);
if(url.pathname!=='/housemix_test'||!['localhost','127.0.0.1'].includes(url.hostname))throw Error('disposable_database_required');
const db=postgres(url.href,{max:3}),tenantId=randomUUID(),id=randomUUID();
const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519'),admin=generateKeyPairSync('ed25519');
try{
 await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenantId},${'fence-'+tenantId},'Synthetic fence')`;
 await db`INSERT INTO housemix_local_authority(tenant_id,plan,epoch) VALUES(${tenantId},'A',1)`;
 await db`INSERT INTO housemix_local_programs(tenant_id,id,version,data) VALUES(${tenantId},${id},1,'{"nome":"Synthetic"}'::jsonb)`;
 const fingerprint=()=>db.begin(tx=>frozenDigest(tx,tenantId));
 const before=await fingerprint();
 await db`INSERT INTO housemix_access_log(tenant_id,revision,digest,event_kind) VALUES(${tenantId},1,${'1'.repeat(64)},'license')`;
 const journal=await fingerprint();
 assert.notEqual(journal,before);
 await db`INSERT INTO housemix_access_policy(tenant_id,user_subject,modules,enabled,revision) VALUES(${tenantId},'',ARRAY['music'],true,1)`;
 assert.notEqual(await fingerprint(),journal);
 console.log('PASS authority digest binds license and access cursor');
 const directory=await mkdtemp(join(tmpdir(),"local-schedule-"));
 const date=new Date("2026-12-18T02:59:00Z");
 const schedule={tenantId,plan:"A",epoch:"1",base:"http://127.0.0.1:8088",studio:"FM",
   programas:[{id,horario_inicio:"23:59:00",dias_semana:["Quinta-feira"]}],
   presets:[{id,programa_id:id,commands:[{fn:"Cut",input:"2"},{fn:"Play",enabled:false}]}],
   buttons:[{id,horario:"23:59",dias_semana:["Quinta"],commands:[{fn:"SetText",value:"A",extraValue:"B"}]},
     {id:randomUUID(),horario:"23:59",estudio:"Podcast",dias_semana:["Quinta"],commands:[{fn:"StartStreaming"}]}]};
 const sent=[];
 const runner={run:async(_,paths)=>{sent.push(...paths);return paths.map(()=>true)}};
 const args={db,schedule,directory,date,runner};
 assert.equal(scheduledActions(schedule,new Date("2026-12-18T03:00:00Z")).size,0);
 await Promise.all([executeSchedule(args),executeSchedule(args)]);
 await executeSchedule(args);
 assert.deepEqual(sent,["/api/?Function=Cut&Input=2","/api/?Function=SetText&Value=A%2CB"]);
 const incomplete={...args,schedule:{...schedule,buttons:[],presets:[{...schedule.presets[0],id:randomUUID()}]},runner:{run:async()=>[]}};
 await assert.rejects(executeSchedule(incomplete),/vmix_action_unconfirmed/);
 await executeSchedule({...incomplete,runner:{run:async()=>assert.fail("duplicate dispatch")}});
 const freeze=await freezeStation(db,{tenantId,plan:'A',target:'B',nodeKey:a.privateKey});
 await assert.rejects(executeSchedule(args),/vmix_authority_unavailable/);
 await assert.rejects(db`UPDATE housemix_local_programs SET version=2 WHERE tenant_id=${tenantId}`,/station_authority_frozen/);
 const ready=await readyStation(db,{tenantId,plan:'B',freeze,sourceKey:a.publicKey,nodeKey:b.privateKey});
 const {grant}=planAuthorityTransfer({current:{tenantId,plan:'A',epoch:'1'},freeze,ready,sourceKey:a.publicKey,targetKey:b.publicKey,adminKey:admin.privateKey});
 await assert.rejects(activateStation(db,{tenantId,plan:'A',grant,ready,adminKey:admin.publicKey,nodePublicKey:a.publicKey}),/proof|conflict/);
 // Same disposable database simulates target after a verified restore. Actual
 // independent-cluster restore is a separate required physical acceptance test.
 await activateStation(db,{tenantId,plan:'B',grant,ready,adminKey:admin.publicKey,nodePublicKey:b.publicKey});
 await assert.rejects(executeSchedule(args),/vmix_authority_unavailable/);
 assert.equal(sent.length,2);
 console.log("PASS: server vMix schedule, Brasilia clock, replay suppression and authority fence");
 await db`UPDATE housemix_local_programs SET version=2 WHERE tenant_id=${tenantId}`;
 await assert.rejects(activateStation(db,{tenantId,plan:'B',grant,ready,adminKey:admin.publicKey,nodePublicKey:b.publicKey}),/mismatch/);
 console.log('PASS: transactional freeze, matching digest, signed transfer and replay rejection');
}finally{await db.end({timeout:5});}
