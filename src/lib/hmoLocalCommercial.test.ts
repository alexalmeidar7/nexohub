import { describe, expect, it, vi } from "vitest";
import { createHmoCommercialClient } from "./hmoLocalCommercial";

describe("HMO commercial browser transport",()=>{
  it("shares credentials for the Locutor projection and on-air music",async()=>{
    const send=vi.fn<typeof fetch>(async input=>{
      const url=String(input);
      const value=url.endsWith("/login")?{token:"local-session",user:{role:"operator"}}:
        url.endsWith("/binding")?{sourceOwner:"owner",slug:"station"}:
        url.endsWith("/programs")?{programs:[],presenters:[]}:
        url.endsWith("/music")?{cursor:"1",state:null,history:[]}:{rows:[],next:null,canWrite:true};
      return new Response(JSON.stringify(value));
    });
    const client=createHmoCommercialClient(send);
    expect(await client.login("local@example.test","fixture")).toMatchObject({locutorRole:"operator"});
    expect(await client.locutor("snapshot")).toEqual({programs:{programs:[],presenters:[]},
      promotions:{rows:[],next:null,canWrite:true},citations:{rows:[],next:null,canWrite:true},promoScreen:{rows:[],next:null,canWrite:true}});
    for(const domain of ["promo-screen","broadcast","studio-web"]){
      await client.request("commercial-list",domain);
      expect(send.mock.calls.at(-1)).toMatchObject([`/housemix-local-api/v1/programs/commercial/${domain}`,{method:"GET"}]);
      const id="6b52c014-151a-42da-ae04-180a8498a917";
      await client.request("commercial-save",{domain,id,expectedVersion:0,data:{}});
      expect(send.mock.calls.at(-1)).toMatchObject([`/housemix-local-api/v1/programs/commercial/${domain}/${id}`,{method:"PUT"}]);
    }
    const hidden=vi.spyOn(document,"hidden","get").mockReturnValue(false);
    let stop=()=>{};
    try{
      const result=await new Promise(resolve=>{stop=client.observeMusic(resolve);});
      expect(result).toMatchObject({cursor:"1",history:[]});
      expect(send.mock.calls.at(-1)).toMatchObject(["/housemix-local-api/v1/music",{headers:{"x-housemix-operator-session":"local-session"}}]);
    }finally{stop();hidden.mockRestore();}
  });
  it("uses the local session for programme choices and catalogue reads, then discards it",async()=>{
    const send=vi.fn<typeof fetch>(async(input)=>{
      const url=String(input);
      const payload=url.endsWith("/login")?{token:"local-session"}:
        url.endsWith("/binding")?{sourceOwner:"owner",slug:"station"}:
        url.endsWith("/programs")?{programs:[{id:"p",data:{nome:"Programa",ativo:true}}]}:
        {rows:[],next:null,canWrite:true};
      return new Response(JSON.stringify(payload));
    });
    const client=createHmoCommercialClient(send);
    expect(await client.login("local@example.test","fixture")).toMatchObject({programs:[{id:"p",nome:"Programa"}]});
    const result=await client.request("commercial-list","promotions");
    expect(result).toMatchObject({rows:[],canWrite:true});
    expect(send.mock.calls.at(-1)?.[1]?.headers).toMatchObject({"x-housemix-operator-session":"local-session"});
    const id="6b4c0de1-3701-43e1-9e05-98110e3592eb";
    await client.request("write",{id,expected_version:1,program:{nome:"Editado"}});
    expect(send.mock.calls.at(-1)).toMatchObject(["/housemix-local-api/v1/programs/"+id,
      {method:"PUT",body:JSON.stringify({expected_version:1,program:{nome:"Editado"}})}]);
    await client.request("script-publish",{id,version:2});
    expect(send.mock.calls.at(-1)).toMatchObject(["/housemix-local-api/v1/programs/scripts/"+id+"/fm-xml",
      {method:"POST",body:JSON.stringify({version:2})}]);
    await client.request("interactivity",{method:"GET",path:"/changes?after=3&wait_ms=25000"});
    expect(send.mock.calls.at(-1)?.[0]).toBe("/housemix-local-api/v1/interactivity/changes?after=3&wait_ms=25000");
    await client.request.adsReport?.(id);
    expect(send.mock.calls.at(-1)?.[0]).toBe("/housemix-local-api/v1/programs/ads-report?campaign="+id);
    await client.music("catalog",{kind:"blocked",offset:50,limit:25});
    expect(send.mock.calls.at(-1)?.[0]).toBe("/housemix-local-api/v1/music/blocked?offset=50&limit=25");
    await client.music("import-curiosities",[]);
    expect(send.mock.calls.at(-1)).toMatchObject(["/housemix-local-api/v1/music/curiosities/import",
      {method:"POST",body:JSON.stringify({rows:[]})}]);
    await client.logout();
    await client.request("commercial-list","promotions");
    expect(send.mock.calls.at(-1)?.[1]?.headers).not.toHaveProperty("x-housemix-operator-session");
  });
  it("shares the login programme snapshot and one change request across studio consumers",async()=>{
    const snapshot={cursor:"3",programs:[],presenters:[]};
    const send=vi.fn<typeof fetch>(async input=>{
      const url=String(input);
      return new Response(JSON.stringify(url.endsWith("/login")?{token:"local-session"}:
        url.endsWith("/binding")?{sourceOwner:"owner",slug:"station"}:
        url.includes("/changes?")?{cursor:"3"}:snapshot));
    });
    const client=createHmoCommercialClient(send);
    await client.login("local@example.test","fixture");
    const broadcast=vi.fn(),scenes=vi.fn();
    const stopBroadcast=client.request.subscribePrograms!(broadcast);
    const stopScenes=client.request.subscribePrograms!(scenes);
    try{
      expect(broadcast).toHaveBeenCalledWith(snapshot);
      expect(scenes).toHaveBeenCalledWith(snapshot);
      expect(send.mock.calls.filter(([url])=>String(url).endsWith("/programs"))).toHaveLength(1);
      expect(send.mock.calls.filter(([url])=>String(url).includes("/programs/changes?"))).toHaveLength(1);
    }finally{stopBroadcast();stopScenes();await client.logout();}
  });

});
