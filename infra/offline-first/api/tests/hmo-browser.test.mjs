import { test } from "node:test";
import assert from "node:assert/strict";
import { localHmoBrowser } from "../hmo-browser.mjs";
import { registerCommercialRoutes } from "../commercial-routes.mjs";

test("the browser bridge enrolls HMO routes for the same origin and excludes program backup", () => {
  const origin="https://station.example";
  const deviceKey="a".repeat(43);
  const handle=localHmoBrowser({origin,deviceKey});
  function call(method,path,headers={}) {
    const req={method,path,url:path,headers,get:key=>headers[key],is:()=>true};
    let status, served=false;
    const res={set:()=>res,status:code=>{status=code;return res;},json:()=>{}};
    handle(req,res,()=>{served=true;});
    return {status,served,req};
  }
  const same={"sec-fetch-site":"same-origin","x-housemix-browser":"1",origin};
  const request=call("GET","/housemix-local-api/v1/programs/commercial/promotions",{...same,authorization:"attacker"});
  assert.equal(request.served,true);
  assert.equal(request.req.headers.authorization,"Bearer "+deviceKey);
  assert.equal(request.req.url,"/v1/programs/commercial/promotions");
  assert.equal(call("POST","/housemix-local-api/v1/operators/login",{...same,origin:"https://other.example"}).status,403);
  assert.equal(call("GET","/housemix-local-api/v1/operators/manage",same).status,404);
  assert.equal(call("DELETE","/housemix-local-api/v1/programs/commercial/promotions",same).status,404);
  assert.equal(call("GET","/housemix-local-api/v1/programs/commercial/promotions",{}).status,403);
  const id="6b4c0de1-3701-43e1-9e05-98110e3592eb";
  assert.equal(call("GET","/housemix-local-api/v1/programs/commercial/promo-screen",same).served,true);
  assert.equal(call("PUT","/housemix-local-api/v1/programs/commercial/promo-screen/"+id,same).served,true);
  assert.equal(call("GET","/housemix-local-api/v1/programs/commercial/promo-screen",{}).status,403);
  assert.equal(call("GET","/housemix-local-api/v1/programs/broadcast.xml",same).served,true);
  assert.equal(call("GET","/housemix-local-api/v1/programs/broadcast.xml",{}).status,403);
  assert.equal(call("GET","/housemix-local-api/v1/programs/broadcastXxml",same).status,404);
  assert.equal(call("GET","/housemix-local-api/v1/programs/commercial/studio-web/"+id,same).served,true);
  assert.equal(call("GET","/housemix-local-api/v1/programs/commercial/studio-web/"+id,{}).status,403);
  assert.equal(call("GET","/housemix-local-api/v1/programs/studio-images.xml",same).served,true);
  assert.equal(call("GET","/housemix-local-api/v1/programs/studio-images.xml",{}).status,403);
  assert.equal(call("GET","/housemix-local-api/v1/programs/media/"+"a".repeat(64)+".png",same).served,true);
  const liveTp="/housemix-local-api/v1/programs/teleprompter-live";
  assert.equal(call("GET",liveTp,same).served,true);
  assert.equal(call("POST",liveTp,same).served,true);
  assert.equal(call("POST",liveTp,{...same,origin:"https://other.example"}).status,403);
  assert.equal(call("GET","/housemix-local-api/v1/programs/ads-report",same).served,true);
  assert.equal(call("PUT","/housemix-local-api/v1/programs/commercial/ads-categories/"+id,same).served,true);
  assert.equal(call("PUT","/housemix-local-api/v1/programs/"+id,same).served,true);
  assert.equal(call("POST","/housemix-local-api/v1/programs/scripts/"+id+"/fm-xml",same).served,true);
  assert.equal(call("GET","/housemix-local-api/v1/interactivity/changes",same).served,true);
  assert.equal(call("PUT","/housemix-local-api/v1/interactivity/activities/"+id,same).served,true);
  assert.equal(call("POST","/housemix-local-api/v1/music/curiosities/import",same).served,true);
  assert.equal(call("PUT","/housemix-local-api/v1/music/replay",same).status,404);
  assert.equal(call("GET","/housemix-local-api/v1/programs/backup-events",same).status,404);
  const calendar=call("GET","/housemix-local-api/v1/agenda/google/callback",{"sec-fetch-site":"cross-site"});
  assert.equal(calendar.served,true);
  assert.equal(calendar.req.headers.authorization,undefined);
  assert.equal(call("POST","/housemix-local-api/v1/agenda/google/connect",{...same,origin:"https://other.example"}).status,403);
  assert.equal(call("GET","/housemix-local-api/v1/agenda/google/events",{}).status,403);
});

test("the commercial feed returns the committed cursor and rechecks the local session", async () => {
  const routes=new Map();
  let cursor="2", allowed=true, completed=0, woke;
  const db=async()=>[{cursor}];
  const timer=()=>({ready:new Promise(resolve=>{woke=resolve;}),finish:()=>{completed++;}});
  registerCommercialRoutes((method,path,handler)=>routes.set(method+" "+path,handler),
    db,async()=>allowed,undefined,timer);
  const head=routes.get("get /v1/programs/commercial/head");
  async function result(next,revoke){
    let status=200,payload;
    const res={status:code=>{status=code;return res;},json:body=>{payload=body;}};
    const pending=head({query:{after:cursor}},res,"tenant");
    await Promise.resolve();
    allowed=!revoke;cursor=next;woke();
    await pending;
    return {status,payload};
  }
  assert.deepEqual(await result("3",false),{status:200,payload:{cursor:"3"}});
  assert.deepEqual(await result("4",true),{status:401,payload:{error:"invalid_local_session"}});
  assert.equal(completed,2);
});
