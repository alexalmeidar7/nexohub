import {createRoot} from 'react-dom/client';
import {lazy,Suspense,useEffect,useState} from 'react';
import {BrowserRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {TooltipProvider} from '@/components/ui/tooltip';
import {Toaster} from '@/components/ui/toaster';
import {Toaster as Sonner} from '@/components/ui/sonner';
import {Loader2} from 'lucide-react';
import LocutorSettings from '@/components/promo/LocutorSettings';
import LocutorAccess from '@/components/promo/LocutorAccess';
import {getLocalLocutor,type LocalLocutorStatus,type LocalLocutorSession} from '@/lib/localLocutor';
import './styles/fonts.css';
import './index.css';
const Locutor=lazy(()=>import('./pages/Promocoes'));
const queryClient=new QueryClient();
const Waiting=({text}:{text:string})=><div role="status" className="grid min-h-screen place-items-center bg-[#070b16] text-white"><div className="flex items-center gap-2"><Loader2 className="animate-spin" size={20}/> {text}</div></div>;

// The Locutor reads everything from the station's principal computer, over the station network. No internet needed.
function Entry(){
 const request=getLocalLocutor();
 const [status,setStatus]=useState<LocalLocutorStatus|null>(null);
 const [local,setLocal]=useState<LocalLocutorSession|null>(null);
 const [searching,setSearching]=useState(false);
 useEffect(()=>{
  if(!request)return;
  let active=true,timer:ReturnType<typeof setTimeout>|undefined;
  // Already used here: opens by itself, waiting for the principal when it is still turning on.
  const open=async()=>{
   const value=await request('status').catch(()=>({state:'blocked',canPair:false})) as LocalLocutorStatus;
   if(!active)return;
   if(value.state!=='paired'||!value.remembered){setSearching(false);setStatus(value);return;}
   try{const session=await request('resume') as LocalLocutorSession;if(active){setLocal(session);setStatus(value);}}
   catch(error){
    if(!active)return;
    if(/invalid_local_session|invalid_device_credentials|local_station_mismatch/.test(String(error))){setSearching(false);setStatus({...value,remembered:false});}
    else{setSearching(true);timer=setTimeout(()=>void open(),4000);}
   }
  };
  void open();
  return()=>{active=false;clearTimeout(timer);};
 },[request]);
 const logout=async()=>{setLocal(null);await request?.('logout').catch(()=>{});};
 // The principal restarted or the session ended: try to come back alone before asking the password.
 const lost=async()=>{setLocal(null);setStatus(null);try{setLocal(await request!('resume') as LocalLocutorSession);}catch{/* the login shows */}setStatus(await request!('status') as LocalLocutorStatus);};
 if(!request)return <Waiting text="Abra pelo House Mix Locutor."/>;
 if(local)return <Suspense fallback={<Waiting text="Carregando…"/>}>
  <Locutor key={local.slug} localLocutor={{request,...local,onSessionLost:lost,onExit:()=>void logout()}} standaloneSettings={<LocutorSettings onLogout={logout}/>}/>
 </Suspense>;
 if(!status)return <Waiting text={searching?'Procurando o computador principal da rádio…':'Abrindo o Locutor…'}/>;
 return <LocutorAccess request={request} status={status} onStatus={setStatus} onEnter={setLocal}/>;
}

createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><TooltipProvider><BrowserRouter><Entry/><Toaster/><Sonner/></BrowserRouter></TooltipProvider></QueryClientProvider>);
