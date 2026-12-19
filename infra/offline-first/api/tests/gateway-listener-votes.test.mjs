import assert from "node:assert/strict";
import { test } from "node:test";
import { Writable } from "node:stream";
import { forwardListenerCover, forwardListenerVote, listenerUpstreams } from "../gateway-listener-votes.mjs";

test("votes are routed to the current plan with the station and epoch bound by the gateway", async () => {
  const id = "c7f85677-91d6-4c54-9b00-6a91f7ea5941";
  const station = {
    tenantId:id, current:{plan:"B",epoch:"2"}, votesInFlight:0,
    voteUpstreams:listenerUpstreams({A:"https://a.example", B:"https://b.example"}),
  };
  const stations = new Map([["radio-test",station]]);
  const req = {url:`/v1/stations/radio-test/activities/${id}/votes`,method:"POST",
    headers:{authorization:"Bearer " + "a".repeat(43)}};
  let result;
  const send = (status, payload) => { result = {status,payload}; };
  const read = async () => ({operationId:id,choice:0,tenantId:"ignored"});
  const upstream = async (url, options) => {
    assert.equal(url.origin,"https://b.example");
    assert.equal(options.redirect,"error");
    assert.equal(options.headers["x-housemix-vote-tenant"],id);
    assert.equal(options.headers["x-housemix-vote-epoch"],"2");
    assert.deepEqual(JSON.parse(options.body),{operationId:id,choice:0});
    return new Response(null,{status:201});
  };
  assert.equal(await forwardListenerVote(req,stations,read,send,upstream),true);
  assert.deepEqual(result,{status:201,payload:{activityId:id,choice:0}});
  assert.equal(station.votesInFlight,0);
  station.current={plan:"C",epoch:"3"};
  await forwardListenerVote(req,stations,read,send,()=>assert.fail("No upstream for plan C"));
  assert.equal(result.status,503);
  assert.throws(()=>listenerUpstreams({A:"http://bad.example"}),/invalid_listener_upstreams/);
});

test("the poll cover follows the active authority and rejects a stale upstream response", async () => {
  const sha="a".repeat(64);
  const station={current:{plan:"B",epoch:"2"},tenantId:"station-tenant",
    votesInFlight:0,voteUpstreams:listenerUpstreams({B:"https://b.example"})};
  const stations=new Map([["radio-test",station]]);
  const req={url:"/v1/stations/radio-test/listeners/active-poll/cover/"+sha,method:"GET"};
  const chunks=[];
  const res=new Writable({write(chunk,encoding,callback){chunks.push(chunk);callback();}});
  res.writeHead=(status,headers)=>{
    assert.equal(status,200);
    assert.equal(headers["Content-Type"],"image/png");
  };
  const send=()=>assert.fail("Cover should stream as an image");
  await forwardListenerCover(req,res,stations,send,async(url,options)=>{
    assert.equal(url.href,"https://b.example/v1/listeners/active-poll/cover/"+sha);
    assert.equal(options.headers["x-housemix-vote-tenant"],station.tenantId);
    assert.equal(options.headers["x-housemix-vote-epoch"],"2");
    return new Response("image bytes",{headers:{"content-type":"image/png"}});
  });
  assert.equal(Buffer.concat(chunks).toString(),"image bytes");
  let status;
  await forwardListenerCover(req,{writeHead:()=>assert.fail("Stale cover streamed")},stations,value=>{status=value;},async()=>{
    station.current={plan:"C",epoch:"3"};
    return new Response("stale",{headers:{"content-type":"image/png"}});
  });
  assert.equal(status,503);
  assert.equal(station.votesInFlight,0);
});

test("activity manifests select the requested kind and bind the configured owner", async () => {
  const station={current:{plan:"C",epoch:"3"},tenantId:"station-tenant",ownerId:"station-owner",
    votesInFlight:0,voteUpstreams:listenerUpstreams({C:"https://c.example"})};
  const stations=new Map([["radio-test",station]]);
  const routes=[...["poll","battle","quiz"].map(kind=>["/listeners/active-"+kind,kind]),
    ["/listeners/quiz-results/c7f85677-91d6-4c54-9b00-6a91f7ea5941","result"]];
  for(const [path,kind] of routes){
    let reply;
    assert.equal(await forwardListenerVote({url:"/v1/stations/radio-test"+path,method:"GET",headers:{}},
      stations,()=>assert.fail("GET has no body"),(status,body)=>{reply={status,body};},async(url,options)=>{
        assert.equal(url.href,"https://c.example/v1"+path);
        assert.equal(options.headers["x-housemix-vote-epoch"],"3");
        return Response.json({[kind]:null,userId:"upstream-owner"});
      }),true);
    assert.deepEqual(reply,{status:200,body:{[kind]:null,userId:"station-owner"}});
  }
});
