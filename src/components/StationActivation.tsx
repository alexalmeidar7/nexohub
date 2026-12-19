import {useCallback,useEffect,useState} from "react";
import {Database,FolderOpen,Loader2,ShieldCheck} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";

type Progress={phase:string;table?:string;total?:number;done?:number;bytes?:number;rows?:number;files?:number;mediaBytes?:number;reason?:string;recovered?:boolean};
type Status={state:"new"|"resume"|"prepared"|"partial"|"other";certificate:boolean;api:boolean;lan:boolean;busy:boolean;active:boolean;database:string;media:string;locked:boolean;progress?:Progress};
const messages:Record<string,string>={
  integrity:"A grade ativa está vazia ou há dados divergentes. O Plano A permanece bloqueado até a conferência da origem e da cópia local.",
  identity:"Entre novamente com a conta titular da emissora.",station:"Não foi possível confirmar uma única emissora ativa para a conta.",
  principal:"O computador principal mudou. Confira a seleção antes de continuar.",existing:"Há outra instalação ou vínculo. Preserve as pastas e confira a conta e o computador.",
  changed:"A origem mudou desde a validação. Repita a importação antes de ativar.",path:"Escolha uma pasta local sem redirecionamentos.",
  source:"Uma consulta à origem falhou. Confira a conexão e as permissões de leitura.",quota:"O serviço limitou as leituras. Tente mais tarde.",
  password:"Confira a senha local do titular.",media:"Há mídias, vínculos ou conflitos pendentes. Revise a origem antes de continuar.",
  count:"A listagem está incompleta. Repita quando a origem estiver estável.",archive:"O arquivo local não confere. Preserve a cópia para revisão.",
  authority:"Já existe uma autoridade de operação. Não crie outro principal.",capacity:"O acervo ultrapassa o limite seguro desta importação.",
  runtime:"Confira o espaço, as permissões e a inicialização do servidor. Não apague a instalação."
};
const phases:Record<string,string>={prepare:"Preparando PostgreSQL",ready:"Banco preparado",source:"Lendo dados da emissora",programs:"Importando programação e mídias",music:"Validando histórico musical",media:"Verificando arquivos",verified:"Importação verificada",active:"Plano A autorizado",failed:"Etapa interrompida"};
const size=(bytes=0)=>new Intl.NumberFormat("pt-BR",{maximumFractionDigits:2}).format(bytes/1048576)+" MB";
export default function StationActivation({owner,allowed,principal,email}:{owner:string;allowed:boolean;principal?:string;email?:string}){
  const call=window.houseMixDesktop?.stationActivation;
  const [status,setStatus]=useState<Status>(),[error,setError]=useState(""),[working,setWorking]=useState(false);
  const [password,setPassword]=useState(""),[repeat,setRepeat]=useState(""),[backup,setBackup]=useState(false);
  const refresh=useCallback(async()=>{
    if(!call)return;
    const state=await call("status",{owner}) as Status;
    setStatus(state);
    return state;
  },[owner,call]);
  useEffect(()=>{
    if(!call)return;
    let stopped=false,timer:ReturnType<typeof setTimeout>;
    async function poll(){
      let ms=12000;
      try{const s=await refresh();if(s?.busy)ms=1200;setError("")}
      catch{setError("Diagnóstico indisponível neste computador.");ms=30000}
      if(!stopped)timer=setTimeout(poll,ms);
    }
    void poll();return()=>{stopped=true;clearTimeout(timer)};
  },[call,refresh,working]);
  async function execute(action:string){
    if(!call||!allowed||working)return;
    setWorking(true);setError("");
    try{
      const {data}=await supabase.auth.getSession();
      if(!data.session||data.session.user.id!==owner)throw Error();
      await call(action,{owner,token:data.session.access_token,password:["import","activate"].includes(action)?password:undefined});
      await refresh();
    }catch{setError("Etapa não concluída. Confira a sessão do titular e tente novamente.")}
    finally{setWorking(false);setPassword("");setRepeat("")}
  }
  if(!call)return <p className="text-sm">Abra o HMD 1.0.103 ou superior no principal para preparar o Plano A.</p>;
  const p=status?.progress,busy=working||status?.busy,verified=p?.phase==="verified";
  const measured=p&&["source","media"].includes(p.phase)&&Number.isSafeInteger(p.done)&&Number.isSafeInteger(p.total)&&p.total!>0&&p.done!>=0&&p.done!<=p.total!;
  const percent=measured?Math.floor(100*p.done!/p.total!):undefined;
  const blocked=!allowed||!status||status.state==="other"||status.state==="partial";
  const button="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-800">
    <div className="flex flex-wrap items-center gap-3"><Database size={22} className="text-blue-700"/>
      <div><h3 className="font-bold">Banco local · Plano A</h3><p className="text-xs text-slate-600">{email} · Principal {principal||"não definido"}</p></div>
      {busy&&<Loader2 className="animate-spin" size={18}/>}
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg bg-slate-50 p-3">PostgreSQL · <b>{!status?"Verificando":status.api?"API e banco disponíveis":status.state==="new"?"Não preparado":status.state==="prepared"?"Aguardando servidor":"Verificar instalação"}</b></div>
      <div className="rounded-lg bg-slate-50 p-3">LAN · <b>{status?.lan?"Servidor TLS confirmado":status?.certificate?"Certificado presente, sem conexão confirmada":"Não configurada"}</b></div>
    </div>
    {!allowed?<p>Use a conta titular no computador principal para continuar.</p>:blocked?<p>{status?"Há uma instalação parcial ou de outra conta. Não recrie o banco. Confira o perfil Windows e as unidades.":"Consultando o perfil do Windows…"}</p>:
    status.active?<div className="flex gap-2"><ShieldCheck size={20}/>Plano A autorizado. Reinicie o HMD em horário seguro e escolha Plano A local. Confira o pareamento e a última confirmação de recebimento nas reservas.</div>:
    <>
      <p>O HMD continua online até a confirmação e o reinício. O assistente não desliga o Supabase.</p>
      <fieldset disabled={busy} className="space-y-3">
        <legend className="mb-2 font-semibold">1. Armazenamento neste computador</legend>
        {(["database","media"] as const).map(k=><div key={k} className="flex items-center gap-3">
          <div className="min-w-0 grow"><b>{k==="database"?"Banco de dados":"Cópia protegida das mídias"}</b><div className="break-all text-xs text-slate-600">{status[k]}</div></div>
          {!status.locked&&(k==="media"||status.state==="new")&&<button className="flex items-center gap-1 rounded-lg border px-3 py-2" type="button" onClick={()=>void execute(k)}><FolderOpen size={15}/>Escolher</button>}
        </div>)}
        <label className="flex items-center gap-2"><input type="checkbox" checked={backup} onChange={e=>setBackup(e.target.checked)}/>Confirmei uma cópia de segurança recuperável da emissora.</label>
        {status.state==="new"||status.state==="resume"?<button className={button} disabled={!backup} type="button" onClick={()=>void execute("prepare")}>{status.state==="resume"?"Retomar preparação":"Preparar PostgreSQL"}</button>:
          !status.certificate&&status.api&&<button type="button" className="rounded-lg border px-3 py-2" onClick={()=>void execute("lan")}>Preparar pareamento LAN</button>}
      </fieldset>
      {status.api&&<fieldset className="space-y-3" disabled={busy||!backup}>
        <legend className="font-semibold">2. Importar e validar</legend>
        <p>Programação, apresentadores, roteiros, agenda, comercial, músicas, históricos, configurações e mídias compatíveis. As configurações de origem ficam também no arquivo protegido. A senha local é independente do login online.</p>
        <div className="grid gap-2 sm:grid-cols-2">{[password,repeat].map((v,i)=><label key={i}>{i?"Repita a senha":"Senha local do titular"}<input className="mt-1 block w-full rounded-lg border p-2" type="password" value={v} minLength={10} maxLength={128} autoComplete="new-password" placeholder="Mínimo de 10 caracteres" onChange={e=>(i?setRepeat:setPassword)(e.target.value)}/></label>)}</div>
        <button type="button" className={button} disabled={password.length<10||password!==repeat} onClick={()=>void execute("import")}>{p?"Revalidar e retomar":"Importar dados da emissora"}</button>
        {verified&&import.meta.env.MODE==="hmd-r5"&&<p>Ativação definitiva desabilitada nesta versão. A operação online permanece ativa.</p>}
        {verified&&import.meta.env.MODE!=="hmd-r5"&&<div className="space-y-2"><h4 className="font-semibold">{p.recovered?"3. Recuperar perfil do Plano A":"3. Confirmar entrada em operação"}</h4>
          <p>{p.recovered?"O banco já confirmou a ativação. Digite novamente a senha local para recuperar o acesso neste computador. Os registros não serão importados novamente.":"Digite novamente a senha local. A origem será conferida antes de conceder autoridade ao principal."}</p>
          <button type="button" className={button} disabled={password.length<10||password!==repeat} onClick={()=>void execute("activate")}>{p.recovered?"Recuperar perfil":"Revisar e ativar Plano A"}</button></div>}
      </fieldset>}
    </>}
    {p&&<div className="rounded-xl bg-slate-50 p-3" role="status"><b>{phases[p.phase]}</b>
      {p.phase==="source"&&p.table&&<p>{p.table}</p>}
      {percent!==undefined&&<><p className="font-semibold">{percent}% nesta etapa</p><progress aria-label="Progresso da etapa" className="w-full" value={p.done} max={p.total}/><p>{p.done} de {p.total} nesta etapa</p></>}
      {p.rows!=null&&<p>{p.rows} registros lidos · {size(p.bytes)} · {p.files??(p.phase==="media"?p.done:0)??0} arquivos conferidos · {size(p.mediaBytes)}</p>}
      {p.reason&&<p className="text-red-800">{messages[p.reason]||"Divergência na importação. Mantenha a operação online e revise os registros antes de prosseguir."}</p>}
    </div>}
    {error&&<p role="alert">{error}</p>}
  </section>
}
