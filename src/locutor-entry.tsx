import {createRoot} from 'react-dom/client';
import {useEffect,useState,lazy,Suspense} from 'react';
import {BrowserRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {AuthProvider,useAuth} from '@/hooks/useAuth';
import {supabase} from '@/integrations/supabase/client';
import {TooltipProvider} from '@/components/ui/tooltip';
import {Toaster} from '@/components/ui/toaster';
import {Toaster as Sonner} from '@/components/ui/sonner';
import LoginScreen from '@/components/LoginScreen';
import {Loader2} from 'lucide-react';
import LocutorSettings from '@/components/promo/LocutorSettings';
import './index.css';
import './components/promo/locutor-login.css';
const Locutor=lazy(()=>import('./pages/Promocoes'));
const queryClient=new QueryClient();
type Station={authId:string;ownerId:string};
async function resolveStation(authId:string):Promise<Station>{
 const {data:confirmed,error:confirmError}=await supabase.auth.getUser();
 if(confirmError||confirmed.user?.id!==authId)throw Error('Sua sessão não pôde ser confirmada.');
 const {data:owner,error:tenantError}=await (supabase.rpc as any)('current_tenant_user_id');
 if(tenantError||typeof owner!=='string'||!(/^[a-f0-9-]{36}$/i.test(owner)))throw Error('Não foi possível identificar sua emissora.');
 const {data:company,error:companyError}=await supabase.from('empresa_config').select('user_id').eq('user_id',owner).maybeSingle();
 if(companyError||!company||company.user_id!==owner)throw Error('Esta conta não possui uma emissora autorizada.');
 return {authId,ownerId:owner};
}
function Standalone(){
 const [station,setStation]=useState<Station|null>(null),[restoring,setRestoring]=useState(true);
 const {signOut}=useAuth();
 useEffect(()=>{
  let alive=true;
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'||!session)setStation(null);
    else setStation(prev=>prev&&prev.authId!==session.user.id?null:prev);
  });
  const restore=async()=>{
    try{
      if(localStorage.getItem('nexohub_explicit_logout')==='true'||localStorage.getItem('nexohub_signed_out')==='true'||sessionStorage.getItem('nexohub_signed_out')==='true'||localStorage.getItem('nexohub_keep_connected')==='false')return;
      const {data,error}=await supabase.auth.getSession();
      if(error||!data.session)return;
      const verified=await resolveStation(data.session.user.id);
      if(alive){queryClient.clear();setStation(verified);}
    }catch{/* No unverified or cross-tenant fallback. */}finally{if(alive)setRestoring(false);}
  };
  void restore();
  return()=>{alive=false;subscription.unsubscribe()};
 },[]);
 const login=async(authId:string)=>{
   try{const verified=await resolveStation(authId);queryClient.clear();setStation(verified);}
   catch(e){await signOut({redirect:false});throw e;}
 };
 const logout=async()=>{setStation(null);queryClient.clear();await signOut({redirect:false});};
 if(restoring)return <div className="min-h-screen grid place-items-center bg-[#080d18] text-white"><div className="flex gap-2 items-center"><Loader2 className="animate-spin" size={20}/> Validando sessão…</div></div>;
 if(station)return <Suspense fallback={<div style={{color:'white',padding:32}}>Carregando Módulo Locutor…</div>}><Locutor key={station.authId+':'+station.ownerId} standaloneOwner={station.ownerId} standaloneAuthId={station.authId} standaloneSettings={<LocutorSettings onLogout={logout}/>}/></Suspense>;
 return <LoginScreen onLocutorLogin={login}/>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><TooltipProvider><AuthProvider><BrowserRouter><Standalone/><Toaster/><Sonner/></BrowserRouter></AuthProvider></TooltipProvider></QueryClientProvider>);
