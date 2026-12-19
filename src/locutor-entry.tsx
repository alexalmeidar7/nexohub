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
import {getLocalLocutor,type LocalLocutorStatus,type LocalLocutorSession} from '@/lib/localLocutor';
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
function Standalone({pairing}:{pairing?:import('react').ReactNode}){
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
 return <><LoginScreen onLocutorLogin={login}/>{pairing}</>;
}

function Entry(){
 const request=getLocalLocutor();
 const [mode,setMode]=useState<LocalLocutorStatus>(()=>({state:request?'blocked':'unpaired',canPair:false}));
 const [checking,setChecking]=useState(!!request);
 const [local,setLocal]=useState<LocalLocutorSession|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  if(!request)return;
  let active=true;
  void request('status').then(status=>{if(active)setMode(status as LocalLocutorStatus);})
    .catch(()=>{}).finally(()=>{if(active)setChecking(false);});
  return()=>{active=false;};
 },[request]);
 const logout=async()=>{setLocal(null);await request?.('logout').catch(()=>{});};
 if(checking)return <p className="p-6" role="status">Verificando o pareamento do Locutor…</p>;
 if(local&&request)return <Suspense fallback={<p role="status">Carregando Módulo Locutor…</p>}>
  <Locutor key={local.slug} localLocutor={{request,...local,onSessionLost:logout}} standaloneSettings={<LocutorSettings onLogout={logout}/>}/>
 </Suspense>;
 const pairing=mode.canPair&&request&&<details className={mode.state==='unpaired'?'fixed bottom-4 right-4 z-50 rounded bg-background p-4':'rounded border p-4'}>
  <summary className="cursor-pointer">{mode.state==='paired'?'Recuperar pareamento':'Parear servidor local'}</summary>
  <form className="grid gap-2 py-2" onSubmit={async e=>{
   e.preventDefault();
   if(busy)return;
   const form=new FormData(e.currentTarget);
   setBusy(true);setError('');
   try{
    if(await request('pair',{invite:String(form.get('invite')).trim(),label:String(form.get('label')).trim()})){
     setMode({state:'paired',canPair:true});
    }
   }catch{
    setError('Pareamento não confirmado. Confira o convite e o certificado da emissora.');
    if(mode.state==='unpaired')setMode({state:'setup',canPair:true});
   }finally{setBusy(false);}
  }}>
   <label className="grid">Nome deste computador <input className="border p-2" name="label" maxLength={120} required/></label>
   <label className="grid">Convite <input className="border p-2" name="invite" type="password" maxLength={43} autoComplete="off" required/></label>
   <button className="rounded bg-primary p-2 text-primary-foreground" disabled={busy}>Verificar certificado e parear</button>
  </form>
 </details>;
 if(mode.state==='unpaired' && import.meta.env.MODE!=='offline-pilot')return <AuthProvider><Standalone pairing={pairing}/></AuthProvider>;
 return <main className="mx-auto grid min-h-screen max-w-md content-center gap-4 p-6">
  <h1 className="text-xl font-semibold">Módulo Locutor</h1>
  {mode.state==='blocked'&&<p role="alert">Não foi possível verificar o pareamento local.</p>}
  {mode.state==='paired'&&<form className="grid gap-3" onSubmit={async e=>{
   e.preventDefault();
   if(busy||!request)return;
   const form=new FormData(e.currentTarget);
   setBusy(true);setError('');
   try{setLocal(await request('login',{email:form.get('email'),password:form.get('password')}) as LocalLocutorSession);}
   catch{setError('Não foi possível entrar no servidor local. Confira o acesso e a conexão com a emissora.');}
   finally{setBusy(false);}
  }}>
   <label className="grid">E-mail <input className="border p-2" type="email" name="email" autoComplete="username" required/></label>
   <label className="grid">Senha <input className="border p-2" type="password" name="password" autoComplete="current-password" required/></label>
   <button className="rounded bg-primary p-2 text-primary-foreground" disabled={busy}>Entrar no servidor local</button>
  </form>}
  {error&&<p role="alert">{error}</p>}
  {pairing}
 </main>;
}

createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><TooltipProvider><BrowserRouter><Entry/><Toaster/><Sonner/></BrowserRouter></TooltipProvider></QueryClientProvider>);
