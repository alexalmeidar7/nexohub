import test from "node:test";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {collectObjects} from "../activate-station.mjs";

const origin="https://storage.invalid",base=origin+"/storage/v1/object/";
test("reabre o arquivo local por SHA sem nova consulta e recusa corrupção do mesmo tamanho",async()=>{
  const url=base+"public/images/x.png";
  const data=Buffer.from([1,2,3]);
  const sha=createHash("sha256").update(data).digest("hex");
  let downloads=0,reads=0;
  const objects=await collectObjects([url,url],{origin},()=>{},async()=>sha,
    async()=>{downloads++;return new Response(data)},
    async id=>{reads++;assert.equal(id,sha);return data});
  assert.equal(reads,0);
  assert.deepEqual(Buffer.from(await (await objects.fetchObject(url)).arrayBuffer()),data);
  data[0]=4;
  await assert.rejects(objects.fetchObject(url),/archive/);
  assert.equal(downloads,1);
  assert.equal(reads,2);
});
test("acervo incorpora HTML e JSON, deduplica e mantém autenticação no host de origem",async()=>{
  const url=base+"public/a/img.png";
  const requests=[];
  const snapshot={html:'<img src="'+url+'?v=2"><img src="https://outside.invalid/a">',
    extra:JSON.stringify([url,base+"sign/files/a.mp3?token=private"])};
  const result=await collectObjects(snapshot,{origin,accessToken:"test"},()=>{},async b=>b.length,async(u,o)=>{
    requests.push([u,o.headers.authorization]);
    return new Response(new Uint8Array([1,2,3]));
  });
  assert.deepEqual(requests,[[url,undefined],[base+"authenticated/files/a.mp3","Bearer test"]]);
  assert.equal((await result.fetchObject(url)).headers.get("content-length"),"3");
  assert.equal(result.manifest.length,2);
});
test("bloqueia mídia parcial, vazia ou com comprimento divergente",async()=>{
  for(const response of [new Response("a",{status:206}),new Response(""),new Response("a",{headers:{"content-length":"5"}})]){
    await assert.rejects(collectObjects([base+"public/a/b"],{origin},()=>{},()=>assert.fail(),async()=>response),/media/);
  }
});

test("foreign storage blocks activation before any download",async()=>{
  const old="https://former.supabase.co/storage/v1/object/sign/assets/x";
  for(const link of [old,JSON.stringify({html:"<img src='"+old+"'>"}),old.replaceAll("/","\\/")]){
    let requests=0;
    await assert.rejects(collectObjects([base+"public/a/b",link],{origin},()=>{},()=>{},async()=>{requests++}),/media/);
    assert.equal(requests,0);
  }
});
