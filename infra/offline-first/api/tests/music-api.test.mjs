import assert from "node:assert/strict";
import { randomUUID,randomBytes,createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import postgres from "postgres";
import { WebSocket } from "ws";
const dbUrl=new URL(process.env.DATABASE_URL);
if(dbUrl.pathname!=="/housemix_test"||!["localhost","127.0.0.1"].includes(dbUrl.hostname))throw Error("Requires disposable DB");
const db=postgres(dbUrl.href,{max:3});
const port=25000+Math.floor(Math.random()*1000),base="http://127.0.0.1:"+port;
const server=spawn(process.execPath,["infra/offline-first/api/server.mjs"],{env:{...process.env,HOUSEMIX_API_PORT:String(port),HOUSEMIX_ENABLE_LOCAL_PROGRAMS:"true",HOUSEMIX_ENABLE_LOCAL_MUSIC:"true"},stdio:"inherit"});
const key=()=>randomBytes(32).toString("base64url"),hash=s=>createHash("sha256").update(s).digest();
const call=(path,method="GET",headers={},body)=>fetch(base+path,{method,headers:{"content-type":"application/json",...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
const credentials={email:"music@example.invalid",password:"SyntheticPassword!2026"},sockets=[];
async function station(){
  const [tenant]=await db`INSERT INTO tenants (slug,display_name) VALUES (${"music-"+randomUUID()},'Synthetic') RETURNING id`;
  const deviceKey=key(),readerKey=key();
  for(const [role,k] of [["primary_server",deviceKey],["workstation",readerKey]])await db`INSERT INTO local_devices (tenant_id,device_key_hash,label,device_role,status) VALUES (${tenant.id},${hash(k)},${role},${role},'active')`;
  const auth=k=>({authorization:"Bearer "+k});
  assert.equal((await call("/v1/operators/provision","POST",auth(deviceKey),{...credentials,subject:"music-admin",role:"admin"})).status,201);
  const login=async k=>{const res=await call("/v1/operators/login","POST",auth(k),credentials);assert.equal(res.status,200);return {...auth(k),"x-housemix-operator-session":(await res.json()).token};};
  return {id:tenant.id,primary:await login(deviceKey),reader:await login(readerKey)};
}
function open(after,headers,stream="music"){
  const ws=new WebSocket(base.replace("http","ws")+"/v1/"+stream+"/realtime?after="+after,{headers,handshakeTimeout:3000});sockets.push(ws);
  const queue=[],waiters=[];ws.on("message",raw=>{const data=JSON.parse(raw),waiter=waiters.shift();if(waiter)waiter(data);else queue.push(data);});ws.on("error",()=>{});
  return {ws,next:()=>queue.length?Promise.resolve(queue.shift()):new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("Missing frame")),4000);waiters.push(v=>{clearTimeout(timer);resolve(v);});})};
}
try{
  for(let i=0;i<100;i++){try{if((await call("/health")).ok)break;}catch{}if(i===99)throw Error("API unavailable");await new Promise(r=>setTimeout(r,100));}
  const a=await station(),b=await station();
  await db`INSERT INTO housemix_local_music_curiosities VALUES (${a.id},'artist','song','Local curiosity')`;
  await db`INSERT INTO housemix_local_music_blocked VALUES (${a.id},'blocked')`;
  const track={start_ms:Date.now()-1000,artista:"Artist",musica:"Song",duration_seconds:180},request={operation_id:randomUUID(),track};
  const importedId=randomUUID();
  await db`INSERT INTO housemix_local_music_plays (tenant_id,id,start_ms,artista,musica,duration_seconds) VALUES (${a.id},${importedId},${track.start_ms},${track.artista},${track.musica},0)`;
  const stream=open("0",a.reader);await once(stream.ws,"open");
  const programs=open("0",a.reader,"programs");await once(programs.ws,"open");
  assert.equal((await call("/v1/music","PUT",a.reader,request)).status,403);
  assert.equal((await call("/v1/music","PUT",a.primary,request)).status,201);
  const event=await stream.next();assert.equal(event.type,"music");assert.equal(event.events[0].data.state.curiosity,"Local curiosity");
  stream.ws.send(JSON.stringify({type:"ack",cursor:event.cursor}));assert.deepEqual(await stream.next(),{type:"confirmed",cursor:"1"});
  assert.equal((await call("/v1/music","PUT",a.primary,request)).status,200);
  assert.equal((await call("/v1/music","PUT",a.primary,{operation_id:randomUUID(),track:{...track,musica:"Different"}})).status,409);
  assert.equal((await call("/v1/music","PUT",a.primary,{operation_id:randomUUID(),track:{...track,start_ms:track.start_ms+1,musica:"Blocked"}})).status,201);
  stream.ws.terminate();
  const replay=open("1",a.reader);const frame=await replay.next();assert.equal(frame.cursor,"2");assert.equal(frame.events[0].data.state.musica,"");
  replay.ws.send(JSON.stringify({type:"ack",cursor:"2"}));assert.equal((await replay.next()).type,"confirmed");
  const snapshot=await(await call("/v1/music","GET",a.reader)).json();assert.equal(snapshot.history.length,1);assert.equal(snapshot.history[0].id,importedId);assert.equal(snapshot.cursor,"2");
  assert.deepEqual(await(await call("/v1/music","GET",b.reader)).json(),{cursor:"0",state:null,history:[]});
  assert.equal((await call("/v1/music/changes?after=2","GET",b.reader)).status,409);
  const [receipt]=await db`SELECT sequence::text FROM housemix_local_music_checkpoints WHERE tenant_id=${a.id}`;assert.equal(receipt.sequence,"2");
  const older={operation_id:randomUUID(),track:{...track,start_ms:track.start_ms-10000,musica:"Recovered"}};
  assert.equal((await call("/v1/music","PUT",a.primary,older)).status,409);
  assert.equal((await call("/v1/music/replay","PUT",a.reader,older)).status,403);
  const accepted=await call("/v1/music/replay","PUT",a.primary,older);
  assert.equal(accepted.status,201);const acceptedBody=await accepted.json();
  assert.equal(acceptedBody.accepted_start_ms,older.track.start_ms);
  assert.equal(acceptedBody.event.data.state.start_ms,track.start_ms+1);
  assert.equal(acceptedBody.event.data.play.musica,"Recovered");
  assert.equal((await call("/v1/music/replay","PUT",a.primary,older)).status,200);
  const backfill=await(await call("/v1/music","GET",a.reader)).json();
  assert.equal(backfill.history.length,2);assert.equal(backfill.history[0].id,importedId);
  assert.equal(backfill.state.musica,"");assert.equal(backfill.cursor,"3");
  assert.equal((await call("/v1/music/replay","PUT",a.primary,{operation_id:randomUUID(),track:{...older.track,musica:"Conflict"}})).status,409);
  console.log("PASS: local music authority, persistent history, catalog, blocked tracks, WebSocket replay and tenant isolation");
}finally{for(const ws of sockets)ws.terminate();if(server.exitCode===null&&server.signalCode===null){const done=once(server,"exit");server.kill("SIGTERM");await done;}await db.end({timeout:5});}
