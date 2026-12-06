import {createRoot} from 'react-dom/client';
import {useEffect,useState,lazy,Suspense,type FormEvent} from 'react';
import {BrowserRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {AuthProvider,clearSignOutFlag} from '@/hooks/useAuth';
import {supabase} from '@/integrations/supabase/client';
import {TooltipProvider} from '@/components/ui/tooltip';
import {Toaster} from '@/components/ui/toaster';
import {Toaster as Sonner} from '@/components/ui/sonner';
import {Loader2,Mic,LogOut} from 'lucide-react';
import './index.css';
const Locutor=lazy(()=>import('./pages/Promocoes'));
const queryClient=new QueryClient();
type Station={authId:string;ownerId:string;name:string};
function Standalone(){
 const [station,setStation]=useState<Station|null>(null),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||!session)setStation(null);else setStation(prev=>prev&&prev.authId!==session.user.id?null:prev)});return()=>subscription.unsubscribe()},[]);
 const login=async(e:FormEvent)=>{e.preventDefault();if(busy)return;setBusy(true);setError('');try{
  clearSignOutFlag();const {data,error:authError}=await supabase.auth.signInWithPassword({email:email.trim(),password});
  if(authError||!data.user||!data.session)throw Error('Não foi possível entrar. Confira seu e-mail e senha.');
  const {data:owner,error:tenantError}=await (supabase.rpc as any)('current_tenant_user_id');
  if(tenantError||typeof owner!=='string'||!(/^[a-f0-9-]{36}$/i.test(owner)))throw Error('Não foi possível identificar sua emissora.');
  const {data:company,error:companyError}=await supabase.from('empresa_config').select('user_id,nome').eq('user_id',owner).maybeSingle();
  if(companyError||!company||company.user_id!==owner)throw Error('Esta conta não possui uma emissora autorizada.');
  const {data:confirmed,error:confirmError}=await supabase.auth.getUser();if(confirmError||confirmed.user?.id!==data.user.id)throw Error('Sua sessão não pôde ser confirmada.');
  queryClient.clear();setPassword('');setStation({authId:data.user.id,ownerId:owner,name:company.nome||'Emissora'});
 }catch(e){setError(e instanceof Error?e.message:'Falha ao conectar.');await supabase.auth.signOut({scope:'local'}).catch(()=>{});}finally{setBusy(false)}};
 const logout=async()=>{setStation(null);setPassword('');queryClient.clear();await supabase.auth.signOut({scope:'local'});};
 if(station)return <><Suspense fallback={<div style={{color:'white',padding:32}}>Carregando Módulo Locutor…</div>}><Locutor key={station.authId+':'+station.ownerId} standaloneOwner={station.ownerId} standaloneAuthId={station.authId}/></Suspense><span style={{position:"fixed",right:54,top:12,zIndex:100,background:"#172235",color:"white",borderRadius:8,padding:9}}>{station.name}</span><button title="Sair do Módulo Locutor" aria-label="Sair" onClick={()=>void logout()} style={{position:'fixed',right:12,top:12,zIndex:100,background:'#172235',color:'white',border:'1px solid #52627a',borderRadius:8,padding:9}}><LogOut size={18}/></button></>;
 return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',background:'#0b1322',color:'#fff',padding:24}}><form onSubmit={login} style={{width:'100%',maxWidth:410,background:'#141f31',padding:32,borderRadius:12,border:'1px solid #30415a',display:'grid',gap:16}}><Mic size={30} color="#5392ff"/><h1 style={{fontSize:24,fontWeight:700,color:'#fff'}}>House Mix – Locutor</h1><p style={{color:'#c2cee0'}}>Entre com a conta da sua emissora.</p><label>E-mail<input required type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} style={{display:'block',width:'100%',padding:12,background:'#fff',color:'#101827',borderRadius:6,marginTop:5}}/></label><label>Senha<input required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} style={{display:'block',width:'100%',padding:12,background:'#fff',color:'#101827',borderRadius:6,marginTop:5}}/></label>{error&&<p role="alert" style={{color:'#ffb4b4'}}>{error}</p>}<button disabled={busy} type="submit" style={{background:'#0055ff',padding:12,borderRadius:6,color:'#fff',fontWeight:700,display:'flex',justifyContent:'center',gap:8}}>{busy?<><Loader2 className="animate-spin" size={18}/>Entrando…</>:'Entrar'}</button></form></main>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><TooltipProvider><AuthProvider><BrowserRouter><Standalone/><Toaster/><Sonner/></BrowserRouter></AuthProvider></TooltipProvider></QueryClientProvider>);
