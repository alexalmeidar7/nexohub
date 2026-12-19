import test from "node:test";
import assert from "node:assert/strict";
import {collectObjects} from "../activate-station.mjs";

const origin="https://storage.invalid",base=origin+"/storage/v1/object/";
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

