// A new station (Brahma FM case): programs registered, no user_settings row, no music, no commercial.
// Real PostgreSQL (disposable test database), fake cloud with fake data only; the cloud only receives GETs.
import {activate} from "../activate-station.mjs";
import {cloudReader} from "../activation-cloud.mjs";
import {randomUUID,randomBytes} from "node:crypto";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import postgres from "postgres";
import assert from "node:assert/strict";
const url=new URL(process.env.DATABASE_URL);
assert.equal(url.hostname,"127.0.0.1");assert.equal(url.pathname,"/housemix_test");
const db=postgres(url.href,{max:1});
try{
  const owner=randomUUID(),deviceId=randomUUID(),station=randomUUID(),name="Radio Nova Teste",origin="https://lab.supabase.co";
  const input={owner,deviceId,station,label:"lab",origin,apiKey:"sb_publishable_example",deviceKey:randomBytes(32).toString("base64url"),
    accessToken:"a."+Buffer.from(JSON.stringify({sub:owner,role:"authenticated",iss:origin+"/auth/v1",exp:2000000000})).toString("base64url")+".b",
    action:"import",password:randomBytes(20).toString("hex"),media:await mkdtemp(join(tmpdir(),"hmd-test-"))};
  const [tenant]=await db`INSERT INTO tenants(slug,display_name,status) VALUES('radio-nova-teste',${name},'active') RETURNING id`;
  const program=(n,start)=>({id:randomUUID(),user_id:owner,nome:"Programa "+n,ativo:true,variavel:false,dias_semana:["Segunda","Terça"],
    estudio:"FM",horario_inicio:start,horario_fim:start.replace(/^(\d\d)/,h=>String(+h+1).padStart(2,"0")),apresentadores_ids:[],created_at:"2026-01-01T00:00:00Z"});
  const data={housemix_station_primary:[{device_id:deviceId}],empresa_config:[{id:station,user_id:owner,nome:name,ativo:true}],
    user_settings:[],programas:[program(1,"08:00"),program(2,"10:00")]};
  let fail=null;const writes=[];
  const request=async(url,options)=>{
    if(options.method!=="GET"){writes.push(url.pathname);throw Error("write");}
    if(url.pathname==="/auth/v1/user")return Response.json({id:owner,email:"operator@example.invalid",email_confirmed_at:"ok"});
    const table=url.pathname.split("/").pop();
    if(fail?.table===table)return fail.response();
    const rows=data[table]??[];
    return Response.json(rows,{headers:{"content-range":(rows.length?"0-"+(rows.length-1):"*")+"/"+rows.length}});
  };
  const run=()=>activate(db,input,()=>{},cloudReader({...input,request}));
  // The settings read fails, or comes back incomplete: still refused, nothing copied.
  fail={table:"user_settings",response:()=>new Response("down",{status:503})};
  await assert.rejects(run,/source/);
  fail={table:"user_settings",response:()=>Response.json([],{headers:{"content-range":"*/1"}})};
  await assert.rejects(run,/count/);
  fail=null;
  assert.equal((await db`SELECT * FROM tenant_memberships WHERE tenant_id=${tenant.id}`).length,0);
  // No active program: the station has no schedule yet.
  const schedule=data.programas;data.programas=schedule.map(p=>({...p,ativo:false}));
  await assert.rejects(run,/programs/);data.programas=schedule;
  console.log("PASS failed/partial settings read and no schedule are refused");
  // Successful read with no settings row: copy with the defaults, locally only.
  const result=await run();
  assert.equal(result.files,0);
  input.action="activate";input.fingerprint=result.fingerprint;
  await run();
  const t=tenant.id;
  const [counts]=await db`SELECT (SELECT count(*) FROM housemix_imported_program_sources WHERE tenant_id=${t})::int AS programs,
    (SELECT count(*) FROM housemix_music_source_rows WHERE tenant_id=${t})::int AS music,
    (SELECT count(*) FROM housemix_local_authority WHERE tenant_id=${t} AND plan='A')::int AS authority`;
  assert.deepEqual(counts,{programs:2,music:1,authority:1});
  const [settings]=await db`SELECT record FROM housemix_music_source_rows WHERE tenant_id=${t} AND kind='settings'`;
  assert.deepEqual(settings.record,{user_id:owner,infomusic_excecoes:"",music_source_mode:"online",music_xml_url:""});
  assert.deepEqual(writes,[],"nothing is ever written to the cloud");
  console.log("PASS new station copied: 2 programs, default settings only locally, no music, no commercial, no cloud write");
}finally{await db.end()}
