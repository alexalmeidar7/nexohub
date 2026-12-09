const {test}=require("node:test");
const assert=require("node:assert/strict");
const {mkdtemp,rm}=require("node:fs/promises");
const {tmpdir}=require("node:os");
const {join}=require("node:path");
const {randomBytes,createCipheriv,createDecipheriv}=require("node:crypto");
const {openLocalMusicOutbox}=require("./local-music-outbox.cjs");
const {applyMusicEvent,projectMusic}=require("./local-music-api.cjs");
const {openLocalJournalReplica}=require("./local-journal-replica.cjs");
function encryption(){
  const key=randomBytes(32);
  return {encryptString(value){const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",key,iv);const data=Buffer.concat([c.update(value),c.final()]);return Buffer.concat([iv,c.getAuthTag(),data]);},
    decryptString(value){const d=createDecipheriv("aes-256-gcm",key,value.subarray(0,12));d.setAuthTag(value.subarray(12,28));return Buffer.concat([d.update(value.subarray(28)),d.final()]).toString();}};
}
test("durable outbox survives lost response and restart without dropping unconfirmed operations",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"hm-music-outbox-"));t.after(()=>rm(dir,{recursive:true,force:true}));
  const crypto=encryption(),scope="a".repeat(64),file=join(dir,"outbox");
  const open=()=>openLocalMusicOutbox(file,crypto,{scope});
  const track={start_ms:Date.now(),artista:"A",musica:"B",duration_seconds:180};
  const first=await open().enqueue(track);
  assert.equal((await open().enqueue(track)).operation_id,first.operation_id);
  const second=await open().enqueue({...track,start_ms:track.start_ms+1});
  const seen=[];
  await assert.rejects(open().drain(async item=>{seen.push(item.operation_id);throw Error("network_lost");}),/network_lost/);
  assert.deepEqual(await open().status(),{pending:2});
  await assert.rejects(open().drain(async()=>({})),/missing_ack/);
  assert.deepEqual(await open().status(),{pending:2});
  const result=await open().drain(async item=>{seen.push(item.operation_id);return {operation_id:item.operation_id,accepted_start_ms:item.track.start_ms,event:{sequence:"1",data:{state:{start_ms:item.track.start_ms}}}};});
  assert.deepEqual(result,{confirmed:2,pending:0});
  assert.deepEqual(seen,[first.operation_id,first.operation_id,second.operation_id]);
  await assert.rejects(openLocalMusicOutbox(file,crypto,{scope:"b".repeat(64)}).status(),/invalid_music_outbox/);
});
test("music replica applies play once, keeps history and masks expired curiosity",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"hm-music-replica-"));t.after(()=>rm(dir,{recursive:true,force:true}));
  const crypto=encryption(),file=join(dir,"replica"),open=()=>openLocalJournalReplica(file,crypto,{scope:"station",applyEvent:applyMusicEvent});
  await open().installSnapshot({cursor:"0",rows:[{state:null,history:[]}]});
  const state={start_ms:123,curiosity:"Text",curiosity_expires_ms:200};
  const play={id:"play",start_ms:"123"};
  const page={cursor:"1",events:[{sequence:"1",data:{state,play}}]};
  await open().applyPage(page);await open().applyPage(page);
  const result=await open().read();
  assert.deepEqual(result.rows[0].history,[play]);
  assert.equal(projectMusic(result.rows[0],199).state.curiosity,"Text");
  assert.equal(projectMusic(result.rows[0],200).state.curiosity,"");
  await assert.rejects(open().applyPage({cursor:"3",events:[{sequence:"3",data:{state,play}}]}),/journal_sequence_gap/);
});

test("new track persists while the previous HTTP request is blocked", {timeout:3000}, async t=>{
  const dir=await mkdtemp(join(tmpdir(),"hm-music-outbox-parallel-"));t.after(()=>rm(dir,{recursive:true,force:true}));
  const crypto=encryption(),scope="c".repeat(64),file=join(dir,"outbox");
  const open=()=>openLocalMusicOutbox(file,crypto,{scope});
  const track={start_ms:Date.now(),artista:"A",musica:"B",duration_seconds:180};
  const first=await open().enqueue(track);
  let release,started;
  const gate=new Promise(r=>release=r),inflight=new Promise(r=>started=r);
  const seen=[];
  const send=async item=>{
    seen.push(item.operation_id);started();
    await gate;
    return {operation_id:item.operation_id,accepted_start_ms:item.track.start_ms,event:{sequence:"1",data:{state:{start_ms:item.track.start_ms}}}};
  };
  const flushing=open().drain(send);
  try{
    await inflight;
    const second=await open().enqueue({...track,start_ms:track.start_ms+1});
    assert.deepEqual(await open().status(),{pending:2});
    const other=open().drain(async()=>{throw Error("second drain must not send");});
    release();
    assert.deepEqual(await flushing,{confirmed:2,pending:0});
    assert.deepEqual(await other,{confirmed:2,pending:0});
    assert.deepEqual(seen,[first.operation_id,second.operation_id]);
  }finally{release();await flushing.catch(()=>{});}
});

test("historical replay inserts history in timestamp order without replacing live state",()=>{
  const current={start_ms:500,curiosity:"",curiosity_expires_ms:null};
  const recent={id:"new",start_ms:"500"};
  const past={id:"old",start_ms:"300"};
  const rows=applyMusicEvent([{state:current,history:[recent]}],{data:{state:current,play:past}});
  assert.deepEqual(rows,[{state:current,history:[recent,past]}]);
});
