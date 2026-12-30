import {useEffect,useState} from 'react';
import {Settings,LogOut} from 'lucide-react';
import ScoreSoundSettings from "@/components/vmix/ScoreSoundSettings";
import {Dialog,DialogContent,DialogHeader,DialogTitle} from '@/components/ui/dialog';
type Bridge={getStartWithWindows:()=>Promise<boolean>;setStartWithWindows:(enabled:boolean)=>Promise<boolean>};
const bridge=()=> (window as Window & {locutorDesktop?:Bridge}).locutorDesktop;
export default function LocutorSettings({onLogout}:{onLogout:()=>Promise<void>}){
 const [open,setOpen]=useState(false),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{if(!open)return;let alive=true;const api=bridge();setError('');if(!api){setError('Inicialização automática indisponível nesta instalação.');return;}setBusy(true);void api.getStartWithWindows().then(v=>{if(alive)setEnabled(v)}).catch(()=>{if(alive)setError('Não foi possível consultar a configuração.')}).finally(()=>{if(alive)setBusy(false)});return()=>{alive=false}},[open]);
 const change=async(value:boolean)=>{const api=bridge();if(!api||busy)return;setBusy(true);setError('');try{const confirmed=await api.setStartWithWindows(value);setEnabled(confirmed);if(confirmed!==value)throw Error('Not confirmed')}catch{setError('Não foi possível salvar a configuração.')}finally{setBusy(false)}};
 return <><button type="button" onClick={()=>setOpen(true)} className="w-8 h-8 rounded-full bg-black/40 hover:bg-black/70 text-white flex items-center justify-center transition-colors" title="Configurações" aria-label="Configurações"><Settings size={16}/></button><Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-w-sm bg-[#17191e] text-white border-slate-600"><DialogHeader><DialogTitle>Configurações</DialogTitle></DialogHeader><label className="flex items-center justify-between gap-4 py-3"><span>Inicializar com Windows</span><input type="checkbox" checked={enabled} disabled={busy||!bridge()} onChange={e=>void change(e.target.checked)}/></label><ScoreSoundSettings place="locutor"/>{error&&<p role="alert" className="text-sm text-red-300">{error}</p>}<button type="button" className="flex items-center justify-center gap-2 rounded-lg border border-red-400 text-red-200 py-3" onClick={()=>{setOpen(false);void onLogout()}}><LogOut size={17}/> Sair da conta</button></DialogContent></Dialog></>;
}
