import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright";
import { build } from "esbuild";

const owner=randomUUID(),listener=randomUUID(),token="x".repeat(43);
const station="/housemix-gateway/v1/stations/fixture";
const entry="/__interactivity_fixture";
const host=process.env.HOUSEMIX_TEST_ISOLATED_LOOPBACK==="true"?"127.0.0.2":"127.0.0.1";
const bundle=await build({
  write:false,bundle:true,format:"esm",logLevel:"silent",jsx:"automatic",
  alias:{"@":"./src"},loader:{".css":"empty",".png":"dataurl",".svg":"dataurl",".webp":"dataurl"},
  define:{"import.meta.env":JSON.stringify({VITE_HOUSEMIX_LISTENER_STATIONS:"fixture",
    VITE_SUPABASE_URL:"https://offline.invalid",VITE_SUPABASE_PUBLISHABLE_KEY:"blocked"}),
    "process.env.NODE_ENV":'"production"'},
  stdin:{resolveDir:process.cwd(),contents:`
        import React from "react";
        import {createRoot} from "react-dom/client";
        import {MemoryRouter} from "react-router-dom";
        import OttInteractivity from "./src/components/player/tv/OttInteractivity.tsx";
        import LocalVoteEntry from "./src/components/LocalVoteEntry.tsx";
        const page=new URLSearchParams(location.search).get("kind");
        createRoot(document.getElementById("root")).render(location.pathname==="/housemix-votar/fixture"
          ?React.createElement(LocalVoteEntry,{slug:"fixture"}):React.createElement(MemoryRouter,null,
          React.createElement(OttInteractivity,{page,owner:"${owner}",stationSlug:"fixture",title:"Fixture"})));
      `},
  plugins:[{name:"fixture-player-session",setup(plugin){
    plugin.onResolve({filter:/\/integrations\/supabase\/playerClient$/},()=>
      ({path:"client",namespace:"fixture"}));
    plugin.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:
      `export const playerSupabase={auth:{getSession:async()=>{throw Error("Cloud auth blocked")}}};`}));
  }}],
});
const server=createServer((req,res)=>{
  if(req.url==="/fixture.js"){
    res.setHeader("Content-Type","text/javascript");
    return res.end(bundle.outputFiles[0].contents);
  }
  if(req.url?.startsWith(entry+"?")||req.url==="/housemix-votar/fixture"){
    res.setHeader("Content-Type","text/html");
    return res.end('<!doctype html><div id="root"></div><script type="module" src="/fixture.js"></script>');
  }
  res.writeHead(404).end();
});
let browser;
try{
  server.listen(8080,host);
  await once(server,"listening");
  browser=await chromium.launch({channel:"chrome",headless:true});
  const page=await browser.newPage();
  page.setDefaultTimeout(12000);
  await page.route("**/*",route=>new URL(route.request().url()).hostname===host?route.fallback():route.abort());
  const failures=[];
  page.on("pageerror",error=>{failures.push(error.message);console.error(error.stack);});
  await page.addInitScript(({listener,token})=>{
    if(location.pathname==="/housemix-votar/fixture")return;
    sessionStorage.setItem("nexohub_player_session_user",listener);
    sessionStorage.setItem("housemix-listener:fixture:"+listener,JSON.stringify({token,expiresAt:new Date(Date.now()+60000).toISOString()}));
  },{listener,token});
  for(const kind of ["poll","battle","quiz"]){
    const id=randomUUID();
    let vote=null,requests=0;
    await page.route("**/housemix-gateway/**",async route=>{
      const request=route.request();
      const path=new URL(request.url()).pathname;
      if(path===station+"/listeners/active-"+kind){
        assert.equal(request.headers().authorization,"Bearer "+token);
        return route.fulfill({json:{userId:owner,[kind]:{id,title:"Atividade "+kind,choices:["Escolha A","Escolha B"],
          counts:vote===null?[0,0]:[0,1],myChoice:vote}}});
      }
      if(path===station+"/activities/"+id+"/votes"){
        assert.equal(request.headers().authorization,"Bearer "+token);
        assert.equal(request.method(),"POST");
        const {choice,operationId}=request.postDataJSON();
        assert.equal(choice,1);
        assert.match(operationId,/^[a-f0-9-]{36}$/);
        requests++;
        vote=choice;
        return route.fulfill({status:201,json:{activityId:id,choice}});
      }
      if(path===station+"/listeners/quiz-results/"+id)return route.fulfill({json:{userId:owner,result:{id,answer:"Escolha A"}}});
      return route.fulfill({status:404});
    });
    await page.goto("http://"+host+":8080"+entry+"?kind="+kind);
    await page.getByRole("heading",{name:"Atividade "+kind,exact:true}).waitFor();
    await page.getByRole("button",{name:/Escolha B/}).click();
    await page.getByText("Voto registrado.",{exact:true}).waitFor();
    await page.getByText("1 voto",{exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:/Escolha B/}).getAttribute("aria-pressed"),"true");
    assert.equal(requests,1);
    if(kind==="quiz"){
      await page.getByRole("button",{name:"Consultar resposta",exact:true}).click();
      await page.getByText("Resposta correta",{exact:true}).waitFor();
    }
    await page.unroute("**/housemix-gateway/**");
  }
  const guest=await browser.newPage();
  guest.setDefaultTimeout(12000);
  const invite=Buffer.from(JSON.stringify({tenant:randomUUID(),owner,listener,exp:Math.floor(Date.now()/1000)+120})).toString("base64url")+"."+"a".repeat(43);
  const guestToken="z".repeat(43);
  await guest.route("**/*",route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.hostname!==host)return route.abort();
    if(url.pathname===station+"/listeners/pair"){
      assert.deepEqual(req.postDataJSON(),{assertion:invite});
      return route.fulfill({json:{token:guestToken,expiresAt:new Date(Date.now()+60000).toISOString()}});
    }
    if(url.pathname===station+"/listeners/active-poll"){
      assert.equal(req.headers().authorization,"Bearer "+guestToken);
      return route.fulfill({json:{userId:owner,poll:{id:randomUUID(),title:"Guest activity",choices:["A","B"]}}});
    }
    return route.continue();
  });
  await guest.goto("http://"+host+":8080/housemix-votar/fixture");
  await guest.getByLabel("Convite da emissora").fill(invite);
  await guest.getByRole("button",{name:"Parear para votar"}).click();
  await guest.getByText("Guest activity").waitFor();
  assert.equal(await guest.evaluate(()=>sessionStorage.getItem("nexohub_player_session_user")),null);
  await guest.getByRole("button",{name:"Sair deste dispositivo"}).click();
  await guest.getByLabel("Convite da emissora").waitFor();
  console.log("PASS: isolated guest pairing without cloud identity");
  assert.deepEqual(failures,[]);
  console.log("PASS: actual OTT/audio panel confirmed votes and counters for poll, battle and quiz in Chromium with isolated Gateway responses");
}finally{
  await browser?.close();
  if(server.listening)await new Promise(resolve=>server.close(resolve));
}
