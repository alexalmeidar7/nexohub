import {useState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
type ModuleTraffic={responses:number;responseBytes:number;ingestBytes:number;accepted:number;rejected:number;lastIngestMs:number|null};
type Traffic={since:number;music:ModuleTraffic;schedule:ModuleTraffic;events:{connections:number;frames:number;bytes:number}};
type Station={slug:string;tenantId:string;ownerId:string;plan:"A"|"B"|"C";epoch:string;available:boolean;grant:unknown;music?:{cursor:string|null;publishedAt:number|null;subscribers:number};schedule?:{cursor:string|null;publishedAt:number|null};traffic?:Traffic;
  transferCount?:number;transitions?:{from:string;to:string;epoch:string;emergency:boolean}[]};
const formatCount = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
function GatewayTraffic({traffic}:{traffic:Traffic}){
 const modules = [{name:"Música", data:traffic.music}, {name:"Programação", data:traffic.schedule}];
 return <details className="space-y-2 text-sm">
  <summary>Tráfego do Gateway</summary>
  <p className="text-muted-foreground">Desde {new Date(traffic.since).toLocaleString("pt-BR")}. Contagem de bytes no corpo das mensagens.</p>
  <div className="overflow-x-auto">
   <table className="w-full text-left">
    <thead><tr>{["Módulo","Respostas","Bytes enviados","Bytes recebidos","Publicações aceitas","Publicações recusadas","Última ingestão local"].map(label=><th key={label} scope="col" className="p-1">{label}</th>)}</tr></thead>
    <tbody>{modules.map(({name,data})=><tr key={name}>
     <th scope="row" className="p-1">{name}</th>
     {[data.responses,data.responseBytes,data.ingestBytes,data.accepted,data.rejected].map((count,index)=><td key={index} className="p-1">{formatCount.format(count)}</td>)}
     <td className="p-1">{data.lastIngestMs===null?"—":formatCount.format(data.lastIngestMs)+" ms"}</td>
    </tr>)}</tbody>
   </table>
  </div>
  <p>Eventos ao vivo · {formatCount.format(traffic.events.connections)} conexões iniciadas · {formatCount.format(traffic.events.frames)} mensagens · {formatCount.format(traffic.events.bytes)} bytes enviados</p>
 </details>;
}
export default function AuthorityAdminPanel(){
 const [token,setToken]=useState(""),[stations,setStations]=useState<Station[]>([]),[selected,setSelected]=useState(""),[freeze,setFreeze]=useState(""),[ready,setReady]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[grant,setGrant]=useState<unknown>(null);
 const [emergency,setEmergency]=useState(false),[isolation,setIsolation]=useState(""),[acceptLoss,setAcceptLoss]=useState(false),[batch,setBatch]=useState("");
 const station=stations.find(s=>s.slug===selected);
 async function request(path:string,body?:unknown){
  const response=await fetch("/housemix-gateway/v1/admin/"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+token,...(body===undefined?{}:{"Content-Type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error("Operação não autorizada ou confirmação inválida (HTTP "+response.status+").");
  return response.json();
 }
 async function load(){if(busy)return;setBusy(true);setError("");try{const result=await request("stations");if(!Array.isArray(result.stations))throw Error("Resposta inválida");setStations(result.stations);}catch(e){setStations([]);setError(String(e));}finally{setBusy(false);}}
 async function transfer(){if(!station||busy)return;setBusy(true);setError("");setGrant(null);try{
  const f=emergency?null:JSON.parse(freeze),r=JSON.parse(ready);
  if((!emergency&&f.transfer?.tenantId!==station.tenantId)||r.transfer?.tenantId!==station.tenantId||r.transfer?.from!==station.plan||r.transfer?.epoch!==station.epoch)throw Error("Comprovantes não correspondem à autoridade atual.");
  const result=await request("transfer",{slug:station.slug,freeze:f,ready:r,emergency,isolationReference:isolation,acceptDataLoss:acceptLoss}) as Station;
  setStations(prev=>prev.map(s=>s.slug===result.slug?result:s));setGrant(result.grant);setFreeze("");setReady("");setEmergency(false);setIsolation("");setAcceptLoss(false);
 }catch(e){setError(String(e));}finally{setBusy(false);}}
 async function transferBatch(){
  if(busy)return;setBusy(true);setError("");
  const completed:string[]=[],failed:string[]=[];
  try{
   const requests=JSON.parse(batch);
   if(!Array.isArray(requests)||!requests.length||requests.length>stations.length||new Set(requests.map(r=>r.slug)).size!==requests.length)throw Error("Lote inválido");
   for(const item of requests){
    const s=stations.find(x=>x.slug===item.slug);
    if(!s||item.emergency||item.freeze?.transfer?.tenantId!==s.tenantId||item.ready?.transfer?.tenantId!==s.tenantId||item.freeze?.transfer?.epoch!==s.epoch)throw Error("Cada estação exige provas planejadas válidas");
   }
   for(const item of requests){
    try{const result=await request("transfer",{slug:item.slug,freeze:item.freeze,ready:item.ready}) as Station;setStations(prev=>prev.map(s=>s.slug===result.slug?result:s));completed.push(item.slug);}
    catch{failed.push(item.slug);}
   }
   setError("Autorizações emitidas: "+(completed.join(", ")||"nenhuma")+". Pendentes de confirmação: "+(failed.join(", ")||"nenhuma")+". Consulte cada estação para recuperar o grant.");
  }catch(e){setError(String(e));}finally{setBusy(false);}
 }
 return <div className="space-y-4">
  <p className="text-sm text-muted-foreground">Plano A — Servidor Principal da emissora. Plano B — Servidor Reserva Nexo. Plano C — Servidor Reserva Online. A troca planejada exige bloqueio comprovado do servidor anterior e igualdade dos dados restaurados. Emergência exige isolamento físico e aceite do risco de perda. Não existe promoção automática por falta de conexão.</p>
  <div className="flex gap-2"><Input type="password" disabled={busy} autoComplete="off" aria-label="Credencial independente do Gateway" placeholder="Credencial administrativa independente" value={token} onChange={e=>{setToken(e.target.value);setStations([]);setGrant(null);}}/><Button disabled={busy||token.length<43} onClick={()=>void load()}>Consultar</Button></div>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  <div className="max-h-60 overflow-auto">{stations.map(s=><button type="button" key={s.slug} disabled={busy} onClick={()=>{setSelected(s.slug);setGrant(s.grant);setFreeze("");setReady("");setEmergency(false);setIsolation("");setAcceptLoss(false);}} className="flex justify-between border-b p-3 w-full text-left"><span>{s.slug}</span><span>Plano {s.plan} · geração {s.epoch} · {s.available?"Publicando":"Sem publicação"}</span></button>)}</div>
  {stations.length>1&&<details className="border rounded-md p-3"><summary>Autorizar várias emissoras</summary><p className="text-sm">Forneça um array JSON com slug, freeze e ready de cada emissora. A confirmação é individual; nenhuma falha aciona troca automática.</p><Textarea value={batch} onChange={e=>setBatch(e.target.value)} disabled={busy} placeholder="Lote de provas assinadas"/><Button disabled={busy||!batch} onClick={()=>void transferBatch()}>Autorizar lote planejado</Button></details>}
  {station&&<div className="border rounded-md p-3 space-y-2"><h3 className="font-semibold">{station.slug} — Plano {station.plan}</h3>
   {station.transitions&&<details><summary>Histórico de comutações ({station.transferCount})</summary>
     <ol>{station.transitions.slice().reverse().map(item=><li key={item.epoch}>
       Geração {item.epoch} · {item.from} → {item.to} · {item.emergency?"Emergência":"Planejada"}
     </li>)}</ol>
     {(station.transferCount??0)>20&&<p>Exibindo as últimas 20 comutações.</p>}
   </details>}
   {station.music&&<dl className="grid grid-cols-2 gap-1 text-sm">
    <dt>Última publicação de Música</dt><dd>{station.music.publishedAt===null?"Sem publicação nesta geração":new Date(station.music.publishedAt).toLocaleString("pt-BR")}</dd>
    <dt>Cursor de Música</dt><dd>{station.music.cursor??"—"}</dd>
    <dt>Conexões ao vivo de Música</dt><dd>{station.music.subscribers}</dd>
   </dl>}
   {station.schedule&&<dl className="grid grid-cols-2 gap-1 text-sm">
    <dt>Última publicação de Programação</dt><dd>{station.schedule.publishedAt===null?"Sem publicação nesta geração":new Date(station.schedule.publishedAt).toLocaleString("pt-BR")}</dd>
    <dt>Cursor de Programação</dt><dd>{station.schedule.cursor??"—"}</dd>
   </dl>}
   {station.traffic&&<GatewayTraffic traffic={station.traffic}/>}
   <label className="flex gap-2 text-sm"><input type="checkbox" checked={emergency} disabled={busy} onChange={e=>{setEmergency(e.target.checked);setReady("");setFreeze("");setAcceptLoss(false);setIsolation("");}}/> Recuperação emergencial de servidor inacessível</label>
   {emergency?<div className="space-y-2 border p-2"><p className="text-sm font-medium">Somente se o servidor anterior estiver fisicamente isolado e impedido de voltar a gravar. A recuperação pode perder gravações posteriores ao backup.</p><Textarea aria-label="Registro de isolamento físico" value={isolation} onChange={e=>setIsolation(e.target.value)} placeholder="Quem isolou o servidor, quando e como" maxLength={1000}/><label className="flex gap-2 text-sm"><input type="checkbox" checked={acceptLoss} onChange={e=>setAcceptLoss(e.target.checked)}/> Confirmo isolamento físico e aceito a janela de perda potencial do backup.</label></div>:<Textarea aria-label="Comprovante de congelamento" placeholder="JSON assinado do servidor anterior congelado" value={freeze} onChange={e=>setFreeze(e.target.value)} disabled={busy}/>}
   <Textarea aria-label="Comprovante de recuperação" placeholder="JSON assinado da base de destino restaurada" value={ready} onChange={e=>setReady(e.target.value)} disabled={busy}/>
   <Button disabled={busy||!ready||(emergency?(!acceptLoss||isolation.trim().length<20):!freeze)} onClick={()=>void transfer()}>Autorizar troca validada</Button>
   {grant!=null&&<><p className="text-sm">Autorização assinada para ativação no destino. A troca só estará operacional após ativação local e publicação confirmada.</p><Textarea readOnly value={JSON.stringify(grant,null,2)}/><Button variant="outline" onClick={()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(grant,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download=station.slug+"-authority-grant.json";a.click();URL.revokeObjectURL(url);}}>Salvar autorização</Button></>}
  </div>}
 </div>;
}
