import type { LocalProgramsRequest } from "@/hooks/useLocalCommercial";
import type { LocalLocutorRequest } from "@/lib/localLocutor";
import type { LocalMusicSnapshot } from "@/lib/localMusicProjection";

export type HmoMusicSnapshot=LocalMusicSnapshot&{history:{id:string;artista:string;musica:string}[]};

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const domains=new Set(["citations","promotions","campaigns","ads-categories","presenters","clients","blitz","agenda","promo-screen","broadcast","studio-web","studio-images","teleprompters","vmix-connections","vmix-buttons","vmix-presets","station-profile","station-settings","ouvintes","sorteio-premios","sorteio-sorteios","sorteio-premio-programas","audience-history"]);
function poll(read:(signal:AbortSignal)=>Promise<void>, unavailable:()=>void, interval:number) {
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  async function loop(){
    let delay=interval;
    try {await read(controller.signal);}
    catch {if(!controller.signal.aborted)unavailable();delay=5000;}
    if(!controller.signal.aborted)timer=setTimeout(loop,delay);
  }
  void loop();
  return ()=>{controller.abort();clearTimeout(timer);};
}

export function createHmoCommercialClient(send = fetch) {
  let session: string | undefined;
  let locutorPrograms:unknown;
  async function call(route: string, method = "GET", body?: BodyInit, type?: string, signal?: AbortSignal, timeout=signal?26000:10000) {
    const controller=new AbortController();
    const abort=()=>controller.abort();
    signal?.addEventListener("abort",abort,{once:true});
    if(signal?.aborted)abort();
    const timer=setTimeout(abort,timeout);
    try{
      const result = await send("/housemix-local-api/v1/" + route, {
        method, body, signal:controller.signal, redirect:"error", cache:"no-store",
        headers:{"x-housemix-browser":"1",...(session?{"x-housemix-operator-session":session}:{}),...(type?{"Content-Type":type}:{})},
      });
      if(!result.ok)throw Error((await result.json().catch(()=>null))?.error ?? "local_hmo_unavailable");
      if(route==="programs/broadcast.xml"||route==="programs/studio-images.xml"||route.startsWith("programs/media/"))return await result.blob();
      return await result.json();
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort",abort);
    }
  }
  const json = (route:string,method?:string,data?:unknown) =>
    call(route,method,data===undefined?undefined:JSON.stringify(data),data===undefined?undefined:"application/json");
  type TeleprompterEvent={event:string;payload:Record<string,unknown>};
  const tpListeners=new Set<(event:TeleprompterEvent)=>void>();
  let stopTp:(()=>void)|undefined;
  const teleprompter={
    ensureActive:()=>json("programs/teleprompter-active","POST",{}),
    send:(event:TeleprompterEvent)=>json("programs/teleprompter-live","POST",event),
    subscribe(listener:(event:TeleprompterEvent)=>void){
      tpListeners.add(listener);
      let cursor:string|undefined,generation:string|undefined;
      stopTp??=poll(async signal=>{
        const query=cursor&&generation?"?"+new URLSearchParams({after:cursor,generation}):"";
        const result=await call("programs/teleprompter-live"+query,"GET",undefined,undefined,signal);
        if(signal.aborted)return;
        if(typeof result.cursor!=="string"||typeof result.generation!=="string"||!Array.isArray(result.events))
          throw Error("invalid_teleprompter_snapshot");
        cursor=result.cursor;generation=result.generation;
        for(const event of result.events as TeleprompterEvent[])tpListeners.forEach(fn=>fn(event));
      },()=>{cursor=undefined;generation=undefined;},500);
      return ()=>{
        tpListeners.delete(listener);
        if(!tpListeners.size){stopTp?.();stopTp=undefined;}
      };
    },
  };
  const request:LocalProgramsRequest = async (operation,value) => {
    if(operation==="interactivity-history"){
      const {kind,after}=value as {kind:string;after?:string};
      if(!["poll","battle","quiz"].includes(kind)||(after&&!uuid.test(after)))throw Error("invalid_interaction_history_page");
      return json("programs/interaction-history?"+new URLSearchParams({kind,...(after?{after}:{})}));
    }
    if(operation==="operator-session")return json("operators/session");
    if(operation==="interactivity"){
      const {method,path,body}=value as {method:string;path:string;body?:unknown};
      if(!["GET","PUT","POST"].includes(method)||!/^\/[a-z0-9_/?=&-]+$/.test(path))throw Error("invalid_interactivity_request");
      return method==="GET"?call("interactivity"+path,"GET",undefined,undefined,undefined,27000):json("interactivity"+path,method,body);
    }
    if(operation==="list")return json("programs");
    if(operation==="write"||operation==="script-save"||operation==="script-publish"){
      const {id,...payload}=value as {id?:string};
      if(!id||!uuid.test(id))throw Error("invalid_local_record");
      if(operation==="write")return json("programs/"+id,"PUT",payload);
      const path="programs/scripts/"+id;
      return operation==="script-save"?json(path,"PUT",payload):json(path+"/fm-xml","POST",payload);
    }
    if(operation==="script-list"){
      if(value!==undefined&&(typeof value!=="string"||!uuid.test(value)))throw Error("invalid_script_cursor");
      return json("programs/scripts"+(value?"?after="+value:""));
    }
    if(operation==="script-get"&&typeof value==="string"&&uuid.test(value))return json("programs/scripts/"+value);
    if(operation==="commercial-list"){
      if(typeof value!=="string"||!domains.has(value))throw Error("invalid_commercial_domain");
      const path="programs/commercial/"+value;
      const first=await json(path);
      let next=first.next;
      const rows=[...first.rows];
      const pageLimit=["presenters","agenda","blitz","clients"].includes(value)?100:40;
      for(let pages=1;next&&pages<pageLimit;pages++){
        const batch=await json(path+"?after="+encodeURIComponent(next));
        rows.push(...batch.rows);next=batch.next;
      }
      if(next)throw Error("commercial_catalogue_capacity");
      return {...first,rows};
    }
    if(operation==="commercial-save"){
      const {domain,id,...data}=value as {domain?:string;id?:string};
      if(!domain||!domains.has(domain)||!id||!uuid.test(id))throw Error("invalid_commercial_operation");
      return json(`programs/commercial/${domain}/${id}`,"PUT",data);
    }
    if(operation==="commercial-upload"){
      const {bytes,mime,domain}=value as {bytes?:Uint8Array<ArrayBuffer>;mime?:string;domain?:string};
      if(!bytes||!mime)throw Error("invalid_commercial_media");
      const query=domain==="campaigns"||domain==="presenters"||domain==="agenda"||domain==="promo-screen"||domain==="clients"||domain==="broadcast"||domain==="studio-images"||domain==="interactivity"?"?domain="+domain:"";
      return (await call("programs/commercial/media"+query,"POST",new Blob([bytes],{type:mime}),mime)).reference;
    }
    if(operation==="media"&&typeof value==="string"&&/^[a-f0-9]{64}$/.test(value)){
      const blob=await call("programs/media/"+value) as Blob;
      return new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result));
        reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(blob);
      });
    }
    throw Error("unsupported_hmo_operation");
  };
  request.adsReport = campaign => json("programs/ads-report"+(campaign?"?campaign="+encodeURIComponent(campaign):""));
  request.blitzHistory=()=>json("programs/blitz-history");
  request.studioScene=id=>{
    if(!uuid.test(id))throw Error("invalid_commercial_page");
    return json("programs/commercial/studio-web/"+id);
  };
  request.studioImagesXml=()=>call("programs/studio-images.xml");
  request.broadcastXml=()=>call("programs/broadcast.xml");
  request.scriptTicker=selected=>json("programs/scripts?"+new URLSearchParams({ticker:"1",...(selected?{selected}:{})}));
  request.expireBlitz=()=>json("programs/blitz-expiry","POST",{});
  request.googleCalendar=(operation,query)=>operation==="events"?
    json("agenda/google/events"+(query?"?"+query:"")):json("agenda/google/"+operation,"POST",{});
  request.findAgendaScript=async(program,airDate)=>{
    const query=new URLSearchParams({program,airDate});
    const result=await json("programs/scripts?"+query);
    if(!Array.isArray(result?.rows))throw Error("invalid_script_page");
    const id=result.rows.find((row:{data?:{inactive?:boolean}})=>!row.data?.inactive)?.id;
    if(typeof id==="string"&&uuid.test(id))return id;
  };
  request.mediaBlob = (hash,signal) => {
    if(!/^[a-f0-9]{64}$/.test(hash))return Promise.reject(Error("invalid_commercial_media"));
    return call("programs/media/"+hash,"GET",undefined,undefined,signal,15000);
  };
  const programListeners=new Set<(snapshot:unknown)=>void>();
  let stopPrograms:(()=>void)|undefined;
  let programSnapshot:{cursor:string}|undefined;
  function clearPrograms(){
    stopPrograms?.();
    stopPrograms=undefined;
    programSnapshot=undefined;
    programListeners.clear();
  }
  request.subscribePrograms=notify=>{
    programListeners.add(notify);
    if(programSnapshot)notify(programSnapshot);
    stopPrograms??=poll(async signal=>{
      const cursor=programSnapshot?.cursor;
      if(cursor!==undefined){
        const changes=await call("programs/changes?after="+encodeURIComponent(cursor)+"&wait_ms=24000","GET",undefined,undefined,signal);
        if(changes.cursor===cursor)return;
      }
      const snapshot=await call("programs","GET",undefined,undefined,signal);
      if(signal.aborted)return;
      if(typeof snapshot.cursor!=="string"||!Array.isArray(snapshot.programs))throw Error("invalid_program_snapshot");
      programSnapshot=snapshot;
      programListeners.forEach(listener=>listener(snapshot));
    },()=>{
      programSnapshot=undefined;
      programListeners.forEach(listener=>listener(null));
    },100);
    return ()=>{
      programListeners.delete(notify);
      if(!programListeners.size){stopPrograms?.();stopPrograms=undefined;programSnapshot=undefined;}
    };
  };
  request.subscribeScripts=notify=>{
    let cursor:string|undefined;
    return poll(async signal=>{
      const head=await call("programs/scripts/head","GET",undefined,undefined,signal);
      if(!signal.aborted&&head.cursor!==cursor){cursor=head.cursor;notify(head);}
    },()=>{cursor=undefined;notify(null);},5000);
  };
  const listeners = new Set<(value:{cursor:string}|null)=>void>();
  let stop: (()=>void)|undefined;
  function watch(notify:(value:{cursor:string}|null)=>void) {
    let cursor:string|undefined;
    return poll(async signal=>{
      const query=cursor===undefined?"":"?after="+encodeURIComponent(cursor);
      const next=(await call("programs/commercial/head"+query,"GET",undefined,undefined,signal)).cursor;
      if(typeof next!=="string"||!/^(0|[1-9]\d{0,18})$/.test(next))throw Error("invalid_commercial_cursor");
      if(signal.aborted)return;
      if(cursor!==next)notify({cursor:next});
      cursor=next;
    },()=>{cursor=undefined;notify(null);},100);
  }
  request.subscribeCommercial = notify => {
    listeners.add(notify);
    stop ??= watch(value => listeners.forEach(listener => listener(value)));
    return () => {
      listeners.delete(notify);
      if (!listeners.size) { stop?.(); stop=undefined; }
    };
  };
  const music:NonNullable<NonNullable<Window["houseMixDesktop"]>["localMusic"]> = async (operation,value) => {
    if(operation==="catalog"){
      const {kind,offset=0,limit=100}=value as {kind:string;offset?:number;limit?:number};
      const path=kind==="known"?"curiosities":kind==="missing"?"missing-curiosities":kind==="blocked"?"blocked":null;
      if(!path||!Number.isInteger(offset)||offset<0||offset>9999999||!Number.isInteger(limit)||limit<1||limit>100)
        throw Error("invalid_music_catalog_page");
      return json(`music/${path}?offset=${offset}&limit=${limit}`);
    }
    if(operation==="save-blocked")return json("music/blocked","PUT",value);
    if(operation==="save-curiosity")return json("music/curiosities","PUT",value);
    if(operation==="import-curiosities")return json("music/curiosities/import","POST",{rows:value});
    throw Error("unsupported_hmo_operation");
  };
  const locutor:LocalLocutorRequest=async(operation,value)=>{
    if(operation==="media"||operation==="interactivity")return request(operation,value);
    if(operation!=="snapshot")throw Error("unsupported_hmo_operation");
    const list=async(domain:"promotions"|"citations"|"promo-screen")=>{
      try{return await request("commercial-list",domain);}
      catch(error){if(String(error).includes("commercial_import_required"))return null;throw error;}
    };
    const [programs,promotions,citations,promoScreen]=await Promise.all([locutorPrograms??request("list"),list("promotions"),list("citations"),list("promo-screen")]);
    return {programs,promotions,citations,promoScreen};
  };
  function subscribeLocutor(listener:(value:{connected:boolean;changed?:boolean})=>void){
    let programsOnline=false,commercialOnline=false;
    const publish=(changed:boolean)=>listener({connected:programsOnline&&commercialOnline,changed});
    const offPrograms=request.subscribePrograms!(snapshot=>{
      programsOnline=Boolean(snapshot);
      locutorPrograms=snapshot??undefined;
      publish(programsOnline);
    });
    const offCommercial=request.subscribeCommercial!(snapshot=>{
      commercialOnline=Boolean(snapshot);
      if(commercialOnline)locutorPrograms=undefined;
      publish(commercialOnline);
    });
    return ()=>{offPrograms();offCommercial();locutorPrograms=undefined;};
  }
  function observeMusic(notify:(snapshot:HmoMusicSnapshot|null)=>void){
    let cursor:string|undefined;
    return poll(async signal=>{
      if(document.hidden)return;
      if(cursor!==undefined){
        const changes=await call("music/changes?after="+encodeURIComponent(cursor),"GET",undefined,undefined,signal);
        if(changes.cursor===cursor)return;
      }
      const snapshot=await call("music","GET",undefined,undefined,signal) as HmoMusicSnapshot;
      if(!/^(0|[1-9]\d{0,18})$/.test(snapshot.cursor)||!Array.isArray(snapshot.history))throw Error("invalid_music_snapshot");
      if(!signal.aborted&&snapshot.cursor!==cursor){cursor=snapshot.cursor;notify(snapshot);}
    },()=>{cursor=undefined;notify(null);},5000);
  }
  return {request,music,locutor,observeMusic,subscribeLocutor,teleprompter,
    async login(email:string,password:string){
      const result=await json("operators/login","POST",{email,password});
      if(typeof result.token!=="string")throw Error("invalid_local_session");
      clearPrograms();
      session=result.token;
      try {
        const [binding,snapshot]=await Promise.all([json("programs/binding"),json("programs")]);
        if(typeof binding.sourceOwner!=="string"||!Array.isArray(snapshot.programs))throw Error("invalid_hmo_binding");
        if(typeof snapshot.cursor==="string")programSnapshot=snapshot;
        return {owner:binding.sourceOwner,slug:String(binding.slug),locutorRole:result.user?.role==="viewer"?"viewer" as const:"operator" as const,
          musicWriter:["owner","admin","operator"].includes(result.user?.role),programs:snapshot.programs
          .filter((row:{data?:{ativo?:boolean;deleted_at?:string}})=>row.data?.ativo&&!row.data.deleted_at)
           .map((row:{id:string;data:{nome:string;estudio?:string;horario_inicio?:string}})=>({
            id:row.id,nome:row.data.nome,estudio:row.data.estudio,horario_inicio:row.data.horario_inicio,
          })) as {id:string;nome:string;estudio?:string;horario_inicio?:string}[]};
      }catch(error){await json("operators/logout","POST",{}).catch(()=>{});session=undefined;throw error;}
    },
    async logout(){try{if(session)await json("operators/logout","POST",{});}finally{session=undefined;locutorPrograms=undefined;clearPrograms();stopTp?.();stopTp=undefined;tpListeners.clear();}},
  };
}
