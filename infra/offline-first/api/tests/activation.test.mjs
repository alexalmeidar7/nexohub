import {activate} from "../activate-station.mjs";
import {cloudReader} from "../activation-cloud.mjs";
import {randomUUID,randomBytes} from "node:crypto";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawn} from "node:child_process";
import {setTimeout as delay} from "node:timers/promises";
import {createLocalProgramApi} from "../../../../desktop/local-program-api.cjs";
import postgres from "postgres";
import assert from "node:assert/strict";
const url=new URL(process.env.DATABASE_URL);
assert.equal(url.hostname,"127.0.0.1");assert.equal(url.pathname,"/housemix_test");
const db=postgres(url.href,{max:1});
try{
 const owner=randomUUID(),deviceId=randomUUID(),station=randomUUID(),name="Isolated",origin="https://lab.supabase.co";
 const input={owner,deviceId,station,label:"lab",origin,apiKey:"sb_publishable_example",deviceKey:randomBytes(32).toString("base64url"),
  accessToken:"a."+Buffer.from(JSON.stringify({sub:owner,role:"authenticated",iss:origin+"/auth/v1",exp:2000000000})).toString("base64url")+".b",
  action:"import",password:randomBytes(20).toString("hex"),media:await mkdtemp(join(tmpdir(),"hmd-test-"))};
 const [tenant]=await db`INSERT INTO tenants(slug,display_name,status) VALUES('radio-test-103',${name},'active') RETURNING id`;
 const data={housemix_station_primary:[{device_id:deviceId}],empresa_config:[{id:station,user_id:owner,nome:name,ativo:true}],
 user_settings:[{user_id:owner,infomusic_excecoes:null,music_source_mode:null,music_xml_url:null}],
 programas:[{id:randomUUID(),user_id:owner,nome:"Programa",ativo:true,selo:"data:image/png;base64,YQ==",variavel:false,dias_semana:["Segunda"],estudio:"FM",horario_inicio:"08:00",horario_fim:"09:00",apresentadores_ids:[],created_at:"2026-01-01T00:00:00Z"}]};
 const request=async(url,options)=>{
   assert.equal(options.method,"GET");
   if(url.pathname==="/auth/v1/user")return Response.json({id:owner,email:"operator@example.invalid",email_confirmed_at:"ok"});
   const rows=data[url.pathname.split("/").pop()]??[];
   return Response.json(rows,{headers:{"content-range":"0-0/"+rows.length}});
 };
 const run=()=>activate(db,input,()=>{},cloudReader({...input,request}));
 const schedule=data.programas;
 data.programas=[];
 await assert.rejects(run,/programs/);
 data.programas=schedule;
 data.programas[0].ativo=false;
 await assert.rejects(run,/programs/);
 data.programas[0].ativo=true;
 assert.equal((await db`SELECT * FROM housemix_local_authority WHERE tenant_id=${tenant.id}`).length,0);
 data.housemix_station_primary[0].device_id=randomUUID();
 await assert.rejects(run,/principal/);data.housemix_station_primary[0].device_id=deviceId;
 assert.equal((await db`SELECT * FROM tenant_memberships WHERE tenant_id=${tenant.id}`).length,0);
 // A presenter deleted at the station does not stop the copy (Interativa, 27/12/2026).
 data.programas[0].apresentadores_ids=[randomUUID()];
 const result=await run();assert.equal(result.files,1);input.action="activate";input.fingerprint=result.fingerprint;
 const pass=input.password;input.password=randomBytes(20).toString("hex");
 await assert.rejects(run,/password/);input.password=pass;
 data.empresa_config[0].logo="changed";await assert.rejects(run,/changed/);delete data.empresa_config[0].logo;
 assert.equal((await db`SELECT * FROM housemix_local_authority WHERE tenant_id=${tenant.id}`).length,0);
 await run();await run();
 input.receipt={...result,owner,station,deviceId};
 input.action="import";
 const resumed=await run();
 assert.equal(resumed.recovered,true);
 input.action="activate";
 assert.equal((await run()).recovered,true);
 input.receipt.deviceId=randomUUID();await assert.rejects(run,/authority/);input.receipt.deviceId=deviceId;
 input.password=randomBytes(20).toString("hex");await assert.rejects(run,/password/);input.password=pass;
 input.receipt.archiveId="../other";await assert.rejects(run,/archive/);input.receipt.archiveId=result.archiveId;
 input.receipt.fingerprint="invalid";await assert.rejects(run,/changed/);input.receipt.fingerprint=result.fingerprint;
 console.log("PASS interrupted profile recovery, invalid device, password, archive and fingerprint");
 assert.equal((await db`SELECT * FROM housemix_local_authority WHERE tenant_id=${tenant.id} AND plan='A'`).length,1);
 console.log("PASS owner, primary, import, rollback, changed source, confirmation and recovery");
 if(process.env.HOUSEMIX_ACTIVATION_API_FIXTURE==="yes"){
   const endpoint="http://127.0.0.1:8080";
   for(let n=0;n<2;n++){
     const child=spawn(process.execPath,["--require","./tmp/offline-loopback.cjs","tmp/hmd103/runtime/api/server.mjs"],{
       env:{...process.env,HOUSEMIX_API_HOST:"127.0.0.1",HOUSEMIX_API_PORT:"8080",HOUSEMIX_ENABLE_LOCAL_PROGRAMS:"true",HOUSEMIX_ENABLE_LOCAL_MUSIC:"true"},
       windowsHide:true,stdio:"inherit"});
     try{
       let ready=false;
       for(let i=0;i<100&&!ready;i++){
         if(child.exitCode!==null)throw Error("api_start_failed");
         try{const r=await fetch(endpoint+"/health");ready=r.ok&&r.headers.get("X-HouseMix-Local-Process")===String(child.pid)}catch{}
         if(!ready)await delay(200);
       }
       assert(ready);
       const client=createLocalProgramApi({HOUSEMIX_PROGRAMS_API_URL:endpoint,HOUSEMIX_ENABLE_LOCAL_PROGRAMS:"true",
         HOUSEMIX_PROGRAMS_DEVICE_KEY:input.deviceKey,HOUSEMIX_PROGRAMS_OWNER_ID:result.tenant});
       const logged=await client.session({email:"operator@example.invalid",password:pass});
       assert.equal(logged.deviceRole,"primary_server");
       const verified=await client.binding(logged.token);
       assert.equal(verified.slug,result.slug);assert.equal(verified.sourceOwner,owner);
       // The station name lets the HMD find the XML folders the station already uses online.
       assert.equal(typeof verified.name,"string");assert.ok(verified.name.trim());
       await client.logout(logged.token);
       console.log("PASS packaged API, isolated device and local login",n);
     }finally{if(child.exitCode===null){const closed=new Promise(r=>child.once("exit",r));child.kill();await closed}}
   }
 }
}finally{await db.end()}
