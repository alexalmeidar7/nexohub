import assert from "node:assert/strict";
import { test } from "node:test";
import { adsCategoriesId,commercialPatch,campaignMediaHashes } from "../commercial-data.mjs";
import { importAdsReportRows,importCommercialRows } from "../scripts/station-commercial-import.mjs";
import { projectLocalCampaigns } from "../public-local-ads.mjs";
import { forwardCampaigns,forwardCampaignEvent } from "../gateway-campaigns.mjs";
import postgres from "postgres";
import { randomUUID,randomBytes,createHash } from "node:crypto";
import { appendCommercialRevision,registerCommercialRoutes,storeCommercialMedia } from "../commercial-routes.mjs";
import { registerPublicLocalAds } from "../public-local-ads.mjs";
import { prepareStorageMedia } from "../station-storage.mjs";

test("ADS gateway forwards eligible playback metrics and rejects them for static placements",async()=>{
  const token="x".repeat(43),campaign=randomUUID();
  const station={tenantId:"tenant",current:{plan:"B",epoch:"6"},
    campaignUpstreams:new Map([["B","https://fixture.example"]]),campaignRequests:0};
  const req={url:"/v1/stations/radio-test/campaigns/events",method:"POST",headers:{authorization:"Bearer "+token}};
  const route = (placement,send,request)=>forwardCampaignEvent(req,new Map([["radio-test",station]]),
    async()=>({campaign,placement,event:"completed",bucket:10}),send,request);
  await route("preroll_video",(status,payload)=>assert.deepEqual([status,payload],[200,{recorded:true}]),async(url,options)=>{
    assert.equal(options.headers["x-housemix-vote-plan"],"B");
    assert.equal(JSON.parse(options.body).placement,"preroll_video");
    return new Response(null,{status:200});
  });
  await route("chat_ads",status=>assert.equal(status,400),()=>assert.fail("invalid measurement forwarded"));
});

test("campaign authoring validates local media and the public projection excludes customer metadata",async()=>{
  const hash="a".repeat(64), media=[{placement:"home_banner",url:"/__housemix_program_media/"+hash,link:"",
    clickable:false,duration:15,order:0,privateNote:"customer only"}];
  const input={client:"Private client",name:"Private campaign",start_date:"2026-12-01",end_date:"2026-12-31",
    active:true,program_ids:[],media};
  assert.ok(commercialPatch("campaigns",input));
  assert.deepEqual(campaignMediaHashes(media),[hash]);
  assert.equal(commercialPatch("campaigns",{...input,media:[{...media[0],url:"https://unrelated.example/item"}]}),null);
  const campaigns=projectLocalCampaigns([{id:"campaign",data:input}],value=>value);
  assert.equal(campaigns[0].media[0].url,hash);
  assert.doesNotMatch(JSON.stringify(campaigns),/private/i);
  let sent;
  const station={tenantId:"tenant",ownerId:"owner",current:{plan:"A",epoch:"3"},
    campaignUpstreams:new Map([["A","https://fixture.example"]]),campaignRequests:0};
  await forwardCampaigns({url:"/v1/stations/radio-test/campaigns",method:"GET",headers:{}},{},
    new Map([["radio-test",station]]),(status,payload)=>{sent={status,payload};},
    async(url,options)=>{
      assert.equal(url.pathname,"/v1/public-local-ads");
      assert.equal(options.headers["x-housemix-vote-epoch"],"3");
      return new Response(JSON.stringify({campaigns}));
    });
  assert.equal(sent.status,200);
  assert.equal(sent.payload.userId,"owner");
  assert.equal(sent.payload.campaigns[0].media[0].url,"/housemix-gateway/v1/stations/radio-test/campaigns/media/"+hash);
  const token="x".repeat(43);
  await forwardCampaignEvent({url:"/v1/stations/radio-test/campaigns/events",method:"POST",headers:{authorization:"Bearer "+token}},
    new Map([["radio-test",station]]),async()=>({campaign:randomUUID(),placement:"home_banner",event:"impression",bucket:10}),
    (status,payload)=>{sent={status,payload};},async(url,options)=>{
      assert.equal(url.pathname,"/v1/public-local-ads/events");
      assert.equal(options.headers.authorization,"Bearer "+token);
      assert.equal(options.headers["x-housemix-vote-epoch"],"3");
      return new Response(null,{status:200});
    });
  assert.deepEqual(sent,{status:200,payload:{recorded:true}});
});

test("campaign import transfers only the authorized station's public ADS objects within budget",async()=>{
  const origin="https://fixture.supabase.co",owner=randomUUID();
  const paths=[owner,randomUUID()].map(id=>({url:`${origin}/storage/v1/object/public/comercial/${id}/player-ads/clip.mp3`}));
  const objects=new Map(),data=Buffer.from("ID3-fixture-media");
  const stats=await prepareStorageMedia({objects,projected:[]},{origin,maxBytes:data.length,maxRequests:1,
    campaignAssets:paths.map(row=>({row,field:"url",owner})),
    fetchObject:async url=>{
      assert.equal(url,paths[0].url);
      return new Response(data,{headers:{"content-type":"audio/mpeg","content-length":String(data.length)}});
    }});
  assert.equal(stats.requests,1);
  assert.equal(stats.bytes,data.length);
  assert.match(paths[0].url,/^\/__housemix_program_media\//);
  assert.match(paths[1].url,/^https:/);
  assert.equal(objects.size,1);
});

const database=process.env.HOUSEMIX_INTERACTIVITY_TEST_DATABASE_URL;
test("presenter catalogue versions an imported profile without altering its original", {skip:!database}, async()=>{
  const url=new URL(database);
  if(!["localhost","127.0.0.1"].includes(url.hostname)||url.pathname!=="/housemix_test")throw Error("disposable_database_required");
  const db=postgres(url.href,{max:1});
  try{
    const [tenant]=await db`INSERT INTO tenants(slug,display_name) VALUES(${"presenter-"+randomUUID()},'Presenter fixture') RETURNING id`;
    const [device]=await db`INSERT INTO local_devices(tenant_id,device_key_hash,label,device_role)
      VALUES(${tenant.id},${randomBytes(32)},'Fixture','primary_server') RETURNING id`;
    await db`INSERT INTO housemix_station_imports(tenant_id,source_station_id,source_owner_id,source_digest)
      VALUES(${tenant.id},${randomUUID()},${randomUUID()},${"0".repeat(64)})`;
    const id=randomUUID(), data={nome:"Original",cargo:"",categoria:"",instagram:"",whatsapp:"",ativo:true};
    await db`INSERT INTO housemix_imported_presenters(tenant_id,id,source_record) VALUES(${tenant.id},${id},${db.json(data)})`;
    const routes=new Map();
    registerCommercialRoutes((method,path,handler)=>routes.set(method+" "+path,handler),db,async()=>({role:"owner",user_subject:"fixture"}));
    async function call(method,body){
      let status=200,payload;
      const res={status:value=>{status=value;return res;},json:value=>{payload=value;}};
      await routes.get(method+" /v1/programs/commercial/:domain"+(method==="put"?"/:id":""))({
        params:{domain:"presenters",id},query:{},body,device:{id:device.id,device_role:"primary_server"},
      },res,tenant.id,{role:"owner"});
      return {status,payload};
    }
    assert.equal((await call("get")).payload.rows[0].version,0);
    const change={expectedVersion:0,operationId:randomUUID(),inactive:false,data:{...data,nome:"Edited",ativo:false}};
    assert.equal((await call("put",change)).payload.version,1);
    assert.equal((await call("put",change)).payload.duplicate,true);
    assert.equal((await call("put",{...change,operationId:randomUUID()})).status,409);
    assert.equal((await call("get")).payload.rows[0].data.ativo,false);
    const [source]=await db`SELECT source_record FROM housemix_imported_presenters WHERE tenant_id=${tenant.id} AND id=${id}`;
    assert.deepEqual(source.source_record,data);
  }finally{await db.end();}
});

test("local campaign revisions and eligible assets are served only from their station",{skip:!database},async()=>{
  const url=new URL(database);
  if(!["localhost","127.0.0.1"].includes(url.hostname)||url.pathname!=="/housemix_test")throw Error("disposable_database_required");
  const db=postgres(url.href,{max:1});
  try{
    const [tenant]=await db`INSERT INTO tenants(slug,display_name) VALUES(${"ads-"+randomUUID()},'ADS fixture') RETURNING id`;
    const [device]=await db`INSERT INTO local_devices(tenant_id,device_key_hash,label,device_role)
      VALUES(${tenant.id},decode('ab','hex'),'Fixture','primary_server') RETURNING id`;
    await db`INSERT INTO housemix_station_imports(tenant_id,source_station_id,source_owner_id,source_digest)
      VALUES(${tenant.id},${randomUUID()},${randomUUID()},${"0".repeat(64)})`;
    await db`INSERT INTO housemix_commercial_imports(tenant_id,domain,source_count,source_digest)
      VALUES(${tenant.id},'campaigns',0,${"0".repeat(64)})`;
    await db`INSERT INTO housemix_local_authority(tenant_id,plan,epoch) VALUES(${tenant.id},'A',1)`;
    const content=Buffer.from("ID3-fixture-campaign");
    const hash=createHash("sha256").update(content).digest("hex");
    const id=randomUUID(), data={client:"Private",name:"Fixture",active:true,start_date:"2000-01-01",end_date:"2099-12-31",
      program_ids:[],media:[{placement:"preroll_audio",url:"/__housemix_program_media/"+hash,link:"",clickable:false,duration:15,order:0}]};
    const write=async(version,inactive)=>db.begin(tx=>appendCommercialRevision(tx,{tenant:tenant.id,domain:"campaigns",id,version,
      inactive,data,device:device.id,subject:"fixture",operationId:randomUUID(),request:{fixture:true}}));
    await db.begin(tx=>storeCommercialMedia(tx,tenant.id,hash,"audio/mpeg",content));
    await write(1,false);
    const routes=new Map();
    registerPublicLocalAds({get:(path,handler)=>routes.set(path,handler),post:(path,handler)=>routes.set(path,handler)},db);
    async function call(path, epoch="1"){
      let status=200,payload;
      const headers={"x-housemix-vote-tenant":tenant.id,"x-housemix-vote-plan":"A","x-housemix-vote-epoch":epoch};
      const res={status:value=>{status=value;return res;},set:()=>res,type:()=>res,json:body=>{payload=body;},send:body=>{payload=body;}};
      await routes.get(path)({get:name=>headers[name],params:{hash}},res);
      return {status,payload};
    }
    assert.equal((await call("/v1/public-local-ads")).payload.campaigns[0].id,id);
    assert.equal((await call("/v1/public-local-ads","2")).status,404);
    assert.deepEqual((await call("/v1/public-local-ads/media/:hash")).payload,content);
    let notices=0;
    registerCommercialRoutes((method,path,handler)=>routes.set(method+" "+path,handler),
      db, async()=>({role:"owner",user_subject:"fixture"}),()=>{notices++;});
    const put=routes.get("put /v1/programs/commercial/:domain/:id");
    async function change(body,domain="campaigns",recordId=id){
      let status=200,payload;
      const res={status:value=>{status=value;return res;},json:value=>{payload=value;}};
      await put({params:{domain,id:recordId},body,device:{id:device.id,device_role:"primary_server"}},
        res,tenant.id,{role:"owner"});
      return {status,payload};
    }
    const turnOff={expectedVersion:1,inactive:false,operationId:randomUUID(),data:{active:false}};
    assert.equal((await change(turnOff)).payload.version,2);
    assert.equal((await change(turnOff)).payload.duplicate,true);
    assert.equal((await change({...turnOff,operationId:randomUUID()})).status,409);
    assert.equal(notices,1);

    const emptyCategories={"ads-categories":[]};
    const owner=randomUUID();
    const loadCategories=source=>db.begin(tx=>importCommercialRows(tx,{tenant:tenant.id,owner,device:device.id,source,projected:source}));
    assert.equal((await loadCategories(emptyCategories)).domains,1);
    const category={id:randomUUID(),name:"Notícias locais",kind:"custom"};
    const add={expectedVersion:0,inactive:false,operationId:randomUUID(),data:{categories:[category]}};
    assert.equal((await change(add,"ads-categories",randomUUID())).status,400);
    assert.equal((await change(add,"ads-categories",adsCategoriesId)).status,201);
    assert.equal((await change(add,"ads-categories",adsCategoriesId)).payload.duplicate,true);
    assert.equal((await change({...add,expectedVersion:1,operationId:randomUUID(),data:{categories:[{...category,deleted:true}]}},
      "ads-categories",adsCategoriesId)).payload.data.categories[0].deleted,true);
    const legacy={"ads-categories":[{id:adsCategoriesId,user_id:owner,categories:[category]}]};
    assert.equal((await loadCategories(legacy)).conflicts,1);
    const [stored]=await db`SELECT version,data FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND domain='ads-categories'`;
    assert.equal(stored.version,2);
    assert.equal(stored.data.categories[0].deleted,true);

    async function readReport(scope,campaign) {
      let status=200,payload;
      const res={status:value=>{status=value;return res;},json:value=>{payload=value;}};
      await routes.get("get /v1/programs/ads-report")({query:{campaign}},res,scope);
      return {status,payload};
    }
    const event={id:randomUUID(),campaign_id:id,event_type:"impression",device:"fixture",placement:"preroll_audio"};
    assert.equal((await readReport(tenant.id)).status,409);
    const liveId=randomUUID(),token=randomBytes(32).toString("base64url");
    await db.begin(tx=>appendCommercialRevision(tx,{tenant:tenant.id,domain:"campaigns",id:liveId,version:1,inactive:false,
      data:{...data,media:[{...data.media[0],placement:"home_banner",clickable:true,link:"https://station.example"}]},
      device:device.id,subject:"fixture",operationId:randomUUID(),request:{fixture:true}}));
    await db`INSERT INTO housemix_listener_credentials(tenant_id,listener_id,credential_hash,expires_at)
      VALUES(${tenant.id},${randomUUID()},${createHash("sha256").update(token).digest()},now()+interval '1 hour')`;
    async function reportEvent(credential,event="impression",epoch="1"){
      let status=200;
      const res={status:value=>{status=value;return res;},set:()=>res,json:()=>{}};
      const headers={authorization:"Bearer "+credential,"x-housemix-vote-tenant":tenant.id,"x-housemix-vote-plan":"A","x-housemix-vote-epoch":epoch};
      await routes.get("/v1/public-local-ads/events")({get:name=>headers[name],body:{
        campaign:liveId,placement:"home_banner",event,bucket:Math.floor(Date.now()/300000),
      }},res);
      return status;
    }
    assert.equal(await reportEvent("z".repeat(43)),401);
    assert.equal(await reportEvent(token,"impression","2"),401);
    assert.equal(await reportEvent(token),200);
    assert.equal(await reportEvent(token),200);
    assert.equal(await reportEvent(token,"qr_open"),200);
    assert.deepEqual((await readReport(tenant.id,liveId)).payload.counts,{impression:1,qr_open:1});
    assert.equal((await readReport(tenant.id,liveId)).payload.importedAt,null);
    assert.deepEqual(await db.begin(tx=>importAdsReportRows(tx,tenant.id,[event])),{inserted:1,initialized:true});
    assert.deepEqual(await db.begin(tx=>importAdsReportRows(tx,tenant.id,[event])),{inserted:0,initialized:false});
    await assert.rejects(db.begin(tx=>importAdsReportRows(tx,tenant.id,[{...event,event_type:"click"}])),/integrity_failure/);
    assert.deepEqual((await readReport(tenant.id,id)).payload.counts,{impression:1});
    assert.deepEqual((await readReport(tenant.id,randomUUID())).payload.counts,{});
    assert.equal((await readReport(randomUUID(),id)).status,409);
    await assert.rejects(db.begin(async tx=>{
      await tx`UPDATE housemix_local_authority SET frozen=true,target_plan='B' WHERE tenant_id=${tenant.id}`;
      await importAdsReportRows(tx,tenant.id,[{...event,id:randomUUID()}]);
    }),/station_authority_frozen/);
    await write(3,true);
    assert.deepEqual((await call("/v1/public-local-ads")).payload.campaigns.map(row=>row.id),[liveId]);
    await db.begin(tx=>appendCommercialRevision(tx,{tenant:tenant.id,domain:"campaigns",id:liveId,version:2,inactive:true,
      data,device:device.id,subject:"fixture",operationId:randomUUID(),request:{fixture:true}}));
    assert.equal((await call("/v1/public-local-ads/media/:hash")).status,404);
  }finally{await db.end();}
});
