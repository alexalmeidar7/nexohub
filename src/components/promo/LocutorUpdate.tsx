import {useEffect,useState} from 'react';
import {Loader2,RefreshCw} from 'lucide-react';
import {toast} from 'sonner';
export type LocutorUpdateState={version:string;state:'idle'|'checking'|'current'|'available'|'downloading'|'installing'|'error';next?:string;percent?:number};
type Bridge={update?:(operation:'status'|'check'|'install')=>Promise<LocutorUpdateState>;onUpdate?:(callback:(state:LocutorUpdateState)=>void)=>()=>void};
const bridge=()=>(window as Window&{locutorDesktop?:Bridge}).locutorDesktop;
/** The Locutor has its own version: it only changes when something in this module changed. */
export default function LocutorUpdate(){
 const api=bridge(),own=Boolean(api?.update);
 const [state,setState]=useState<LocutorUpdateState|null>(null);
 useEffect(()=>{if(!api?.update)return;let live=true;void api.update('status').then(value=>{if(live)setState(value)}).catch(()=>{});const off=api.onUpdate?.(value=>{if(live)setState(value)});return()=>{live=false;off?.()}},[api]);
 const available=state?.state==='available',busy=state?.state==='checking'||state?.state==='downloading'||state?.state==='installing';
 const click=async()=>{
  if(!api?.update){toast.info('Esta janela foi aberta pelo House Mix e atualiza junto com ele.');return;}
  if(busy)return;
  try{
   const value=await api.update(available?'install':'check');setState(value);
   if(value.state==='current')toast.success(`O Locutor já está atualizado (versão ${value.version}).`);
   if(value.state==='available')toast.info(`Versão ${value.next} disponível. Clique em Atualizar para instalar.`);
   if(value.state==='error')toast.error('Não foi possível procurar a atualização. Confira a internet deste computador.');
  }catch{toast.error('Não foi possível atualizar agora. O Locutor continua funcionando.');}
 };
 const text=state?.state==='downloading'?`Baixando ${Math.round(state.percent??0)}%`:state?.state==='installing'?'Instalando…':state?.state==='checking'?'Procurando…':'Atualizar';
 return <button type="button" onClick={()=>void click()} disabled={busy} className={available?'nexo-locutor-update-new':undefined} title={available?`Versão ${state?.next} disponível`:own&&state?`Locutor ${state.version}`:'Atualizar o Locutor'}>{busy?<Loader2 size={17} className="animate-spin"/>:<RefreshCw size={17}/>}{text}{available&&<span className="nexo-live-vote-dot" aria-label="Atualização disponível"/>}</button>;
}
