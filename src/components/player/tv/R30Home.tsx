import {useEffect,useRef,useState} from "react";
import {useTop,type Song} from "./R30Social";
import {useNavigate,useLocation} from "react-router-dom";
import {playerSupabase} from "@/integrations/supabase/playerClient";
import {artistPhoto} from "./r30Media";
import {setTvRadioStandby} from "./tvAudio";
import {Mic,ChevronLeft,ChevronRight} from "lucide-react";

type Clip={videoId:string;thumbnail:string;artist:string;title:string};
async function resolveQueue(user:string,songs:Song[]){
 const clips=new Map<Song,Clip>();
 for(const s of songs)if(s.videoId&&/^[a-zA-Z0-9_-]{11}$/.test(s.videoId))
  clips.set(s,{videoId:s.videoId,thumbnail:s.capa||"",artist:s.artista,title:s.titulo});
 songs=songs.filter(s=>!clips.has(s));
 if(!songs.length)return clips;
 const {data,error}=await playerSupabase.from("music_likes_youtube_cache" as any)
  .select("artista,titulo,video_id,thumbnail").eq("user_id",user).in("titulo",songs.map(s=>s.titulo));
 if(error)throw error;
 const cached=(data??[]) as unknown as {artista:string;titulo:string;video_id:string;thumbnail:string}[];
 const query=(s:Song)=>s.artista+" "+s.titulo;
 for(const s of songs){
  const hit=cached.find(c=>c.artista===s.artista&&c.titulo===s.titulo&&/^[a-zA-Z0-9_-]{11}$/.test(c.video_id));
  if(hit)clips.set(s,{videoId:hit.video_id,thumbnail:hit.thumbnail||s.capa||"",artist:s.artista,title:s.titulo});
 }
 const missing=songs.filter(s=>!clips.has(s));
 if(missing.length){
  const {data:found}=await playerSupabase.functions.invoke("youtube-search",{body:{queries:missing.map(query)}});
  for(const s of missing){
   const hit=found?.results?.find((r:{query:string})=>r.query===query(s));
   if(hit?.videoId&&/^[a-zA-Z0-9_-]{11}$/.test(hit.videoId))clips.set(s,{videoId:hit.videoId,thumbnail:hit.thumbnail||s.capa||"",artist:s.artista,title:s.titulo});
  }
 }
 return clips;
}
type Props={owner?:string|null;user?:string;enabled:boolean;program:string;presenter?:string|null;photo?:string|null;hours?:string;listen:()=>void;catalog:()=>void;guest:()=>void;inCatalog:boolean};
export function R30Home(p:Props){
 const navigate=useNavigate(),location=useLocation();
 const [index,setIndex]=useState(0),[hover,setHover]=useState(false),[focus,setFocus]=useState(false);
 const [visible,setVisible]=useState(!document.hidden);
 const swipeUntil=useRef(0);
 const start=useRef<number>(),request=useRef<Promise<Map<Song,Clip>>>();
 const [status,setStatus]=useState("");
 const {data:songs=[],isError,refetch}=useTop({owner:p.owner||"",user:p.user||""});
 const revision=JSON.stringify(songs);
 const first=songs[0],paused=!visible||!p.enabled||focus||hover||!!status||p.inCatalog;
 useEffect(()=>{const update=()=>setVisible(!document.hidden);document.addEventListener("visibilitychange",update);return()=>document.removeEventListener("visibilitychange",update)},[]);
 useEffect(()=>{if(paused)return;const id=setTimeout(()=>setIndex(i=>1-i),7000);return()=>clearTimeout(id)},[paused,index]);
 const serial=useRef(0);
 useEffect(()=>{request.current=undefined;setStatus("");return()=>{serial.current++}},[revision,p.inCatalog]);
 async function play(song:Song){
  if(!p.user||!p.owner||status==="Buscando clipe…")return;
  const token=++serial.current;
  setStatus("Buscando clipe…");
  try{
   const clips=await (request.current??=resolveQueue(p.user,songs));
   if(token!==serial.current)return;
   const chosen=clips.get(song);
   if(!chosen)throw Error();
   const queue=songs.flatMap(s=>clips.has(s)?[clips.get(s)!]:[]);
   setTvRadioStandby(true);
   navigate(location.pathname.replace(/\/$/,"")+"/watch?top10=1&vid="+encodeURIComponent(chosen.videoId),{state:{fromPath:location.pathname,top10Playlist:queue,ownerUserId:p.owner,r30Listener:p.user,r30FromCatalog:p.inCatalog}});
  }catch{if(token===serial.current){request.current=undefined;setStatus("Clipe indisponível. Tente novamente.");}}
 }
 const catalogRail=useRef<HTMLDivElement>(null);
 const moveRail=(dir:number)=>{const el=catalogRail.current;if(!el)return;const card=el.querySelector("button");el.scrollBy({left:dir*((card?.getBoundingClientRect().width||200)+20),behavior:"smooth"});};
 const [resolvedBackground,setResolvedBackground]=useState<{artist:string;url:string}|null>(null);
 const [focusedArtist,setFocusedArtist]=useState("");
 const artist=p.inCatalog&&focusedArtist&&songs.some(s=>s.artista===focusedArtist)?focusedArtist:first?.artista;
 const background=resolvedBackground?.artist===artist?resolvedBackground?.url:null;
 const clearBackground=()=>setResolvedBackground(old=>old?.artist===artist?null:old);
 useEffect(()=>{
  let active=true;
  if(!artist){setResolvedBackground(null);return;}
  void artistPhoto(artist,p.owner||"",p.user,true).then(url=>{if(active)setResolvedBackground(url?{artist,url}:null)});
  return ()=>{active=false};
 },[artist,p.inCatalog,p.owner,p.user]);
 if(p.inCatalog)return !p.user?null:<section className="r30-ranking r05-catalog-top">
  <div className="r05-catalog-backdrop" aria-hidden="true">{background&&<img key={background} src={background} alt="" onError={clearBackground}/>}</div>
  <header className="r05-catalog-heading"><strong className="r05-catalog-seal" aria-label="Seu Top 10"><span>SEU</span><b>TOP</b><i>10</i></strong><div className="r05-artist-list">{Array.from(new Set(songs.map(s=>s.artista))).reduce<string[][]>((rows,name,i)=>{if(i%3===0)rows.push([]);rows[rows.length-1].push(name);return rows},[]).map((row,i)=><span key={i}>{row.join("  |  ")}</span>)}</div></header>
  <h2>Sua playlist</h2>
  {isError?<button onClick={()=>void refetch()}>Tentar novamente</button>:!first?<p>Em Minha Rádio, abra Músicas curtidas para escolher suas músicas curtidas.</p>:<div className="r06-catalog-carousel"><button type="button" className="r06-catalog-arrow r06-prev" aria-label="Músicas anteriores" onClick={()=>moveRail(-1)}><ChevronLeft/></button><div ref={catalogRail} className="r05-catalog-rail" data-ott-scroll>{songs.map((s,i)=><button key={s.artista+"\u001f"+s.titulo} onMouseEnter={()=>setFocusedArtist(s.artista)} onFocus={()=>setFocusedArtist(s.artista)} onClick={()=>void play(s)}>
   {s.capa&&<img src={s.capa} alt="" loading="lazy"/>}<div className="r05-catalog-meta"><strong>#{i+1}</strong><span><b>{s.titulo}</b><small>{s.artista}</small></span></div></button>)}</div><button type="button" className="r06-catalog-arrow r06-next" aria-label="Próximas músicas" onClick={()=>moveRail(1)}><ChevronRight/></button></div>}<small role="status">{status}</small></section>;

 return <section className="r30-slides" aria-label="Destaques" data-index={index}
  onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)}
  onFocus={()=>setFocus(true)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setFocus(false)}}
  onClickCapture={e=>{if(e.detail&&performance.now()<swipeUntil.current){e.stopPropagation();e.preventDefault()}}}
  onTouchStart={e=>start.current=e.touches[0].clientX} onTouchEnd={e=>{const dx=e.changedTouches[0].clientX-(start.current??0);if(Math.abs(dx)>42){swipeUntil.current=performance.now()+450;setIndex(dx<0?1:0)}}}>
  <div className="r30-track">
   <button className="r30-card" disabled={!p.enabled} onMouseEnter={()=>setIndex(0)} onFocus={()=>setIndex(0)} onClick={p.listen}>
    {p.photo&&<img className="r30-presenter" src={p.photo} alt=""/>}
    <span className="r30-program"><span className="r30-label">NO AR</span><strong>{p.program}</strong>{p.hours&&<span>{p.hours}</span>}
    {p.presenter&&<span><Mic/>{p.presenter}</span>}
    </span>
   </button>
   <button className="r30-card r30-top" disabled={!p.enabled} onMouseEnter={()=>setIndex(1)} onFocus={()=>setIndex(1)} onClick={()=>!p.user?p.guest():first?void play(first):p.catalog()}>
    {background&&<img className="r30-photo" alt="" src={background} onError={clearBackground} key={background}/>}
    <strong className="r30-seal" aria-label="Seu Top 10"><small>S E U</small>TOP<b>10</b></strong>
    <span className="r30-selection">
      {first?<span className="r30-first">{first.capa&&<img src={first.capa} alt=""/>}<span><b>#1</b><strong>{first.titulo}</strong><span>{first.artista}</span></span></span>:<span>Sua playlist de músicas</span>}
      {status&&<small role="status">{status}</small>}
    </span>
   </button>
  </div>
  <div className="r30-bars">{["No ar","Seu Top 10"].map((name,i)=><button key={i} disabled={!p.enabled} aria-label={name} aria-current={index===i} onClick={()=>setIndex(i)}><i key={index} style={{transform:i<index?"scaleX(1)":"scaleX(0)",animation:!paused&&i===index?"r30-progress 7s linear forwards":"none"}}/></button>)}</div>
 </section>
}
