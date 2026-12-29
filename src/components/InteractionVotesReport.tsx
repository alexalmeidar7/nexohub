import { stationZone } from "@/lib/stationZone";
import { useEffect, useMemo, useState } from "react";
import { useReportsData } from "@/lib/reportsData";
import jsPDF from "jspdf";
import { Download, RefreshCw } from "lucide-react";
import { getBrasiliaDateTime } from "@/lib/scheduledItemUtils";
import { finishedVotes, activeVote, previousDay } from "@/lib/interactionHistory";

type Choice = { label: string; image?: string; votes: number; artist?: string };
type EventRow = { id: string; title: string; date: string; start: string; end: string; choices: Choice[] };
const day = () => { const p = new Intl.DateTimeFormat("en-CA", {timeZone: stationZone(),year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()); return ["year","month","day"].map(k=>p.find(v=>v.type===k)?.value||"").join("-"); };
const total = (row: EventRow) => row.choices.reduce((n, c) => n + c.votes, 0);
const pct = (count: number, n: number) => n ? (100*count/n).toLocaleString("pt-BR",{maximumFractionDigits:1}) : "0";
const winner = (r: EventRow) => {
  const n = total(r);
  if (!n) return "Sem votos";
  const max = Math.max(...r.choices.map(c=>c.votes));
  const best = r.choices.filter(c=>c.votes===max);
  return best.length > 1 ? "Empate" : best[0].label;
};

export default function InteractionVotesReport({userId,kind,search}:{userId:string;kind:"poll"|"battle";search:string}) {
  const {client:supabase,local}=useReportsData();
  const [start,setStart] = useState(()=>new Date(Date.parse(day()+"T00:00:00Z")-365*86400000).toISOString().slice(0,10));
  const [end,setEnd] = useState(day);
  const [version,setVersion] = useState(0);
  const [rows,setRows] = useState<EventRow[]>([]);
  const [liveRows,setLiveRows]=useState<EventRow[]>([]);
  const [liveError,setLiveError]=useState(false);
  const [liveLoading,setLiveLoading]=useState(true);
  useEffect(()=>{let stopped=false;let timer:number;setLiveRows([]);setLiveLoading(true);const refresh=async()=>{try{const today=day();const {data,error}=await (supabase.rpc as any)("housemix_interaction_vote_report",{p_radio_id:userId,p_kind:kind,p_start:previousDay(today),p_end:today});if(error||!Array.isArray(data))throw error||Error("Formato inválido");if(!stopped){setLiveRows(data);setLiveError(false);}}catch{if(!stopped)setLiveError(true);}finally{if(!stopped){setLiveLoading(false);timer=window.setTimeout(refresh,10000);}}};if(userId)void refresh();return()=>{stopped=true;clearTimeout(timer);};},[userId,kind]);
  const {today,currentTime}=getBrasiliaDateTime();
  const active=activeVote(liveRows,today,currentTime);
  const [status,setStatus] = useState<"loading"|"ok"|"error">("loading");
  const [message,setMessage] = useState("");
  useEffect(()=>{
    let cancelled = false;
    if(!userId || !start || !end || start>end){setRows([]);setStatus("error");setMessage("Selecione um período válido.");return;}
    setStatus("loading");setRows([]);setMessage("");
    const timer = window.setTimeout(()=>{
      void (async()=>{
        try {
          const {data,error}=await (supabase.rpc as any)("housemix_interaction_vote_report",{p_radio_id:userId,p_kind:kind,p_start:start,p_end:end});
          if(error)throw error;
          if(!Array.isArray(data))throw new Error("Formato inválido");
          if(cancelled)return;
          const archived=await Promise.resolve((supabase.from("housemix_interaction_history" as any) as any).select("row_data").eq("user_id",userId).eq("kind",kind).order("ended_at",{ascending:false}).limit(30)).catch((error:unknown)=>({data:null,error}));
          if(cancelled)return;
          const stored:EventRow[]=!archived.error&&Array.isArray(archived.data)?archived.data.map((r:any)=>r.row_data).filter((r:any)=>r&&typeof r.id==="string"&&Array.isArray(r.choices)):[];
          if(archived.error)console.warn("[Relatórios] Histórico consolidado ainda indisponível",archived.error.message);
          setRows([...new Map<string,EventRow>([...data,...stored].map((r:EventRow)=>[r.id,r] as [string,EventRow])).values()]);setStatus("ok");
        } catch(e:any) {
          if(cancelled)return;
          console.warn("[Relatórios] Votos indisponíveis", e?.message);
          setStatus("error");setMessage(local?"Não foi possível ler o banco da rádio agora. Toque em Atualizar.":"Não foi possível consultar os votos reais. Verifique a migration autorizada, a conta da emissora e a conexão. Nenhum resultado foi estimado.");
        }
      })();
    },250);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[userId,kind,start,end,version]);
  const filtered=useMemo(()=>finishedVotes([...new Map([...rows,...liveRows].filter(r=>r.date>=start&&r.date<=end).map(r=>[r.id,r])).values()],today,currentTime).filter(r=>[r.title,...r.choices.flatMap(c=>[c.label,c.artist||""])].join(" ").toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR").trim())),[rows,liveRows,search,start,end,today,currentTime]);
  const sum=filtered.reduce((n,r)=>n+total(r),0);
  function exportPdf(){
    const pdf=new jsPDF();let y=20;
    const line=(s:string,bold=false)=>{pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(bold?11:9);for(const l of pdf.splitTextToSize(s,180)){if(y>280){pdf.addPage();y=16;}pdf.text(l,14,y);y+=5;}};
    line(kind==="poll"?"HOUSE MIX - ENQUETES":"HOUSE MIX - BATALHA MUSICAL",true);
    line(`${start} a ${end} | ${filtered.length} registros | ${sum} votos válidos`);y+=4;
    filtered.forEach(r=>{line(`${r.date} ${r.start} - ${r.end} | ${r.title}`,true);const n=total(r);r.choices.forEach(c=>line(`${c.label}${c.artist?` - ${c.artist}`:""}: ${c.votes} votos (${pct(c.votes,n)}%)`));line(`Resultado: ${winner(r)}`);y+=4;});
    pdf.save(`housemix-${kind}-${start}-${end}.pdf`);
  }
  return <div className="space-y-4 text-slate-900">
    <section className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="mb-3 text-xs font-bold uppercase text-slate-700">{kind==="poll"?"Enquete atual":"Batalha atual"}</h3>{liveLoading?<p className="text-sm text-slate-500">Consultando votação atual…</p>:liveError?<p className="text-sm text-amber-800">Não foi possível consultar a votação atual.</p>:active?<><span className="rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white">NO AR</span><p className="my-3 font-bold text-slate-900">{active.title}</p>{active.choices.map((choice,i)=><div key={i} className="my-2 text-sm text-slate-900"><div className="flex justify-between gap-2"><span>{choice.label}{choice.artist?" — "+choice.artist:""}</span><b>{choice.votes} · {pct(choice.votes,total(active))}%</b></div><div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#0055ff]" style={{width:`${total(active)?100*choice.votes/total(active):0}%`}}/></div></div>)}</>:<p className="text-sm text-slate-600">{kind==="poll"?"Ops, nenhuma enquete acontecendo agora":"Ops, nenhuma batalha acontecendo agora"}</p>}</section>
    <section aria-labelledby="housemix-finished-votes-heading" className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
    <h3 id="housemix-finished-votes-heading" className="text-sm font-bold uppercase text-slate-900">{kind==="poll"?"ENQUETES REALIZADAS":"BATALHAS REALIZADAS"}</h3>
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <label className="grid gap-1 text-[10px] font-bold uppercase text-slate-500">De<input type="date" value={start} max={end} onChange={e=>setStart(e.target.value)} className="h-9 rounded-lg border bg-white px-3 text-xs"/></label>
      <label className="grid gap-1 text-[10px] font-bold uppercase text-slate-500">Até<input type="date" value={end} min={start} max={day()} onChange={e=>setEnd(e.target.value)} className="h-9 rounded-lg border bg-white px-3 text-xs"/></label>
      <button type="button" onClick={()=>setVersion(v=>v+1)} disabled={status==="loading"} className="inline-flex h-9 items-center gap-2 rounded-lg border bg-white px-3 text-xs font-bold text-blue-600 disabled:opacity-40"><RefreshCw size={14}/> Atualizar</button>
      <button type="button" onClick={exportPdf} disabled={status!=="ok"||!filtered.length} className="ml-auto inline-flex h-9 items-center gap-2 rounded-lg bg-[#0055ff] px-4 text-xs font-bold text-white disabled:opacity-40"><Download size={14}/> Exportar PDF</button>
    </div>
    {status==="loading" ? <p role="status" className="p-8 text-center text-sm text-slate-500">Carregando votos…</p> : status==="error" ? <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">{message}</p> : <>
      <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl bg-blue-50 p-4"><p className="text-xs text-slate-500">Últimos registros (máx. 30)</p><b className="text-2xl text-blue-700">{filtered.length}</b></div><div className="rounded-xl bg-blue-50 p-4"><p className="text-xs text-slate-500">Votos válidos</p><b className="text-2xl text-blue-700">{sum.toLocaleString("pt-BR")}</b></div></div>
      {!filtered.length && <p className="p-8 text-center text-sm text-slate-500">Nenhum registro encontrado no período.</p>}
      {filtered.map(r=>{const n=total(r);return <article key={r.id} className="space-y-3 rounded-xl border border-slate-200 p-4"><header className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-[10px] font-bold text-slate-500">{r.date.split("-").reverse().join("/")} · {r.start} – {r.end}</p><h3 className="text-sm font-bold text-slate-900">{r.title}</h3></div><span className="text-xs font-bold text-blue-700">{n} votos</span></header>{r.choices.map((c,i)=><div key={i} className="flex items-center gap-3">{c.image&&<img src={c.image} alt="" loading="lazy" className="h-12 w-12 rounded-lg object-cover" onError={e=>{e.currentTarget.style.visibility="hidden";}}/>}<div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-bold text-slate-900">{c.label}{c.artist&&<span className="ml-2 font-normal text-slate-500">{c.artist}</span>}</span><b className="text-xs text-blue-700">{c.votes} · {pct(c.votes,n)}%</b></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#0055ff]" style={{width:`${n?100*c.votes/n:0}%`}}/></div></div></div>)}<p className="border-t border-slate-100 pt-3 text-xs font-semibold text-slate-600">Resultado: {winner(r)}</p></article>})}
    </>}
    </section>
  </div>;
}
