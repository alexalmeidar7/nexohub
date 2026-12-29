import assert from "node:assert/strict";import {test} from "node:test";import {randomUUID as uuid} from "node:crypto";
import {createVmixKeys,registerVmixKeys} from "../vmix-keys.mjs";import {teamMayWrite,TEAM} from "../team-access.mjs";import {stationRoute} from "../snapshot-lan.mjs";
const wait=ms=>new Promise(done=>setTimeout(done,ms));
test("a key goes to the principal, is executed once and comes back with the points",async()=>{
  const keys=createVmixKeys({takeMs:2000}),id=uuid(),button=uuid();
  assert.deepEqual(keys.state("t"),{control:false,active:null});assert.deepEqual(await keys.press("t",uuid(),button),{state:"offline"});
  const other=keys.next("t",false,300),main=keys.next("t",true,300);assert.equal(keys.state("t").control,true);
  const first=keys.press("t",id,button),again=keys.press("t",id,button);assert.deepEqual(await main,{id,button});assert.equal(await other,null);
  assert.equal(keys.take("t",id),true);assert.equal(keys.take("t",id),false);
  assert.equal(keys.answer("t",id,{ok:true,points:2,names:["Gabs"]}),true);assert.deepEqual(await first,{state:"done",points:2,names:["Gabs"],reason:undefined});assert.equal(await again,await first);
  assert.equal(keys.state("t").active,button);assert.equal(keys.answer("t",id,{ok:true}),false);assert.equal(keys.state("outra").control,false);
});
test("a key nobody executes is dropped, and a secondary answers when the principal does not",async()=>{
  const keys=createVmixKeys({answerMs:80,turnMs:30}),button=uuid();
  await keys.next("t",true,1);const lost=keys.press("t",uuid(),button);assert.equal((await lost).state,"timeout");assert.equal(await keys.next("t",true,10),null);
  const second=keys.next("t",false,200),id=uuid(),run=keys.press("t",id,button);assert.equal((await second).id,id);keys.answer("t",id,{ok:false,points:0,names:[],reason:"O vMix não respondeu."});
  assert.equal((await run).state,"failed");
});
test("a screen that was closed while waiting does not lose the key",async()=>{
  const keys=createVmixKeys({takeMs:20}),id=uuid(),button=uuid(),gone=keys.next("t",true,300),run=keys.press("t",id,button);assert.equal((await gone).id,id);
  assert.equal((await keys.next("t",true,300)).id,id);assert.equal(keys.take("t",id),true);await wait(40);keys.answer("t",id,{ok:true,points:1,names:[]});assert.equal((await run).state,"done");
});
test("who may press and who may execute",async()=>{
  const routes={},app={get:(p,_a,run)=>{routes["GET "+p]=run;},post:(p,_a,run)=>{routes["POST "+p]=run;}},known=uuid();let account={role:"owner"};
  registerVmixKeys(app,async(_s,_t,button)=>button===known?[{}]:[],null,async()=>account);
  const call=async(name,{role="primary_server",...more}={})=>{let out,status=200;const res={set(){},on(){},status(code){status=code;return res;},json(value){out=value;}};await routes[name]({device:{tenant_id:"t",device_role:role},query:{},params:{},...more},res);return {status,out};};
  const P="POST /v1/programs/vmix-keys",G="GET /v1/programs/vmix-keys";
  assert.equal((await call(P,{body:{id:"x",button:known}})).status,400);assert.equal((await call(P,{body:{id:uuid(),button:uuid()}})).status,404);
  account={role:"operator",user_subject:"equipe:locutor"};assert.equal((await call(G)).status,403);assert.equal((await call(P+"/:id/result",{params:{id:uuid()},body:{ok:true}})).status,403);
  assert.deepEqual((await call(P,{role:"workstation",body:{id:uuid(),button:known}})).out,{state:"offline"});assert.equal((await call(P,{role:"cloud",body:{id:uuid(),button:known}})).status,403);
  assert.equal(teamMayWrite(TEAM.locutor,"POST","/v1/programs/vmix-keys"),true);assert.equal(teamMayWrite(TEAM.recepcao,"POST","/v1/programs/vmix-keys"),false);
  assert.equal(stationRoute("POST","/v1/programs/vmix-keys"),true);assert.equal(stationRoute("GET","/v1/programs/vmix-keys"),true);assert.equal(stationRoute("POST","/v1/programs/vmix-clicks"),true);
  await wait(1);
});
