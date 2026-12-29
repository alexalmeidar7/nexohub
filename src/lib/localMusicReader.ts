import { parseAnyAutomationFile } from "@/lib/automationFileParser";
import { isJornalFmTxtPayload, jornalFmTxtToPseudoXml } from "@/lib/jornalFmTxt";
import { isCulturaFmXmlPayload, culturaFmXmlToPseudoXml } from "@/lib/culturaFmXml";
import { parseHorarioToTimestamp } from "@/lib/musicStorageKeys";
import { musicKey, sourceStartMs } from "@/lib/musicAuthority";

export type LocalTrack = { start_ms:number; artista:string; musica:string; duration_seconds:number; cover:string };
export type Observation = { key:string; start:number; explicit:number };
export type SourceRead = { content:string; lastModified:number; changed?:boolean };

// No cloud dependency. Reuse the production automation formats, but do not
// interpret malformed or partially-written XML as a valid TXT track.
export function observeLocalTrack(owner:string,source:SourceRead,previous:Observation|null,now=Date.now()){
  const raw=source.content.trim();
  if(!raw)return null;
  if(raw.startsWith("<")){
    const doc=new DOMParser().parseFromString(raw.replace(/<\?xml[^?]*\?>\s*/i,""),"application/xml");
    if(doc.querySelector("parsererror"))throw Error("Arquivo de automação incompleto");
  }
  const text=isJornalFmTxtPayload(owner,raw)?jornalFmTxtToPseudoXml(raw):
    isCulturaFmXmlPayload(owner,raw)?culturaFmXmlToPseudoXml(raw):raw;
  const parsed=text?parseAnyAutomationFile(text):null;
  if(!parsed)return null;
  const artista=parsed.isStopped?"":parsed.artista.trim(),musica=parsed.isStopped?"":parsed.titulo.trim();
  if(!parsed.isStopped&&(!artista||!musica||artista==="Desconhecido"||musica==="Sem título"))return null;
  if(artista.length>500||musica.length>500)throw Error("Metadados da automação excedem o limite");
  const key=musicKey(artista,musica);
  const explicit=sourceStartMs(parseHorarioToTimestamp(parsed.horario));
  let credible=explicit&&explicit<=now+5000&&now-explicit<43200000?explicit:0;
  const minRepeat=Math.max(30000,Math.min(120000,(parsed.duracao||180)*750));
  if(previous&&key===previous.key&&(!credible||credible<previous.start+minRepeat))return null;
  const mtime=sourceStartMs(source.lastModified);
  const observed=mtime&&mtime<=now+5000?mtime:now;
  // Another song in a file just written, with an earlier time: the clock of the automation computer is late. The file's own time counts.
  if(previous&&credible&&credible<=previous.start&&key!==previous.key&&mtime>previous.start)credible=0;
  // Never fabricate a newer timestamp for a demonstrably old automation record.
  if(previous&&credible&&credible<=previous.start)return null;
  if(previous&&!credible&&mtime&&mtime<previous.start)return null;
  const start=credible||Math.max(observed,(previous?.start??0)+1);
  if(start>now+5000)throw Error("Horário da automação incompatível");
  const track:LocalTrack={start_ms:start,artista,musica,duration_seconds:Math.min(86400,Math.max(0,Math.round(parsed.duracao||0))),
    // Remote image fetching is intentionally not enabled in the offline pilot.
    cover:""};
  return {track,observation:{key,start,explicit:credible}};
}

export function startLocalMusicReader({owner,read,enqueue,load,save,onError,onCapture,interval=1500}:{
  owner:string;read:()=>Promise<SourceRead|null>;enqueue:(track:LocalTrack)=>Promise<unknown>;
  load:()=>Observation|null;save:(observation:Observation)=>void;onError:(error:unknown)=>void;
  onCapture?:(track:LocalTrack)=>void;interval?:number;
}){
  let stopped=false,running=false,pending=false,timer:ReturnType<typeof setTimeout>|undefined;
  let previous=load();
  let candidate:ReturnType<typeof observeLocalTrack>=null;
  const tick=async()=>{
    if(stopped)return;
    if(running){pending=true;return;}
    running=true;
    try{
      // Retry the identical candidate after a failed local persistence; never
      // abandon a track just because the source file advanced in the meantime.
      if(!candidate){
        const source=await read();
        if(stopped)return;
        if(source)candidate=observeLocalTrack(owner,source,previous);
      }
      if(candidate&&!stopped){
        await enqueue(candidate.track);
        previous=candidate.observation;
        save(previous);
        onCapture?.(candidate.track);
        candidate=null;
      }
    }catch(error){if(!stopped)onError(error);}
    finally{
      running=false;
      if(!stopped){const delay=pending?0:interval;pending=false;timer=setTimeout(()=>void tick(),delay);}
    }
  };
  void tick();
  return {refresh(){clearTimeout(timer);void tick();},stop(){stopped=true;clearTimeout(timer);}};
}
