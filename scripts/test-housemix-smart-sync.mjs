import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { createClient } from "@supabase/supabase-js";
import { createHouseMixRevisionCoordinator } from "../src/lib/housemixRevisionSync.ts";

// This is a disposable local Supabase integration test, NOT a production test.
const api = process.env.HM_TEST_API_URL;
const database = process.env.HM_TEST_DB_URL;
const anon = process.env.HM_TEST_ANON_KEY;
const service = process.env.HM_TEST_SERVICE_KEY;
for (const value of [api,database]) {
  assert.ok(value, "Missing local test endpoint");
  assert.ok(["localhost","127.0.0.1","[::1]"].includes(new URL(value).hostname), "Refusing non-local endpoint");
}
assert.ok(anon && service && process.env.CI === "true", "CI local test keys required");
const db = postgres(database, {max:4,prepare:false});
const create = key => createClient(api,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const admin = create(service);
const a = create(anon), a2 = create(anon), b = create(anon), sub = create(anon), unauth = create(anon);
const clients = [admin,a,a2,b,sub,unauth];
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const eventually = async (fn,label,timeout=15000) => {
  const end=Date.now()+timeout;
  let last;
  while(Date.now()<end) {
    try { if(await fn()) return; } catch(e){last=e;}
    await sleep(100);
  }
  throw new Error(label+(last?": "+last.message:""));
};
const check = (result,label) => { if(result.error) throw new Error(label+": "+result.error.message); return result.data; };
const coordinators=[];
const channels=[];
const revision = async(owner,module) => Number((await db`select revision from public.housemix_sync_revisions where user_id=${owner} and module=${module}`)[0]?.revision || 0);
const subscribe = async(client,owner,onEvent,expectSuccess=true) => {
  const channel=client.channel("housemix-sync:"+owner,{config:{private:true,broadcast:{ack:true}}});
  channels.push([client,channel]);
  const status=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error("Realtime subscribe timeout")),15000);
    channel.on("broadcast",{event:"changed"},onEvent).subscribe(s=>{
      if(["SUBSCRIBED","CHANNEL_ERROR","TIMED_OUT","CLOSED"].includes(s)){clearTimeout(timer);resolve(s);}
    });
  });
  if(expectSuccess) assert.equal(status,"SUBSCRIBED");
  else assert.notEqual(status,"SUBSCRIBED","Unauthorized channel subscription");
  return channel;
};
try {
  // Minimal relation contracts matching the trigger inputs; real Auth, Data API,
  // PostgreSQL and Realtime services are provided by the local Supabase stack.
  await db.unsafe(`
    create table public.test_station_members (user_id uuid primary key, owner_id uuid not null);
    revoke all on public.test_station_members from public,anon,authenticated;
    create function public.current_tenant_user_id() returns uuid language sql stable security definer set search_path=''
    as 'select coalesce((select owner_id from public.test_station_members where user_id=auth.uid()),auth.uid())';
    grant execute on function public.current_tenant_user_id() to authenticated;
    create table public.user_settings (user_id uuid primary key, dashboard_items jsonb not null default '{}', updated_at timestamptz default now());
    ${["roteiros","cenario_estudio_grupos","cenario_estudio_tvs","programas","logos_patrocinadores","promocoes","agenda_eventos","empresa_config","apresentadores","enquetes_agendadas","quiz_agendados","batalhas_agendadas"].map(t=>"create table public."+t+" (id uuid primary key default gen_random_uuid(),user_id uuid not null,content text,updated_at timestamptz default now());").join("\n")}
  `).simple();
  // The review SQL includes BEGIN/COMMIT. Execute it on a dedicated single
  // connection; postgres.js disallows manual transactions on a shared pool.
  // Keep the four-connection pool for the independent concurrency tests.
  const bootstrap = postgres(database, {max:1,prepare:false});
  try {
    await bootstrap.unsafe(await readFile(new URL("../docs/sql/housemix-smart-sync-pilot.review.sql",import.meta.url),"utf8")).simple();
  } finally {
    await bootstrap.end({timeout:5});
  }
  await db`notify pgrst, 'reload schema'`;
  const users=[];
  for(const [i,client] of [a,a2,b,sub].entries()){
    const email="fixture-"+i+"@example.test",password="Local-fixture-only-2026!";
    const user=check(await admin.auth.admin.createUser({email,password,email_confirm:true}),"create local user").user;
    check(await client.auth.signInWithPassword({email,password}),"local login");
    await client.realtime.setAuth();
    users.push(user.id);
  }
  const [owner,operator,other,subuser]=users;
  await db`insert into public.test_station_members(user_id,owner_id) values (${operator},${owner}),(${subuser},${owner})`;
  await db`insert into public.user_settings(user_id,dashboard_items) values (${owner},'{"music_current_title":"Initial"}'),(${other},'{"music_current_title":"Other"}')`;
  const read=async(client,uid)=>check(await client.from("housemix_sync_revisions").select("module,revision").eq("user_id",uid),"revision read");
  await eventually(async()=> (await read(a,owner)).length===1,"Data API ready");
  assert.equal((await read(b,owner)).length,0);
  assert.equal((await read(a,other)).length,0);
  assert.equal((await read(sub,owner)).length,1);
  assert.equal((await read(a2,owner)).length,1);
  const noAuth=await unauth.from("housemix_sync_revisions").select("module,revision");
  assert.ok(noAuth.error || !noAuth.data?.length);
  const deniedWrite=await a.from("housemix_sync_revisions").insert({user_id:owner,module:"script",revision:999});
  assert.ok(deniedWrite.error);
  console.log("PASS: authenticated Data API, tenant isolation, sub-user access and denied client writes");

  const received=[], receivedOther=[], receivedSub=[];
  const applied=new Map(), recovered=new Map();
  let online=true;
  const coordinator=createHouseMixRevisionCoordinator({read:()=>read(a,owner),online:()=>true,criticalIntervalMs:60000,debounceMs:10});
  const offlineCoordinator=createHouseMixRevisionCoordinator({read:()=>read(a2,owner),online:()=>online,criticalIntervalMs:250,debounceMs:10});
  coordinators.push(coordinator,offlineCoordinator);
  coordinator.watch(["music","script","scenes"],async(module,rev)=>{applied.set(module,rev);return true;});
  offlineCoordinator.watch(["music","script","scenes"],async(module,rev)=>{recovered.set(module,rev);return true;});
  const ca=await subscribe(a,owner,event=>{received.push(event.payload);coordinator.wake();});
  await subscribe(b,other,event=>receivedOther.push(event.payload));
  await subscribe(sub,owner,event=>receivedSub.push(event.payload));
  const denied=create(anon); clients.push(denied);
  check(await denied.auth.signInWithPassword({email:"fixture-2@example.test",password:"Local-fixture-only-2026!"}),"other login");
  await denied.realtime.setAuth();
  await subscribe(denied,owner,()=>{},false);
  console.log("PASS: private Realtime topic accepts own station and sub-user, denies other station");

  await eventually(()=>applied.get("music")===1 && recovered.get("music")===1,"initial snapshot");
  await db`update public.user_settings set dashboard_items=jsonb_build_object('music_current_title','Updated') where user_id=${owner}`;
  await eventually(()=>received.some(e=>e.module==="music"&&String(e.revision)==="2")&&receivedSub.some(e=>e.module==="music"&&String(e.revision)==="2")&&applied.get("music")===2,"broadcast and coordinator apply");
  assert.equal(receivedOther.length,0);
  console.log("PASS: actual database-triggered private Broadcast distributes committed music revision");

  const old=await revision(owner,"music");
  await db`update public.user_settings set dashboard_items=dashboard_items||'{"heartbeat":123}'::jsonb where user_id=${owner}`;
  assert.equal(await revision(owner,"music"),old);
  await db.begin(async tx=>{await tx`update public.user_settings set dashboard_items='{"music_current_title":"Rolled back"}' where user_id=${owner}`;throw new Error("intentional rollback");}).catch(e=>{assert.equal(e.message,"intentional rollback");});
  assert.equal(await revision(owner,"music"),old);
  await sleep(500);
  assert.ok(!received.some(e=>e.module==="music"&&Number(e.revision)>old));
  console.log("PASS: heartbeat ignored and rolled-back writes do not produce revisions or broadcasts");

  online=false;
  await db`insert into public.roteiros(user_id,content) values (${owner},'local fixture script')`;
  await db`insert into public.cenario_estudio_tvs(user_id,content) values (${owner},'local fixture scene')`;
  await eventually(()=>applied.get("script")===1&&applied.get("scenes")===1,"live delivery of script/scenes");
  assert.equal(recovered.get("script"),undefined);
  online=true;
  offlineCoordinator.wake();
  await eventually(()=>recovered.get("script")===1&&recovered.get("scenes")===1,"recovery after offline gap");
  // a2 never had a WebSocket subscription: this change is recovered solely by revision read.
  await db`update public.roteiros set content='newer fixture script' where user_id=${owner}`;
  await eventually(()=>recovered.get("script")===2,"silently missed broadcast");
  console.log("PASS: disconnected and silently missed events recovered from actual persistent revision rows");

  await Promise.all(Array.from({length:8},(_,i)=>db`insert into public.roteiros(user_id,content) values(${owner},${"concurrent "+i})`));
  assert.equal(await revision(owner,"script"),10);
  await eventually(()=>applied.get("script")===10&&recovered.get("script")===10,"concurrent convergence");
  console.log("PASS: eight concurrent commits increment revision without loss and both consumers converge");

  // Simulate database-to-Realtime delivery failure without changing its implementation.
  await db.unsafe(`create function public.test_realtime_fail() returns trigger language plpgsql as $$ begin if new.topic like 'housemix-sync:%' and new.event='changed' then raise exception 'test-only transport failure'; end if; return new; end $$; create trigger hm_test_realtime_fail before insert on realtime.messages for each row execute function public.test_realtime_fail();`).simple();
  const before=await revision(owner,"script");
  await db`insert into public.roteiros(user_id,content) values(${owner},'transport fault')`;
  assert.equal(await revision(owner,"script"),before+1);
  await eventually(()=>recovered.get("script")===before+1,"recover after realtime insertion failure");
  assert.ok(!received.some(e=>e.module==="script"&&Number(e.revision)===before+1));
  await db`drop trigger hm_test_realtime_fail on realtime.messages`;
  console.log("PASS: Realtime send failure preserves business commit and is recovered by independent revision read");

  await a.removeChannel(ca);
  await db`delete from public.cenario_estudio_tvs where user_id=${owner}`;
  await eventually(()=>recovered.get("scenes")===2,"deletion recovery");
  console.log("PASS: deletions are recovered too");
  console.log("SMART SYNC INTEGRATION: ALL TESTS PASSED (disposable local Supabase)");
} finally {
  for(const c of coordinators)c.stop();
  for(const [client,channel] of channels)await client.removeChannel(channel).catch(()=>{});
  for(const client of clients)await client.removeAllChannels().catch(()=>{});
  await db.end({timeout:5});
}
