import {useEffect,useState} from 'react';
import {supabase} from '@/integrations/supabase/client';
import "./liked-songs-report.css";
import jsPDF from 'jspdf';
import {Download,Loader2,RefreshCw} from 'lucide-react';
type Row={titulo:string;artista:string;curtidas:number};
export default function LikedSongsReport({userId,search}:{userId:string|null|undefined;search:string}){
 const [rows,setRows]=useState<Row[]>([]),[state,setState]=useState<'loading'|'ok'|'error'>('loading');
 const [connected,setConnected]=useState(false),[retry,setRetry]=useState(0),[refreshing,setRefreshing]=useState(false);
 const [loaded,setLoaded]=useState(false);
 useEffect(()=>{
  setRows([]);setState('loading');setLoaded(false);setConnected(false);setRefreshing(false);if(!userId){setState('error');return;}
  let alive=true,busy=false,queued=false,started=false;
  const load=async()=>{if(!alive)return;if(busy){queued=true;return}busy=true;started=true;setRefreshing(true);try{const r=await (supabase.rpc as any)('housemix_liked_songs_report',{p_radio_id:userId});if(r.error||!Array.isArray(r.data))throw r.error||Error('ranking indisponível');if(alive){setRows(r.data.filter((x:Row)=>x.curtidas>0));setLoaded(true);setState('ok')}}catch{if(alive)setState('error')}finally{busy=false;if(alive)setRefreshing(false);if(alive&&queued){queued=false;void load()}}};
  const ch=supabase.channel('housemix-likes-'+userId,{config:{private:true}}).on('broadcast',{event:'changed'},()=>void load()).subscribe(status=>{if(!alive)return;setConnected(status==='SUBSCRIBED');if(status==='SUBSCRIBED'||(!started&&['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)))void load()});
  void load();
  return()=>{alive=false;void supabase.removeChannel(ch)};
 },[userId,retry]);
 const normalized=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();const ranked=rows.map((r,i)=>({...r,rank:i+1})).filter(r=>normalized(r.titulo+' '+r.artista).includes(normalized(search||'')));
 const pdf=()=>{const doc=new jsPDF();doc.setFontSize(14);doc.text('House Mix — Músicas curtidas',14,16);doc.setFontSize(10);let y=29;for(const r of ranked){const lines=doc.splitTextToSize(`${r.rank}º  ${r.titulo} — ${r.artista}`,155) as string[];if(y+lines.length*5>280){doc.addPage();y=20}doc.text(lines,14,y);doc.text(String(r.curtidas),195,y,{align:'right'});y+=Math.max(8,lines.length*5+3)}doc.save('housemix-musicas-curtidas.pdf')};
 return <section className="space-y-3 nexo-likes-report" style={{color:'#334155'}} aria-busy={refreshing||state==='loading'}>
 <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2 text-xs" style={{color:'#475569'}} role="status">{state==='loading'?null:refreshing?<><Loader2 size={15} className="animate-spin" color="#0055ff"/> Atualizando ranking…</>:!connected?'Reconectando atualizações em tempo real…':null}</div><button type="button" disabled={!loaded||!ranked.length} onClick={pdf} className="inline-flex items-center gap-2 bg-[#0055ff] px-4 py-2 rounded-lg text-xs font-bold disabled:opacity-40" style={{color:'#fff'}}><Download size={14}/> Exportar PDF</button></div>
 {state==='error'&&<div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-3" style={{color:'#334155',background:'#f8fafc'}} role="alert"><span>Não foi possível consultar as curtidas.{loaded?' Exibindo a última leitura confirmada.':''}</span><button type="button" onClick={()=>setRetry(x=>x+1)} style={{color:'#0055ff'}} className="flex items-center gap-2 text-xs font-bold"><RefreshCw size={14}/> Tentar novamente</button></div>}
 {!loaded&&state==='loading'?<div role="status" className="flex min-h-[180px] items-center justify-center gap-3" style={{color:'#475569'}}><Loader2 className="animate-spin" size={22} color="#0055ff"/> Carregando músicas curtidas…</div>:loaded&&<div className="overflow-x-auto rounded-xl border border-slate-200" style={{background:'#fff'}}><table className="w-full text-sm" style={{color:'#334155'}}><thead className="bg-slate-50 text-xs uppercase" style={{color:'#64748b'}}><tr><th className="text-left p-3" style={{color:'#64748b'}}>Classificação</th><th className="text-left p-3" style={{color:'#64748b'}}>Música — Artista</th><th className="text-right p-3" style={{color:'#64748b'}}>Curtidas</th></tr></thead><tbody>{ranked.map(r=><tr key={r.titulo+'\0'+r.artista} className="border-t border-slate-100"><td className="p-3 font-bold" style={{color:'#0055ff'}}>{r.rank}º</td><td className="p-3" style={{color:'#334155'}}><strong style={{color:'#0f172a',fontWeight:700}}>{r.titulo}</strong><span style={{color:'#475569',fontWeight:400}}> — {r.artista}</span></td><td className="p-3 text-right font-bold" style={{color:'#0f172a'}}>{r.curtidas.toLocaleString('pt-BR')}</td></tr>)}{!ranked.length&&<tr><td colSpan={3} className="p-6 text-center" style={{color:'#64748b'}}>Nenhuma música curtida encontrada.</td></tr>}</tbody></table></div>}
 </section>;
}
