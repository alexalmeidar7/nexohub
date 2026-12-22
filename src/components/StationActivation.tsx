import {useCallback,useEffect,useState} from "react";
import {Check,Database,FolderOpen,HardDrive,ShieldCheck} from "lucide-react";
import ActivationProgressPanel from "./ActivationProgressPanel";
import {formatGb,running,type OperationProgress} from "@/lib/activationProgress";
import {supabase} from "@/integrations/supabase/client";

type Progress=OperationProgress&{recovered?:boolean};
type Disk={drive:string;free:number;size:number;label:string};
type Status={state:"new"|"resume"|"prepared"|"partial"|"other";certificate:boolean;api:boolean;lan:boolean;busy:boolean;active:boolean;database:string;media:string;locked:boolean;progress?:Progress;activationAllowed?:boolean;disks?:Disk[];canMove?:boolean;cancellable?:boolean;suggested?:boolean};
const messages:Record<string,string>={
  identity:"Entre novamente com a conta titular da emissora.",station:"Não foi possível confirmar uma única emissora ativa para a conta.",
  principal:"O computador principal mudou. Confira a seleção antes de continuar.",existing:"Há outra instalação ou vínculo. Preserve as pastas e confira a conta e o computador.",
  changed:"A origem mudou desde a validação. Repita a importação antes de ativar.",path:"Escolha uma pasta local sem redirecionamentos.",
  source:"Uma consulta à origem falhou. Confira a conexão e as permissões de leitura.",quota:"O serviço limitou as leituras. Tente mais tarde.",
  password:"Confira a senha local do titular.",media:"Há mídias, vínculos ou conflitos pendentes. Revise a origem antes de continuar.",
  count:"A listagem está incompleta. Repita quando a origem estiver estável.",archive:"O arquivo local não confere. Preserve a cópia para revisão.",
  authority:"Já existe uma autoridade de operação. Não crie outro principal.",capacity:"O acervo ultrapassa o limite seguro desta importação.",
  locked:"A ativação definitiva não está liberada para esta conta.",
  runtime:"Confira o espaço, as permissões e a inicialização do servidor. Não apague a instalação.",
  cancelled:"Cancelado. Nada foi apagado no Supabase.",space:"Espaço livre insuficiente no disco de destino.",
  running:"O PostgreSQL local ainda estava em uso. Tente novamente."
};
const steps=[
  {title:"Preparar computador",hint:"Escolha onde ficam o banco e as mídias e prepare o PostgreSQL neste computador."},
  {title:"Criar senha",hint:"A senha local é independente do login online e protege o acesso ao banco desta emissora."},
  {title:"Importar dados",hint:"Copia programação, músicas, roteiros, comercial e mídias da emissora para este computador."},
  {title:"Ativar e reiniciar",hint:"Confere a origem, entrega o Plano A a este principal e pede o reinício do HMD."},
];
const driveOf=(folder:string)=>/^[a-z]:/i.test(folder)?folder.slice(0,2).toUpperCase():"";
function DiskList({disks,highlight}:{disks:Disk[];highlight?:string}){
  if(!disks.length)return null;
  return <ul className="grid gap-1 text-xs sm:grid-cols-2" aria-label="Espaço livre dos discos">
    {disks.map(d=><li key={d.drive} className={"flex items-center gap-2 rounded-lg px-2 py-1 "+(d.drive===highlight?"bg-blue-50 ring-1 ring-blue-300":"bg-slate-50")}>
      <HardDrive size={13}/><b>{d.drive}</b>{d.label&&<span className="truncate text-slate-500">{d.label}</span>}
      <span className="ml-auto whitespace-nowrap">{formatGb(d.free)} livres de {formatGb(d.size)}</span></li>)}
  </ul>;
}
// The backup confirmation survives remounts and app updates; once the database is prepared it is implied.
const backupKey=(owner:string)=>"hmd-plan-a-backup-confirmed:"+owner;
const readBackup=(owner:string)=>{try{return localStorage.getItem(backupKey(owner))==="1"}catch{return false}};
const writeBackup=(owner:string,value:boolean)=>{try{value?localStorage.setItem(backupKey(owner),"1"):localStorage.removeItem(backupKey(owner))}catch{/* storage unavailable */}};

export default function StationActivation({owner,allowed,principal,email}:{owner:string;allowed:boolean;principal?:string;email?:string}){
  const call=window.houseMixDesktop?.stationActivation;
  const [status,setStatus]=useState<Status>(),[error,setError]=useState(""),[working,setWorking]=useState(false);
  const [password,setPassword]=useState(""),[repeat,setRepeat]=useState(""),[backupChecked,setBackupChecked]=useState(()=>readBackup(owner));
  const [view,setView]=useState(0);
  const refresh=useCallback(async()=>{
    if(!call)return;
    const state=await call("status",{owner,email}) as Status;
    setStatus(state);
    return state;
  },[owner,email,call]);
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
  async function local(action:"cancel"|"move"){
    if(!call||working&&action==="move")return;
    setError("");
    try{await call(action,{owner});await refresh()}catch{setError("Etapa não concluída. Confira o computador e tente novamente.")}
  }
  const p=status?.progress,busy=working||!!status?.busy,verified=p?.phase==="verified";
  const backup=backupChecked||(!!status&&status.state!=="new"&&status.state!=="resume");
  const passwordReady=password.length>=10&&password===repeat;
  // Furthest step the station has reached; the operator may go back but not past it.
  const reached=!status?.api?0:verified||status.active?3:passwordReady||!!p?2:1;
  useEffect(()=>{setView(v=>Math.max(v,reached))},[reached]);
  const step=Math.min(view,reached);
  if(!call)return <p className="text-sm">Abra o HMD 1.0.103 ou superior no principal para preparar o Plano A.</p>;
  const blocked=!allowed||!status||status.state==="other"||status.state==="partial";
  const button="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
  const secondary="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-40";
  const passwordFields=<div className="grid gap-2 sm:grid-cols-2">{[password,repeat].map((v,i)=><label key={i}>{i?"Repita a senha":"Senha local do titular"}<input className="mt-1 block w-full rounded-lg border p-2" type="password" value={v} minLength={10} maxLength={128} autoComplete="new-password" placeholder="Mínimo de 10 caracteres" onChange={e=>(i?setRepeat:setPassword)(e.target.value)}/></label>)}</div>;
  const canContinue=step<reached;
  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-800">
    <div className="flex flex-wrap items-center gap-3"><Database size={22} className="text-blue-700"/>
      <div><h3 className="font-bold">Modo local · Plano A</h3><p className="text-xs text-slate-600">{email} · Principal {principal||"não definido"}</p></div>
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg bg-slate-50 p-3">PostgreSQL · <b>{!status?"Verificando":status.api?"API e banco disponíveis":status.state==="new"?"Não preparado":status.state==="prepared"?"Aguardando servidor":"Verificar instalação"}</b></div>
      <div className="rounded-lg bg-slate-50 p-3">LAN · <b>{status?.lan?"Servidor TLS confirmado":status?.certificate?"Certificado presente, sem conexão confirmada":"Não configurada"}</b></div>
    </div>
    {!allowed?<p>Use a conta titular no computador principal para continuar.</p>:blocked?<p>{status?"Há uma instalação parcial ou de outra conta. Não recrie o banco. Confira o perfil Windows e as unidades.":"Consultando o perfil do Windows…"}</p>:
    <>
      <ol className="grid grid-cols-4 gap-2" aria-label="Etapas do modo local">
        {steps.map((s,i)=>{const done=status.active||i<reached,current=!status.active&&i===step;
          return <li key={s.title} aria-current={current?"step":undefined} className="space-y-1.5">
            <div className={"h-1.5 rounded-full "+(done?"bg-blue-700":current?"bg-blue-300":"bg-slate-200")}/>
            <div className={"flex items-center gap-1 text-xs font-semibold "+(current?"text-blue-800":done?"text-slate-800":"text-slate-400")}>
              {done?<Check size={13}/>:<span>{i+1}.</span>}{s.title}</div>
          </li>})}
      </ol>
      {status.active?<div className="flex gap-2 rounded-xl bg-emerald-50 p-3 text-emerald-900"><ShieldCheck size={20}/>Plano A autorizado. Reinicie o HMD em horário seguro e escolha Plano A local. O Nexo Backup aguarda pareamento.</div>:
      <fieldset disabled={busy} className="space-y-3 rounded-xl border border-slate-200 p-4">
        <legend className="px-1 font-semibold">{step+1}. {steps[step].title}</legend>
        <p className="text-xs text-slate-600">{steps[step].hint}</p>
        {step===0&&<>
          <p>O HMD continua online até a confirmação e o reinício. O assistente não desliga o Supabase.</p>
          <DiskList disks={status.disks??[]} highlight={driveOf(status.database)}/>
          {status.suggested&&<p className="text-xs text-blue-900">Sugestão: o disco com mais espaço livre. Use "Escolher" para outra pasta.</p>}
          {(["database","media"] as const).map(k=><div key={k} className="flex items-center gap-3">
            <div className="min-w-0 grow"><b>{k==="database"?"Banco de dados":"Cópia protegida das mídias"}</b><div className="break-all text-xs text-slate-600">{status[k]}</div></div>
            {!status.locked&&(k==="media"||status.state==="new")&&<button className="flex items-center gap-1 rounded-lg border px-3 py-2" type="button" onClick={()=>void execute(k)}><FolderOpen size={15}/>Escolher</button>}
          </div>)}
          <label className="flex items-center gap-2"><input type="checkbox" checked={backup} disabled={backup&&!backupChecked}
            onChange={e=>{setBackupChecked(e.target.checked);writeBackup(owner,e.target.checked)}}/>Confirmei uma cópia de segurança recuperável da emissora.</label>
          {(status.state==="new"||status.state==="resume")&&<button className={button} disabled={!backup} type="button" onClick={()=>void execute("prepare")}>{status.state==="resume"?"Retomar preparação":"Preparar PostgreSQL"}</button>}
          {status.api&&<p className="text-xs text-emerald-800">PostgreSQL preparado neste computador.</p>}
        </>}
        {step===1&&<>
          {passwordFields}
          {password&&repeat&&password!==repeat&&<p className="text-xs text-red-800">As senhas não conferem.</p>}
        </>}
        {step===2&&<>
          <p>Programação, apresentadores, roteiros, agenda, comercial, músicas, históricos, configurações e mídias compatíveis. As configurações de origem ficam também no arquivo protegido.</p>
          {!passwordReady&&<p className="text-xs text-amber-900">Volte ao passo 2 e digite a senha local para importar.</p>}
          <button type="button" className={button} disabled={!passwordReady} onClick={()=>void execute("import")}>{p?"Revalidar e retomar":"Importar dados da emissora"}</button>
        </>}
        {step===3&&<>
          {import.meta.env.MODE==="hmd-r5"&&!status.activationAllowed?<p>Ativação definitiva desabilitada nesta versão. A operação online permanece ativa.</p>:<>
            <h4 className="font-semibold">{p?.recovered?"Recuperar perfil do Plano A":"Confirmar entrada em operação"}</h4>
            <p>{p?.recovered?"O banco já confirmou a ativação. Digite novamente a senha local para recuperar o acesso neste computador. Os registros não serão importados novamente.":"Digite novamente a senha local. A origem será conferida antes de conceder autoridade ao principal."}</p>
            {passwordFields}
            <button type="button" className={button} disabled={!passwordReady} onClick={()=>void execute("activate")}>{p?.recovered?"Recuperar perfil":"Revisar e ativar Plano A"}</button>
          </>}
        </>}
        <div className="flex justify-between border-t border-slate-100 pt-3">
          <button type="button" className={secondary} disabled={step===0} onClick={()=>setView(step-1)}>Voltar</button>
          {step<3&&<button type="button" className={secondary} disabled={!canContinue} onClick={()=>setView(step+1)}>Continuar</button>}
        </div>
      </fieldset>}
      {status.canMove&&!status.active&&<div className="space-y-2 rounded-xl bg-slate-50 p-3">
        <b>Mover banco local para outra pasta</b>
        <p className="text-xs text-slate-600">Disponível enquanto o Plano A não está ativado. O PostgreSQL local é parado, a pasta de dados é copiada, a cópia é conferida arquivo por arquivo, o banco é reiniciado no novo local e validado. Só então a pasta antiga é apagada. Nada é alterado no Supabase.</p>
        <p className="break-all text-xs">Banco atual: <b>{status.database}</b></p>
        <DiskList disks={status.disks??[]} highlight={driveOf(status.database)}/>
        <button type="button" disabled={busy||running(p)} className="rounded-lg border px-3 py-2 disabled:opacity-40" onClick={()=>void local("move")}>Mover banco local…</button>
      </div>}
      {(status.active||step===3)&&status.api&&<div className="rounded-xl bg-slate-50 p-3">
        <b>Pareamento LAN (opcional)</b>
        <p className="text-xs text-slate-600">Permite que os computadores secundários leiam este banco pela rede da rádio.</p>
        {status.certificate?<p className="mt-1 text-xs">Certificado da LAN presente neste computador.</p>:
          <button type="button" disabled={busy} className="mt-2 rounded-lg border px-3 py-2" onClick={()=>void execute("lan")}>Preparar pareamento LAN</button>}
      </div>}
    </>}
    {p&&<ActivationProgressPanel progress={p} cancellable={!!status?.cancellable} onCancel={()=>void local("cancel")}
      failure={p.reason?messages[p.reason]||"Divergência na importação. Mantenha a operação online e revise os registros antes de prosseguir.":undefined}/>}
    {error&&<p role="alert">{error}</p>}
  </section>
}
