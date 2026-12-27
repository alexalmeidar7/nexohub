import {useCallback,useEffect,useState,type ReactNode} from "react";
import {AlertCircle,Check,CheckCircle2,ChevronDown,HardDrive,Loader2,WifiOff} from "lucide-react";
import ActivationProgressPanel from "./ActivationProgressPanel";
import {formatDuration,formatGb,overallPercent,running,simpleLine,startStep,START_STEPS,type OperationProgress} from "@/lib/activationProgress";
import {supabase} from "@/integrations/supabase/client";

// "Usar o House Mix sem internet": the Plan A wizard for a radio operator. One screen at a time, one
// main button, plain words. Technical names (PostgreSQL, API, LAN, folders) only in "Detalhes técnicos".
type Progress=OperationProgress&{recovered?:boolean};
type Disk={drive:string;free:number;size:number;label:string};
type Schedule={owner:string;at:number};
export type ActivationStatus={state:"new"|"resume"|"prepared"|"partial"|"other";certificate:boolean;api:boolean;lan:boolean;busy:boolean;active:boolean;
  database:string;media:string;locked:boolean;progress?:Progress;activationAllowed?:boolean;switchAllowed?:boolean;disks?:Disk[];canMove?:boolean;cancellable?:boolean;
  suggested?:boolean;recommended?:string|null;chosenDrive?:string|null;schedule?:Schedule|null;minFree?:number;
  /** The local password already exists (true), does not exist yet (false), or is not known yet (null). */
  password?:boolean|null};
type Screen="where"|"move"|"backup"|"password"|"done"|"pick-time"|"later"|"change";

/** One message for every error code the activation can return (checked by a test). */
export const activationReasons:Record<string,string>={
  "package-key":"A chave do pacote não confere. Digite a chave entregue com o pacote desta rádio.","package-format":"Este arquivo não é um pacote do House Mix ou está incompleto. Copie o pacote de novo.",package:"Não foi possível abrir o pacote desta rádio. Nada foi copiado nem apagado.",
  "package-existing":"Este computador já tem dados da rádio no banco local. Nada foi substituído. Feche e abra o House Mix e entre com a senha local, ou chame o suporte.",
  "local-login":"E-mail ou senha local incorretos.",
  "local-login-locked":"Muitas tentativas com a senha errada. Aguarde 5 minutos e tente de novo.",
  identity:"Entre de novo com a conta titular da rádio e tente outra vez.",station:"Não foi possível confirmar a rádio desta conta.",
  principal:"O computador principal da rádio mudou. Confira antes de continuar.",existing:"Já existe uma instalação ou pasta com esse nome. Nada foi apagado.",
  changed:"Os dados da rádio mudaram durante a cópia. Comece de novo para copiar a versão atual.",path:"Escolha uma pasta deste computador, fora do Google Drive e do OneDrive.",
  source:"A leitura dos dados da rádio falhou. Confira a internet e tente de novo.",quota:"O serviço pediu uma pausa nas leituras. Tente mais tarde.",
  password:"Nada foi copiado nem alterado. Digite a senha local de novo, a mesma criada na primeira cópia.",media:"Algumas músicas ou imagens precisam de revisão antes de continuar.",
  count:"A lista de dados veio incompleta. Tente de novo em alguns minutos.",archive:"A cópia guardada não confere. Ela foi mantida para revisão.",
  authority:"Outro computador já está no comando desta rádio. Não crie um segundo.",capacity:"A rádio tem mais dados do que esta cópia consegue levar de uma vez.",
  locked:"Esta rádio ainda não está liberada para usar sem internet.",runtime:"O banco deste computador não respondeu. Nada foi apagado.",
  database:"O House Mix não conseguiu entrar no banco deste computador. Nada foi apagado. Use “Enviar diagnóstico” para ver a causa.",
  worker:"A etapa parou sem terminar. Nada foi apagado. Use “Enviar diagnóstico” para ver a causa.",
  cancelled:"Você parou a cópia. Nada foi apagado.",space:"Não há espaço livre suficiente nesse disco.",running:"O banco ainda estava em uso. Tente de novo.",
  integrity:"A conferência não bateu. O banco anterior foi mantido.",
  programs:"Esta rádio ainda não tem programação cadastrada. Cadastre os programas e tente de novo.",
  settings:"As configurações da rádio vieram com outra conta. Nada foi copiado nem alterado. Entre com a conta titular e tente de novo.",
  partial:"Uma instalação anterior do banco deste computador ficou pela metade. Nada foi apagado. Use “Enviar diagnóstico” para conferirmos antes de continuar.",
  incomplete:"Os dados da rádio vieram incompletos da internet. Nada foi copiado nem alterado. Confira a rádio no House Mix online e tente de novo.",review:"A carga não terminou por um motivo inesperado. Nada foi apagado. Clique em carregar mais uma vez; se repetir, avise o suporte.",
};
// Shown while the final switch is not released (same text as desktop/plan-a-activation-lock.cjs).
const FINAL_SWITCH_LOCKED="Mudança final: em breve. Sua internet está normal e não há nada para fazer aqui.";
const backupKey=(owner:string)=>"hmd-plan-a-backup-confirmed:"+owner;
const readBackup=(owner:string)=>{try{return localStorage.getItem(backupKey(owner))==="1"}catch{return false}};
const writeBackup=(owner:string)=>{try{localStorage.setItem(backupKey(owner),"1")}catch{/* storage unavailable */}};
const driveOf=(folder?:string)=>folder&&/^[a-z]:/i.test(folder)?folder.slice(0,2).toUpperCase():"";
const letter=(drive?:string)=>(drive??"").replace(/:$/,"");
const when=(at:number)=>new Date(at).toLocaleString("pt-BR",{weekday:"long",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
const localInput=(at:number)=>{const d=new Date(at-new Date(at).getTimezoneOffset()*60000);return d.toISOString().slice(0,16)};
function nextAt(hour:number,dayOffset=0){const d=new Date();d.setDate(d.getDate()+dayOffset);d.setHours(hour,0,0,0);return d.getTime()}

const primaryClass="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#0055ff] px-6 text-lg font-semibold text-white hover:bg-[#0049dd] disabled:bg-slate-300 disabled:text-slate-600";
const secondaryClass="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-slate-100 px-5 text-lg font-semibold text-slate-900 hover:bg-slate-200 disabled:text-slate-400";
const linkClass="text-base font-semibold text-[#0047d6] underline underline-offset-4 hover:text-[#0033a0] disabled:text-slate-400 disabled:no-underline";

/** The main button; when it cannot be used, the reason is written right next to it. */
function Primary({children,onClick,blocked}:{children:ReactNode;onClick:()=>void;blocked?:string}){
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
    <button data-nexo-skip="" type="button" className={primaryClass} disabled={!!blocked} onClick={onClick}>{children}</button>
    {blocked&&<p className="text-base text-slate-700" data-testid="blocked-reason">{blocked}</p>}
  </div>;
}
function Title({children,sub}:{children:ReactNode;sub?:ReactNode}){
  return <div className="space-y-2"><h3 className="text-2xl font-bold text-slate-950">{children}</h3>{sub&&<p className="text-lg text-slate-800">{sub}</p>}</div>;
}

export default function StationActivation({owner,allowed,principal,email}:{owner:string;allowed:boolean;principal?:string;email?:string}){
  const desktop=window.houseMixDesktop,call=desktop?.stationActivation;
  const [status,setStatus]=useState<ActivationStatus>(),[error,setError]=useState(""),[working,setWorking]=useState(false);
  const [screen,setScreen]=useState<Screen|null>(null),[password,setPassword]=useState(""),[repeat,setRepeat]=useState("");
  const [moveTo,setMoveTo]=useState(""),[pickAt,setPickAt]=useState<number|null>(()=>nextAt(23)),[server,setServer]=useState<HouseMixLocalServerDetail|null>(null);
  const [notice,setNotice]=useState(""),[fixing,setFixing]=useState(false),[dismissed,setDismissed]=useState<number|undefined>();
  const refresh=useCallback(async()=>{
    if(!call)return;
    const state=await call("status",{owner,email}) as ActivationStatus;
    setStatus(state);
    return state;
  },[owner,email,call]);
  useEffect(()=>{
    if(!call)return;
    let stopped=false,timer:ReturnType<typeof setTimeout>;
    async function poll(){
      let ms=12000;
      try{const s=await refresh();if(s?.busy)ms=1200;setError("")}
      catch{setError("Não foi possível consultar este computador agora. Tentando de novo…");ms=30000}
      if(!stopped)timer=setTimeout(poll,ms);
    }
    void poll();return()=>{stopped=true;clearTimeout(timer)};
  },[call,refresh,working]);
  // The station database starts by itself when House Mix opens; this screen only reports it.
  useEffect(()=>{
    let active=true;
    const off=desktop?.onLocalServerDetail?.(detail=>{if(active)setServer(detail)});
    void desktop?.getLocalServerDetail?.().then(detail=>{if(active)setServer(s=>s??detail)}).catch(()=>{});
    return()=>{active=false;off?.()};
  },[desktop]);
  // A copy that starts or finishes takes the screen back to the station's real state.
  const phase=status?.progress?.phase,finished=status?.progress?.finishedAt;
  useEffect(()=>{if(phase==="verified"||phase==="start-runtime"||phase==="prepare")setScreen(s=>s==="change"?s:null)},[phase,finished]);
  // Time of a scheduled change: House Mix asks, and this screen opens on the confirmation.
  useEffect(()=>desktop?.onPlanADue?.(()=>setScreen("change")),[desktop]);

  async function session(){
    const {data}=await supabase.auth.getSession();
    if(!data.session||data.session.user.id!==owner)throw Error("identity");
    return data.session.access_token;
  }
  async function act(action:string,extra:Record<string,unknown>={},withSession=false){
    if(!call||working)return false;
    setWorking(true);setError("");setNotice("");
    try{
      await call(action,{owner,...(withSession?{token:await session()}:{}),...extra});
      await refresh();
      return true;
    }catch(e){
      const code=/(\w+)$/.exec(String((e as Error)?.message??""))?.[1]??"";
      setError(["space","path","existing"].includes(code)?activationReasons[code]:"Não deu certo agora. Confira se a conta titular está conectada e tente de novo.");
      return false;
    }finally{setWorking(false)}
  }
  async function begin(){
    const secret=password;setPassword("");setRepeat("");setDismissed(undefined);
    await act("start",{password:secret},true);
  }
  async function change(){
    const secret=password;setPassword("");setRepeat("");setDismissed(undefined);
    // The copy is checked again right before the switch; after a restart it is copied and checked first.
    if(status?.progress?.phase!=="verified"&&!(await act("start",{password:secret},true)))return;
    const latest=await refresh();
    if(latest?.progress?.phase!=="verified")return;
    if(await act("activate",{password:secret},true)){
      const after=await refresh();
      if(after?.active)await call?.("unschedule",{owner}).catch(()=>{});
    }
  }
  async function fixNow(){
    if(!desktop?.repairLocalServer||fixing)return;
    setFixing(true);
    try{const detail=await desktop.repairLocalServer();setServer(detail);await refresh()}
    catch{setNotice("Não foi possível corrigir agora. Tente de novo em instantes.")}
    finally{setFixing(false)}
  }
  async function diagnostic(){
    try{const r=await desktop?.saveLocalServerDiagnostic?.();if(r?.saved)setNotice("Diagnóstico salvo na pasta Documentos. Envie esse arquivo para o suporte.")}
    catch{setNotice("Não foi possível salvar o diagnóstico.")}
  }

  const wrap=(body:ReactNode,details?:ReactNode)=><section data-hm-offline="" data-nexo-skip="" className="space-y-6 rounded-2xl bg-white p-6 text-slate-900 sm:p-8" aria-labelledby="hm-offline-title">
    <div className="flex items-center gap-3">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e6eeff] text-[#0047d6]"><WifiOff size={24}/></span>
      <h2 id="hm-offline-title" className="text-xl font-bold text-slate-950">Usar o House Mix sem internet</h2>
    </div>
    {body}
    {error&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-base text-red-900">{error}</p>}
    {notice&&<p role="status" className="rounded-xl bg-slate-100 p-4 text-base">{notice}</p>}
    {details}
  </section>;

  if(!call)return wrap(<p className="text-lg">Abra esta tela no House Mix Desktop instalado no computador principal da rádio.</p>);
  if(!status)return wrap(<p className="flex items-center gap-2 text-lg"><Loader2 className="animate-spin" size={20}/>Consultando este computador…</p>);
  // Not released for this radio: nothing else, no wizard.
  if(!status.activationAllowed)return wrap(<Title sub="Avisaremos quando for liberado. Até lá, o House Mix continua funcionando normalmente com a internet.">Ainda não disponível para esta rádio</Title>);
  if(!allowed)return wrap(<Title sub={`Abra esta tela no computador principal${principal?` (${principal})`:""}, entrando com a conta titular da rádio.`}>Use o computador principal</Title>);

  const p=status.progress,busy=working||status.busy,dbExists=status.state==="prepared"||status.state==="resume";
  const serverDown=dbExists&&server&&["failed","retrying"].includes(server.phase);
  const technical=<details className="group rounded-xl bg-slate-50 p-4 text-base">
    <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold text-slate-800"><ChevronDown size={18} className="transition group-open:rotate-180"/>Detalhes técnicos</summary>
    <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
      <dt className="font-semibold">PostgreSQL</dt><dd>{status.api?"preparado e respondendo":status.state==="new"?"não preparado":status.state==="resume"?"preparação interrompida":"aguardando o servidor"}</dd>
      <dt className="font-semibold">API local</dt><dd>{server?`${server.phase}${server.code?` (${server.code})`:""}`:"sem informação"}</dd>
      {server?.stages&&<><dt className="font-semibold">Tempos</dt><dd>{Object.entries(server.stages).map(([k,v])=>`${k} ${v} ms`).join(" · ")}</dd></>}
      <dt className="font-semibold">LAN</dt><dd>{status.lan?"servidor TLS confirmado":status.certificate?"certificado presente, sem conexão confirmada":"não configurada"}</dd>
      <dt className="font-semibold">Pasta do banco</dt><dd className="break-all">{status.database||"—"}</dd>
      <dt className="font-semibold">Pasta das mídias</dt><dd className="break-all">{status.media||"—"}</dd>
      {p?.reason&&<><dt className="font-semibold">Último erro</dt><dd>{p.reason}</dd></>}
      <dt className="font-semibold">Principal</dt><dd>{principal||"não definido"}{email?` · ${email}`:""}</dd>
    </dl>
    {status.api&&!status.certificate&&<button data-nexo-skip="" type="button" className={linkClass+" mt-3"} disabled={busy} onClick={()=>void act("lan",{},true)}>Preparar pareamento LAN</button>}
    {status.api&&!status.certificate&&busy&&<span className="ml-3 text-sm">Aguarde a etapa em andamento.</span>}
  </details>;
  const serverBanner=dbExists&&server&&!status.active&&(server.phase==="slow"?
    <p role="status" className="flex items-center gap-2 rounded-xl bg-[#e6eeff] p-4 text-lg text-slate-900"><Loader2 className="animate-spin" size={20}/>Ligando o banco…</p>:
    server.phase==="recovering"?<p role="status" className="flex items-center gap-2 rounded-xl bg-[#e6eeff] p-4 text-lg text-slate-900"><Loader2 className="animate-spin" size={20}/>{server.message||"O banco está se recuperando de um desligamento. Isso pode levar alguns minutos."}</p>:
    server.phase==="repairing"?<p role="status" className="flex items-center gap-2 rounded-xl bg-[#e6eeff] p-4 text-lg"><Loader2 className="animate-spin" size={20}/>{server.message||"Corrigindo o banco…"}</p>:
    serverDown?<div role="alert" className="space-y-3 rounded-xl bg-amber-50 p-4 text-amber-950">
      <p className="flex items-center gap-2 text-lg font-bold"><AlertCircle size={22}/>O banco deste computador não ligou.</p>
      <p className="text-base">{server.cause||server.message||"O House Mix vai tentar de novo sozinho."} O House Mix tenta de novo sozinho.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button data-nexo-skip="" type="button" className={primaryClass} disabled={fixing||busy} onClick={()=>void fixNow()}>{fixing?<><Loader2 className="animate-spin" size={18}/>Corrigindo…</>:"Corrigir agora"}</button>
        {busy&&!fixing&&<span className="text-base">Aguarde a etapa em andamento terminar.</span>}
        <button data-nexo-skip="" type="button" className={linkClass} onClick={()=>void diagnostic()}>Enviar diagnóstico</button>
      </div>
    </div>:null);

  // 1. Already switched on this computer.
  if(status.active)return wrap(<div className="space-y-5">
    <Title sub="Reinicie o House Mix para abrir o modo sem internet. Faça isso fora do horário ao vivo.">
      <span className="flex items-center gap-2"><CheckCircle2 className="text-emerald-700" size={28}/>Pronto! Este computador já pode usar o House Mix sem internet</span></Title>
    <Primary onClick={()=>void desktop?.restartDesktop?.()} blocked={desktop?.restartDesktop?undefined:"Reinicie o House Mix pelo menu do Windows."}>Reiniciar agora</Primary>
  </div>,technical);
  if(status.state==="other"||status.state==="partial")return wrap(<Title sub="Há uma instalação anterior que precisa de revisão do suporte. Nada foi apagado e o House Mix continua funcionando com a internet.">Este computador precisa de revisão</Title>,technical);

  // 2. Long work in progress (copy, preparation or disk change).
  if(running(p)){
    const start=p!.operation==="start",now=startStep(p),percent=overallPercent(p);
    return wrap(<div className="space-y-5">
      <Title sub="Você pode continuar usando o House Mix normalmente enquanto isso.">{start?"Copiando os dados da rádio":p!.operation==="move"?"Mudando o banco de disco":"Trabalhando…"}</Title>
      {start?<div className="space-y-4" role="status" aria-live="polite">
        <div className="flex items-end justify-between"><p className="text-lg">{simpleLine(p!)}</p><span className="text-5xl font-bold tabular-nums text-[#0047d6]">{percent}%</span></div>
        <div className="h-4 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <div className="h-full rounded-full bg-[#0055ff] transition-[width] duration-500" style={{width:percent+"%"}}/></div>
        <ol className="grid gap-2 sm:grid-cols-4" aria-label="Etapas">
          {START_STEPS.map((label,i)=><li key={label} aria-current={i===now?"step":undefined}
            className={"flex items-center gap-2 rounded-xl p-3 text-base font-semibold "+(i<now?"bg-emerald-50 text-emerald-900":i===now?"bg-[#e6eeff] text-slate-950":"bg-slate-50 text-slate-500")}>
            {i<now?<Check size={18}/>:i===now?<Loader2 className="animate-spin" size={18}/>:<span>{i+1}.</span>}{label}</li>)}
        </ol>
        <p className="text-base text-slate-700">Tempo decorrido: {formatDuration(Date.now()-(p!.startedAt??Date.now()))}</p>
        {status.cancellable&&<div className="flex flex-wrap items-center gap-3">
          <button data-nexo-skip="" type="button" className={secondaryClass} onClick={()=>void call("cancel",{owner})}>Parar</button>
          <span className="text-base text-slate-700">Parar é seguro: nada é apagado. Depois é só começar de novo.</span></div>}
      </div>:<ActivationProgressPanel progress={p!} cancellable={!!status.cancellable} onCancel={()=>void call("cancel",{owner})}/>}
    </div>,technical);
  }

  // 3. A copy that did not finish (failure, stop or a crash in the middle).
  if(p&&(p.phase==="failed"||p.phase==="cancelled")&&dismissed!==p.finishedAt){
    return wrap(<div className="space-y-5">
      {serverBanner}
      <Title sub={activationReasons[p.reason??""]??"Algo interrompeu a etapa. Nada foi apagado."}>{p.reason==="password"?"A senha local não confere":p.phase==="cancelled"?"A cópia foi interrompida":p.operation==="move"?"O banco não mudou de disco":"A cópia não terminou"}</Title>
      {!["password","incomplete","programs"].includes(p.reason??"")&&<p className="text-base text-slate-700">{p.operation==="move"?"O banco continua no disco de antes.":"O que já foi copiado fica guardado e é conferido de novo quando você recomeçar."}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Primary onClick={()=>{setDismissed(p.finishedAt);setScreen(p.operation==="move"?"move":"password")}}>Tentar de novo</Primary>
        {(p.reason==="database"||p.reason==="worker"||p.reason==="partial")&&<button data-nexo-skip="" type="button" className={linkClass} onClick={()=>void diagnostic()}>Enviar diagnóstico</button>}
      </div>
    </div>,technical);
  }

  const verified=p?.phase==="verified";
  const schedule=status.schedule;
  const due=!!schedule&&schedule.at<=Date.now();
  // Final switch not released (1.0.116: every station): copying stays open, the change screens are not shown.
  // A change already registered on this computer can still recover its access.
  const switchLocked=status.switchAllowed===false&&!p?.recovered;
  const wanted:Screen=screen??(due?"change":verified?"done":schedule?"later":dbExists?"backup":"where");
  const current:Screen=switchLocked&&(wanted==="change"||wanted==="pick-time"||wanted==="later")?(verified?"done":dbExists?"backup":"where"):wanted;
  const lockedNote=<p role="status" className="rounded-xl bg-slate-100 p-4 text-lg text-slate-900">{FINAL_SWITCH_LOCKED}</p>;
  const backupDone=readBackup(owner);
  // Only an existing password is typed once; a new one (or one not confirmed yet) is typed twice.
  const typeOnce=status.state==="prepared"&&status.password===true;
  const passwordReason=password.length<10?"Digite a senha com pelo menos 10 caracteres.":current!=="change"&&!typeOnce&&password!==repeat?"Digite a mesma senha nos dois campos.":undefined;
  const busyReason=busy?"Aguarde: outra etapa está em andamento.":undefined;
  const serverReason=serverDown?"O banco precisa ligar primeiro. Use “Corrigir agora”.":undefined;
  const passwordInputs=(two:boolean)=><div className="grid max-w-xl gap-4">
    <div className="space-y-1"><span id="hm-offline-pw" className="block text-lg font-semibold">Senha local</span>
      <input aria-labelledby="hm-offline-pw" className="block h-12 w-full rounded-xl bg-slate-100 px-4 text-lg font-normal outline-none focus:bg-white focus:ring-2 focus:ring-[#0055ff]" type="password"
        value={password} minLength={10} maxLength={128} autoComplete={two?"new-password":"current-password"} onChange={e=>setPassword(e.target.value)}/></div>
    {two&&<div className="space-y-1"><span id="hm-offline-pw2" className="block text-lg font-semibold">Repita a senha</span>
      <input aria-labelledby="hm-offline-pw2" className="block h-12 w-full rounded-xl bg-slate-100 px-4 text-lg font-normal outline-none focus:bg-white focus:ring-2 focus:ring-[#0055ff]" type="password"
        value={repeat} minLength={10} maxLength={128} autoComplete="new-password" onChange={e=>setRepeat(e.target.value)}/></div>}
  </div>;
  const back=(to:Screen)=><button data-nexo-skip="" type="button" className={secondaryClass} onClick={()=>setScreen(to)}>Voltar</button>;

  // 4. Where to keep the data (first step: no "Voltar").
  if(current==="where"||current==="move"){
    const moving=current==="move",disks=status.disks??[],here=driveOf(status.database);
    const chosen=moving?moveTo:status.chosenDrive||"";
    const custom=!moving&&!!status.database&&!/\\HouseMix\\(HouseMix-Dados|OfflineFirst)$/i.test(status.database);
    const reason=busyReason??(!disks.length?"Nenhum disco tem espaço livre suficiente.":!chosen?"Escolha um dos discos acima.":moving&&chosen===here?"Escolha um disco diferente do atual.":undefined);
    return wrap(<div className="space-y-6">
      {moving&&serverBanner}
      <Title sub={moving?"Escolha o disco para onde o banco vai. Ele é copiado e conferido antes de qualquer troca.":"Escolha o disco deste computador onde os dados da rádio vão ficar. Já marcamos o melhor para você."}>{moving?"Mudar o banco de disco":"Onde salvar os dados"}</Title>
      {disks.length?<div role="radiogroup" aria-label="Discos" className="grid gap-3 sm:grid-cols-2">
        {disks.map(d=>{const selected=d.drive===chosen,isHere=moving&&d.drive===here;
          return <button data-nexo-skip="" key={d.drive} type="button" role="radio" aria-checked={selected} disabled={busy||isHere}
            onClick={()=>moving?setMoveTo(d.drive):void act("choose",{drive:d.drive})}
            className={"flex items-center gap-4 rounded-2xl p-5 text-left "+(selected?"bg-[#0055ff] text-white":"bg-slate-100 text-slate-950 hover:bg-slate-200")+(isHere?" opacity-80":"")}>
            <HardDrive size={30}/>
            <span className="min-w-0 grow"><span className="block text-xl font-bold">Disco {letter(d.drive)}{d.label?` · ${d.label}`:""}</span>
              <span className="block text-base">{formatGb(d.free)} livres</span></span>
            <span className="flex flex-col items-end gap-1 text-sm font-semibold">
              {isHere&&<span>O banco está aqui</span>}
              {!moving&&d.drive===status.recommended&&<span className={"rounded-full px-3 py-1 "+(selected?"bg-white text-[#0047d6]":"bg-[#e6eeff] text-[#0047d6]")}>Recomendado</span>}
              {selected&&<Check size={24}/>}
            </span>
          </button>})}
      </div>:<p className="rounded-xl bg-amber-50 p-4 text-lg text-amber-950">Nenhum disco deste computador tem {formatGb(status.minFree)} livres. Libere espaço e volte aqui.</p>}
      {custom&&<p className="text-base">Você escolheu outra pasta no disco {letter(chosen)}.</p>}
      {!moving&&<button data-nexo-skip="" type="button" className={linkClass} disabled={busy} onClick={()=>void act("database")}>Escolher outra pasta</button>}
      <div className="flex flex-wrap items-center gap-3">
        {moving&&back("backup")}
        <Primary blocked={reason} onClick={()=>moving?void act("move",{drive:chosen}).then(()=>setScreen(null)):setScreen("backup")}>{moving?`Mudar para o disco ${letter(chosen)||"…"}`:"Continuar"}</Primary>
      </div>
    </div>,technical);
  }

  // 5. Backup question, then the local password, then "Começar".
  if(current==="backup"&&!backupDone)return wrap(<div className="space-y-6">
    {serverBanner}
    <Title sub="Os dados continuam na nuvem, mas é importante ter uma cópia de segurança guardada antes de copiar tudo para este computador.">Você tem uma cópia de segurança recente da rádio?</Title>
    <div className="flex flex-wrap items-center gap-3">
      {status.state==="new"&&back("where")}
      <Primary onClick={()=>{writeBackup(owner);setNotice("");setScreen("password")}}>Sim, tenho uma cópia</Primary>
      <button data-nexo-skip="" type="button" className={linkClass} onClick={()=>setNotice("Faça a cópia de segurança da rádio antes de continuar. Quando tiver, volte aqui e responda “Sim”.")}>Ainda não tenho</button>
    </div>
  </div>,technical);
  if(current==="backup"||current==="password")return wrap(<div className="space-y-6">
    {serverBanner}
    <Title sub="Essa senha protege os dados da rádio guardados neste computador. Ela é pedida agora e de novo na hora da mudança. Não é a senha do seu login na internet: guarde-a em um lugar seguro.">
      {typeOnce?"Digite a senha local":status.state==="prepared"&&status.password==null?"Senha local":"Crie a senha local"}</Title>
    {status.state==="prepared"&&<p className="text-base text-slate-700">O banco já existe neste computador{driveOf(status.database)?`, no disco ${letter(driveOf(status.database))}`:""}. Se uma cópia anterior foi interrompida, ela continua de onde parou e é conferida.</p>}
    {status.state==="prepared"&&status.password==null&&<p className="text-base text-slate-700">Se você já criou a senha local, digite a mesma nos dois campos.</p>}
    {passwordInputs(!typeOnce)}
    <div className="flex flex-wrap items-center gap-3">
      {status.state==="new"&&back("where")}
      <Primary blocked={busyReason??passwordReason??serverReason} onClick={()=>void begin()}>Começar</Primary>
    </div>
    {status.canMove&&<button data-nexo-skip="" type="button" className={linkClass} disabled={busy} onClick={()=>{setMoveTo("");setScreen("move")}}>Mudar o banco de disco</button>}
    <p className="text-base text-slate-700">Ao começar, o House Mix prepara o banco, liga, copia os dados da rádio e confere tudo sozinho. A internet continua sendo usada até a mudança.</p>
  </div>,technical);

  // 6. Done: schedule the change or leave it for later.
  if(current==="done")return wrap(<div className="space-y-6">
    <Title sub={switchLocked?"Os dados copiados ficam guardados neste computador. O House Mix continua usando a internet.":"O House Mix continua usando a internet. Escolha quando passar a usar este computador sem internet."}>
      <span className="flex items-center gap-2"><CheckCircle2 className="text-emerald-700" size={28}/>Tudo copiado e conferido</span></Title>
    {p&&<p className="text-lg">{p.rows!=null?`${new Intl.NumberFormat("pt-BR").format(p.rows)} registros`:""}{p.files!=null?` · ${new Intl.NumberFormat("pt-BR").format(p.files)} arquivos`:""}{p.startedAt&&p.finishedAt?` · levou ${formatDuration(p.finishedAt-p.startedAt)}`:""}</p>}
    {switchLocked?<>
      {lockedNote}
      {schedule&&<button data-nexo-skip="" type="button" className={linkClass} disabled={busy} onClick={()=>void act("unschedule")}>Cancelar o agendamento anterior</button>}
    </>:<div className="flex flex-wrap items-center gap-3">
      <Primary onClick={()=>setScreen("pick-time")}>Agendar mudança</Primary>
      <button data-nexo-skip="" type="button" className={secondaryClass} onClick={()=>setScreen("later")}>Deixar para depois</button>
    </div>}
  </div>,technical);
  if(current==="pick-time"){
    const options=[{label:"Hoje às 23h",at:nextAt(23)},{label:"Amanhã às 3h",at:nextAt(3,1)}].filter(o=>o.at>Date.now()+60000);
    const reason=busyReason??(!pickAt||pickAt<=Date.now()+60000?"Escolha um horário daqui a pelo menos 1 minuto.":pickAt>Date.now()+29*864e5?"Escolha um horário nos próximos 29 dias.":undefined);
    return wrap(<div className="space-y-6">
      <Title sub="Escolha um horário fora do ao vivo. Nesse horário o House Mix vai pedir a senha local para fazer a mudança. Deixe o programa aberto.">Quando mudar?</Title>
      <div role="radiogroup" aria-label="Horário" className="grid gap-3 sm:grid-cols-3">
        {options.map(o=><button data-nexo-skip="" key={o.label} type="button" role="radio" aria-checked={pickAt===o.at} onClick={()=>setPickAt(o.at)}
          className={"rounded-2xl p-5 text-left text-xl font-bold "+(pickAt===o.at?"bg-[#0055ff] text-white":"bg-slate-100 hover:bg-slate-200")}>{o.label}</button>)}
        <div className="rounded-2xl bg-slate-100 p-5"><span id="hm-offline-when" className="block text-xl font-bold">Outro horário</span>
          <input type="datetime-local" aria-labelledby="hm-offline-when" className="mt-2 block h-12 w-full rounded-xl bg-white px-4 text-lg font-normal" value={pickAt?localInput(pickAt):""}
            onChange={e=>setPickAt(e.target.value?new Date(e.target.value).getTime():null)}/></div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {back("done")}
        <Primary blocked={reason} onClick={()=>void act("schedule",{at:pickAt}).then(ok=>ok&&setScreen("later"))}>Confirmar horário</Primary>
      </div>
    </div>,technical);
  }
  if(current==="later")return wrap(<div className="space-y-6">
    <Title sub={schedule?"Nesse horário o House Mix vai pedir a senha local para mudar. Deixe o programa aberto.":"Os dados copiados ficam guardados neste computador. Quando quiser, volte aqui."}>
      {schedule?`Mudança agendada para ${when(schedule.at)}`:"Tudo bem, fica para depois"}</Title>
    <div className="flex flex-wrap items-center gap-3">
      {schedule?<Primary onClick={()=>setScreen("change")}>Mudar agora</Primary>:<Primary onClick={()=>setScreen("pick-time")}>Agendar mudança</Primary>}
      {schedule&&<button data-nexo-skip="" type="button" className={secondaryClass} disabled={busy} onClick={()=>void act("unschedule").then(()=>setScreen(verified?"done":null))}>Cancelar agendamento</button>}
    </div>
  </div>,technical);

  // 7. The change itself: password, the usual confirmation and a final check of the copy.
  return wrap(<div className="space-y-6">
    {serverBanner}
    <Title sub={p?.recovered?"A mudança já foi registrada. Digite a senha local para recuperar o acesso neste computador.":"Digite a senha local. O House Mix confere a cópia mais uma vez e pede sua confirmação antes de mudar."}>
      {p?.recovered?"Recuperar o acesso neste computador":"Mudar para o modo sem internet"}</Title>
    {passwordInputs(false)}
    <div className="flex flex-wrap items-center gap-3">
      {back(verified?"done":"later")}
      <Primary blocked={busyReason??passwordReason??serverReason} onClick={()=>void change()}>{p?.recovered?"Recuperar acesso":"Mudar agora"}</Primary>
    </div>
  </div>,technical);
}
