import assert from "node:assert/strict";import {test} from "node:test";import {randomUUID as uuid} from "node:crypto";import {createVmixView,registerVmixView} from "../vmix-view.mjs";import {teamMayWrite,TEAM} from "../team-access.mjs";import {stationRoute} from "../snapshot-lan.mjs";
test("one shows, the others find it and exchange notes",async()=>{
  let clock=1000;const v=createVmixView({now:()=>clock}),a=uuid(),b=uuid(),c=uuid();const first=await v.read("t",b,0,20000);assert.equal(first.host,null);
  const wait=v.read("t",b,first.cursor,5000);assert.equal(v.present("t",a,"Estúdio",true),true);const seen=await wait;assert.deepEqual(seen.host,{id:a,name:"Estúdio"});assert.equal(v.present("t",c,"X",true),false);
  const next=v.read("t",a,(await v.read("t",a,0,0)).cursor,5000);v.post("t",b,a,{kind:"hello"});assert.deepEqual((await next).notes,[{kind:"hello"}]);
  assert.deepEqual((await v.read("t",c,seen.cursor,0)).notes,[],"only for who it was sent");assert.equal((await v.read("outra",c,0,0)).host,null);
  clock+=13000;assert.equal((await v.read("t",b,0,0)).host,null,"closed without a goodbye");assert.equal(v.present("t",c,"X",true),true);v.present("t",c,"X",false);assert.equal((await v.read("t",b,0,0)).host,null);
});
test("only a vMix Control or the station's own access",async()=>{
  const routes={};let account={role:"owner"};registerVmixView({get:(p,_a,r)=>{routes.GET=r;},post:(p,_a,r)=>{routes.POST=r;}},null,async()=>account);
  const call=async(m,more,role="workstation")=>{let status=200;const res={set(){},on(){},status(s){status=s;return res;},json(){}};await routes[m]({device:{tenant_id:"t",device_role:role},query:{},...more},res);return status;};
  assert.equal(await call("POST",{body:{actor:uuid(),host:true,name:"x"}}),200);assert.equal(await call("POST",{body:{actor:uuid(),host:true}}),409);assert.equal(await call("POST",{body:{actor:"x"}}),400);assert.equal(await call("POST",{body:{actor:uuid(),body:{a:"x".repeat(50000)}}}),400);
  account={role:"operator",user_subject:"equipe:recepcao"};assert.equal(await call("GET",{query:{actor:uuid()}}),403);account.user_subject="equipe:vmix";assert.equal(await call("GET",{query:{actor:uuid()}}),200);assert.equal(await call("GET",{query:{actor:uuid()}},"cloud"),403);
  assert.equal(stationRoute("POST","/v1/programs/vmix-view"),true);assert.equal(teamMayWrite(TEAM.vmix,"POST","/v1/programs/vmix-view"),true);assert.equal(teamMayWrite(TEAM.locutor,"POST","/v1/programs/vmix-view"),false);
});
