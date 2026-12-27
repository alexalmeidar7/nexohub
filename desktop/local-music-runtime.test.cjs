const {test}=require("node:test");
const assert=require("node:assert/strict");
const {mkdtemp,rm}=require("node:fs/promises");
const {tmpdir}=require("node:os");
const {join}=require("node:path");
const {createLocalMusicRuntime}=require("./local-music-runtime.cjs");
const encryption={encryptString:v=>Buffer.from(v),decryptString:v=>v.toString()};
const ack=item=>({operation_id:item.operation_id,accepted_start_ms:item.track.start_ms,event:{sequence:"1",data:{state:{start_ms:item.track.start_ms}}}});
test("native runtime persists while offline, recovers historical play, and captures no song on a secondary",async t=>{
  const directory=await mkdtemp(join(tmpdir(),"hm-runtime-music-"));t.after(()=>rm(directory,{recursive:true,force:true}));
  let mode="offline",role="primary_server",watchError,watchSnapshot;
  const sent=[],replayed=[],states=[],statuses=[];
  const api={owner:"station",scope:"d".repeat(64),serverHostname:"127.0.0.1",localWriterAllowed:true,
    session:async()=>({token:"token",deviceRole:role,user:{role:"operator"}}),
    logout:async()=>true,
    watch(_token,_replica,snapshot,error){watchSnapshot=snapshot;watchError=error;return()=>{};},
    read:async()=>({cursor:"0",state:null,history:[]}),
    catalog:async(_token,query)=>({rows:[],total:0,...query}),
    saveCuriosity:async()=>({version:1}),
    saveBlocked:async()=>({version:1}),
    async write(_token,item){sent.push(item.operation_id);if(mode==="offline")throw Error("network_error");if(mode==="historical")throw Error("stale_music_start");return ack(item);},
    async replay(_token,item){replayed.push(item.operation_id);return ack(item);}
  };
  const options={api,directory,encryption,autoFlush:false,onSnapshot:v=>states.push(v),onStatus:v=>statuses.push(v)};
  let runtime=createLocalMusicRuntime(options);
  try{
    assert.equal((await runtime.login({})).writer,true);
    assert.equal((await runtime.catalog({kind:"missing"})).total,0);
    assert.equal((await runtime.saveCuriosity({})).version,1);
    assert.equal((await runtime.saveBlocked({})).version,1);
    const track={start_ms:Date.now(),artista:"A",musica:"B",duration_seconds:180};
    const queued=await runtime.enqueue(track);
    assert.equal(queued.localOnly,true);
    await assert.rejects(runtime.flush(),/network_error/);
    await runtime.close();
    runtime=createLocalMusicRuntime(options);
    await runtime.login({});
    mode="historical";
    assert.deepEqual(await runtime.flush(),{confirmed:1,pending:0});
    assert.deepEqual(sent,[queued.operation_id,queued.operation_id]);
    assert.deepEqual(replayed,[queued.operation_id]);
    watchSnapshot({cursor:"1",state:{start_ms:track.start_ms,curiosity:"old",curiosity_expires_ms:1},history:[]});
    assert.equal((await runtime.read()).snapshot.state.curiosity,"");
    await runtime.flush();
    assert.equal(statuses.at(-1).connected,true);
    assert.equal(statuses.at(-1).serverHostname,"127.0.0.1");
    assert.equal(statuses.at(-1).transport,"loopback");
    assert.ok(statuses.at(-1).lastSyncAt>=track.start_ms);
    watchError("invalid_local_session");
    assert.equal(states.at(-1),null);
    await assert.rejects(runtime.read(),/invalid_local_session/);
    await runtime.close();
    role="workstation";runtime=createLocalMusicRuntime(options);
    assert.equal((await runtime.login({})).writer,false);
    await assert.rejects(runtime.enqueue(track),/local_music_primary_required/);
    assert.equal((await runtime.catalog({kind:"missing"})).total,0);
    // It captures no song, but edits the station's curiosities and blocked songs like the principal.
    assert.equal((await runtime.saveCuriosity({})).version,1);
    assert.equal((await runtime.saveBlocked({})).version,1);
  }finally{await runtime.close();}
});

test("operational music requires the imported station binding before starting watch or accepting writes",async t=>{
  const directory=await mkdtemp(join(tmpdir(),"hm-binding-"));t.after(()=>rm(directory,{recursive:true,force:true}));
  let watched=0,revoked=0,binding={sourceOwner:"other",slug:"synthetic"};
  const api={owner:"station",scope:"a".repeat(64),
    session:async()=>({token:"token",deviceRole:"primary_server",user:{role:"admin"}}),
    binding:async()=>binding,logout:async()=>{revoked++;},watch:()=>{watched++;return()=>{};}};
  const options={api,directory,encryption,autoFlush:false,expectedBinding:{sourceOwner:"owner",slug:"synthetic"}};
  const bad=createLocalMusicRuntime(options);
  await assert.rejects(bad.login({}),/music_station_binding_mismatch/);
  assert.equal(watched,0);assert.equal(revoked,1);
  await assert.rejects(bad.enqueue({}),/local_music_primary_required/);
  await bad.close();
  binding={sourceOwner:"owner",slug:"synthetic"};
  const good=createLocalMusicRuntime(options);
  try{assert.equal((await good.login({})).writer,true);assert.equal(watched,1);}finally{await good.close();}
});
