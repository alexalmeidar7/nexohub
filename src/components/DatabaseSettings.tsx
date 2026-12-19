import {useEffect,useState} from "react";

type Observation={state:"checked"|"ready"|"receiving"|"failed";at:string;cursor?:number};
type Snapshot={
  postgresReady:boolean;devices:number;connections:number;queuedReads:number;activeReads:number;
  imports:{programs:number;presenters:number;musicRows:number;files:number};
  authority:{plan:string;frozen:boolean;epoch:string}|null;
  latest:{revision:string;applied_at:string}|null;
  receipt:Observation|null;capture:Observation|null;lastVerifiedBackup:string|null;
};
const date=(value:string)=>new Date(value).toLocaleString("pt-BR");

function observation(item:Observation|null){
  if(!item)return "Sem confirmação neste servidor";
  const labels={checked:"Diário consultado",ready:"Cópia local preparada",receiving:"Recebendo alterações",failed:"Falha na sincronização. Nova tentativa automática"};
  return <span role={item.state==="failed"?"alert":undefined}>{labels[item.state]} · {date(item.at)}</span>;
}

export default function DatabaseSettings(){
  const [data,setData]=useState<Snapshot>();
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let closed=false,timer:ReturnType<typeof setTimeout>;
    async function refresh(){
      let delay=15000;
      try{
        const result=await window.houseMixDesktop?.localPrograms?.("database-status") as Snapshot;
        if(!result?.postgresReady||!result.imports)throw Error();
        if(!closed){setData(result);setFailed(false)}
      }catch{
        delay=30000;
        if(!closed){setData(undefined);setFailed(true)}
      }
      if(!closed)timer=setTimeout(refresh,delay);
    }
    void refresh();
    return ()=>{closed=true;clearTimeout(timer)};
  },[]);
  if(failed)return <p role="alert">Não foi possível consultar o banco. Confira a conexão e a permissão de administrador.</p>;
  if(!data)return <p role="status">Consultando o servidor local…</p>;
  const {authority,imports,latest,capture}=data;
  return <section aria-label="Gestão do banco local" className="max-w-5xl space-y-4">
    <h2 className="text-xl font-semibold">Configurações do banco local</h2>
    <div className="grid gap-4 md:grid-cols-2">
      <article className="rounded-xl border p-4"><h3 className="font-semibold">PostgreSQL disponível</h3>
        <p>{authority?"Plano "+authority.plan+" · geração "+authority.epoch:"Sem autoridade registrada"}</p>
        {authority?.frozen&&<p role="alert">Gravação suspensa para troca de servidor</p>}
        <p>{imports.programs} programas · {imports.presenters} apresentadores</p>
        <p>{imports.musicRows} registros musicais · {imports.files} mídias no banco</p>
      </article>
      <article className="rounded-xl border p-4"><h3 className="font-semibold">Distribuição na rede local</h3>
        <p>{data.devices} dispositivos · {data.connections} conexões</p>
        <p>{data.activeReads} leituras em andamento · {data.queuedReads} na fila</p>
      </article>
      <article className="rounded-xl border p-4"><h3 className="font-semibold">Recebimento do Super Admin</h3>
        <p>{observation(data.receipt)}</p>
        <p>{latest?"Revisão aplicada "+latest.revision+" · "+date(latest.applied_at):"Nenhuma revisão aplicada"}</p>
      </article>
      <article className="rounded-xl border p-4"><h3 className="font-semibold">Envio para as reservas</h3>
        <p>{observation(capture)}</p>
        {capture?.cursor!=null&&<p>Ponto local {capture.cursor} · recebimento remoto ainda sem confirmação neste painel</p>}
        <p>{data.lastVerifiedBackup?"Backup histórico verificado em "+date(data.lastVerifiedBackup):"Sem confirmação de backup histórico nesta sessão"}</p>
      </article>
    </div>
  </section>;
}
