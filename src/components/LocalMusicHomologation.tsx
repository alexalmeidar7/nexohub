import { useEffect,useRef,useState } from "react";
import { localErrorText } from "@/lib/localErrorText";
import LocalMusicCatalog from "./LocalMusicCatalog";
import LocalMusicBlocked from "./LocalMusicBlocked";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {publishLocalMusicProjection,clearLocalMusicProjection,type LocalMusicSnapshot} from "@/lib/localMusicProjection";
import { startLocalMusicReader,type Observation } from "@/lib/localMusicReader";

type Config={owner:string;sourceOwner:string;operational?:boolean;slug?:string};
type Login={owner:string;role:string;writer:boolean;editor?:boolean};
type Snapshot=LocalMusicSnapshot&{history:{id:string;start_ms:string;artista:string;musica:string}[]};
type Status={connected:boolean;pending:number|null;blocked:boolean;error:string|null};
const message=(error:unknown)=>error instanceof Error?error.message:String(error);

// stationSession: the House Mix login already signed in; this panel opens with that session and never asks again.
export default function LocalMusicHomologation({operational=false,expectedOwner,autoStart=false,stationSession=false,onReady}:{onReady?:()=>void;operational?:boolean;expectedOwner?:string|null;autoStart?:boolean;stationSession?:boolean}={}){
  const desktop=window.houseMixDesktop;
  const [config,setConfig]=useState<Config|null>(null),[email,setEmail]=useState(""),[password,setPassword]=useState("");
  const [login,setLogin]=useState<Login|null>(null),[snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [status,setStatus]=useState<Status|null>(null),[source,setSource]=useState(""),[error,setError]=useState("");
  const [busy,setBusy]=useState(false),[reader,setReader]=useState(false);
  const [xml,setXml]=useState<{path:string;ok:boolean}|null>(null);
  const active=useRef(false),stationTried=useRef(false);
  const [stationTry,setStationTry]=useState(0);
  useEffect(()=>{
    let mounted=true;active.current=true;
    void desktop?.localMusic?.("status").then(value=>{if(mounted){if(value){const next=value as Config;if(operational&&(!next.operational||next.sourceOwner!==expectedOwner))setError("Emissora local não autorizada.");else setConfig(next);}else setError("Piloto local de Música desativado");}}).catch(e=>{if(mounted)setError(message(e));});
    const off=desktop?.onLocalMusic?.(value=>{if(mounted)setSnapshot(value as Snapshot|null);});
    const offStatus=desktop?.onLocalMusicStatus?.(value=>{if(mounted){const s=value as Status|null;setStatus(s);if(s?.error==="invalid_local_session"){setReader(false);setLogin(null);setSnapshot(null);
      // The station signs in again by itself: the song and its XML never wait for someone to reopen the program.
      void desktop.localMusic?.("logout").catch(()=>{}).then(()=>{if(mounted){stationTried.current=false;setStationTry(n=>n+1);}});}}});
    const offXml=desktop?.onLocalMusicXmlStatus?.(value=>{if(mounted)setXml(value);});
    return()=>{mounted=false;active.current=false;off?.();offStatus?.();offXml?.();void desktop?.localMusic?.("logout").catch(()=>{});};
  },[desktop,operational,expectedOwner]);
  useEffect(()=>{
    if(!config||!login?.writer||!desktop)return;
    let mounted=true,timer:ReturnType<typeof setTimeout>|undefined;
    const check=()=>void desktop.getLocalMusicSource?.(config.sourceOwner).then(value=>{
      if(!mounted)return;
      if(value?.configured){setSource(value.name);if(autoStart)setReader(true);}
      // The file is chosen in the Música no Ar screen: start reading as soon as it is.
      else if(autoStart)timer=setTimeout(check,3000);
    }).catch(e=>{if(mounted)setError(message(e));});
    check();
    return()=>{mounted=false;clearTimeout(timer);};
  },[config,login,desktop,autoStart]);
  // The Música no Ar screen opens on every computer; only the principal reads the automation file.
  useEffect(()=>{if(login)onReady?.();},[login,onReady]);
  useEffect(()=>{
    if(!config||!login?.writer||!reader||!desktop?.readLocalMusicSource||!desktop.localMusic)return;
    const storageKey=(operational?"housemix:music-operational:observation:":"housemix:music-homologation:observation:")+config.owner+":"+config.sourceOwner;
    const service=startLocalMusicReader({
      owner:config.sourceOwner,
      read:async()=>{const value=await desktop.readLocalMusicSource!(config.sourceOwner);return value&&typeof value.content==="string"?{content:value.content,lastModified:value.lastModified,changed:value.changed}:null;},
      enqueue:track=>desktop.localMusic!("enqueue",track),
      load:()=>{try{const value=JSON.parse(localStorage.getItem(storageKey)||"null") as Observation|null;
        return value&&typeof value.key==="string"&&Number.isSafeInteger(value.start)?value:null;}catch{return null;}},
      save:value=>localStorage.setItem(storageKey,JSON.stringify(value)),
      onError:e=>setError(message(e)),onCapture:()=>setError(""),
    });
    const off=desktop.onLocalMusicChanged?.(id=>{if(id===config.sourceOwner)service.refresh();});
    return()=>{off?.();service.stop();};
  },[config,login,reader,desktop,operational]);
  useEffect(()=>{
    if(!operational||!expectedOwner)return;
    if(login)publishLocalMusicProjection(expectedOwner,snapshot);
    else clearLocalMusicProjection(expectedOwner);
  },[operational,expectedOwner,login,snapshot]);
  useEffect(()=>()=>{if(operational&&expectedOwner)clearLocalMusicProjection(expectedOwner);},[operational,expectedOwner]);
  async function signIn(station=false){
    if(!desktop?.localMusic||busy)return;
    setBusy(true);setError("");
    try{
      // The station's database may still be starting when the window opens: a few quiet retries first.
      let result:Login|undefined;
      for(let attempt=0;;attempt++){
        try{result=await desktop.localMusic("login",station?{station:true}:{email,password}) as Login;break;}
        catch(e){if(!station||/local_sign_in_required|invalid_local_session/.test(message(e))||!active.current)throw e;
          await new Promise(r=>setTimeout(r,attempt<20?3000:15000));}
      }
      if(active.current)setLogin(result!);else await desktop.localMusic("logout");
    }catch(e){setError(station?"Não foi possível abrir a Música no Ar. Tente de novo.":message(e));}finally{setBusy(false);setPassword("");}
  }
  useEffect(()=>{
    if(!stationSession||!config||login||stationTried.current)return;
    stationTried.current=true;void signIn(true);
  },[stationSession,config,login,stationTry]);
  async function choose(){
    if(!config||!desktop?.pickLocalMusicSource)return;
    try{const value=await desktop.pickLocalMusicSource(config.sourceOwner);if(value?.configured)setSource(value.name);}
    catch(e){setError(message(e));}
  }
  async function signOut(){
    setReader(false);setLogin(null);setSnapshot(null);setStatus(null);setXml(null);
    try{await desktop?.localMusic?.("logout");}catch(e){setError(message(e));}
  }
  return <main className="mx-auto max-w-4xl p-6 space-y-5">
    <h1 className="text-xl font-semibold">{operational?"Música no Ar":"Música no Ar — homologação local"}</h1>
    {!operational&&<p className="text-sm text-muted-foreground">Ambiente isolado • PostgreSQL local • Rede externa bloqueada</p>}
    {error&&<p role="alert" className="text-sm text-destructive">{localErrorText(error)}</p>}
    {!login&&stationSession?<div className="space-y-3">
      {busy||!error?<p role="status" className="text-sm text-muted-foreground">Abrindo a Música no Ar…</p>:
        <Button type="button" onClick={()=>void signIn(true)}>Tentar de novo</Button>}
    </div>:!login?<form className="space-y-3 max-w-sm" onSubmit={e=>{e.preventDefault();void signIn();}}>
      <Input aria-label="E-mail local" type="email" value={email} onChange={e=>setEmail(e.target.value)} required />
      <Input aria-label="Senha local" type="password" value={password} onChange={e=>setPassword(e.target.value)} required />
      <Button type="submit" disabled={!config||busy}>Entrar</Button>
    </form>:<>
      <div className="flex gap-3 items-center flex-wrap"><span>{status?.connected?(operational?"Conectado":"Realtime conectado"):"Aguardando conexão local"}</span>
      {!operational&&<span>Fila: {status?.pending??"—"}</span>}<Button variant="outline" onClick={()=>void signOut()}>Sair</Button></div>
      {status?.blocked&&<p role="alert">Fila preservada. Revisão necessária: {localErrorText(String(status.error??""))}</p>}
      {login.writer&&<div className="flex gap-2 items-center flex-wrap">
        <Button variant="outline" disabled={reader} onClick={()=>void choose()}>Selecionar arquivo de automação</Button>
        <span>{source||"Nenhum arquivo"}</span><Button disabled={!source} onClick={()=>setReader(v=>!v)}>{reader?"Parar leitura":"Iniciar leitura"}</Button>
      </div>}
      {xml&&<div className="text-sm break-all"><p>{xml.ok?"XML local disponível":"Falha na gravação do XML"}</p><code>{xml.path}</code></div>}
      <section className="border rounded-md p-4"><p className="text-sm text-muted-foreground">Tocando agora</p>
        <h2 className="text-xl">{snapshot?.state?.musica||"Sem música"}</h2><p>{snapshot?.state?.artista}</p>
        {snapshot?.state?.curiosity&&<p className="mt-3">{snapshot.state.curiosity}</p>}
      </section>
      <section><h2 className="font-semibold mb-2">Últimas 50 músicas</h2>
        {snapshot?.history.map(row=><div key={row.id} className="border-b py-2 text-sm">{row.artista} — {row.musica}</div>)}
      </section>
      {desktop?.localMusic&&<><LocalMusicCatalog call={desktop.localMusic} writer={login.editor??login.writer}/><LocalMusicBlocked call={desktop.localMusic} writer={login.editor??login.writer}/></>}
    </>}
  </main>;
}
