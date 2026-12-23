import {useEffect,useRef,useState} from "react";
import { localErrorText } from "@/lib/localErrorText";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
type Bridge=NonNullable<NonNullable<Window["houseMixDesktop"]>["localMusic"]>;
type Row={term:string;active:boolean;version:number};
type Page={rows:Row[];total:number};
type Edit={term:string;active:boolean;expected_version:number;operation_id:string};
const limit=50;
export default function LocalMusicBlocked({call,writer}:{call:Bridge;writer:boolean}){
  const [page,setPage]=useState<Page|null>(null),[offset,setOffset]=useState(0),[refresh,setRefresh]=useState(0);
  const [term,setTerm]=useState(""),[error,setError]=useState(""),[edit,setEdit]=useState<Edit|null>(null),[saving,setSaving]=useState(false);
  const busy=useRef(false);
  useEffect(()=>{
    let active=true;setPage(null);
    void call("catalog",{kind:"blocked",offset,limit}).then(value=>{
      if(active){const p=value as Page;if(!Array.isArray(p.rows)||!Number.isSafeInteger(p.total))throw Error("Lista inválida");setPage(p);}
    }).catch(e=>{if(active)setError(e instanceof Error?e.message:String(e));});
    return()=>{active=false;};
  },[call,offset,refresh]);
  async function save(operation:Edit){
    if(busy.current)return;
    busy.current=true;setSaving(true);setEdit(operation);setError("");
    try{
      const result=await call("save-blocked",operation) as {version:number};
      if(result.version!==operation.expected_version+1)throw Error("Confirmação inválida");
      setEdit(null);setTerm("");setOffset(0);setRefresh(v=>v+1);
    }catch(e){
      const text=e instanceof Error?e.message:String(e);setError(text);
      if(/blocked_version_conflict|invalid_blocked_edit|music_primary_required/.test(text)){setEdit(null);setRefresh(v=>v+1);}
    }finally{busy.current=false;setSaving(false);}
  }
  return <section className="border rounded-md p-4 space-y-3">
    <div className="flex gap-2 items-center"><h2 className="font-semibold">BLOQUEADAS</h2><Button variant="outline" disabled={!!edit} onClick={()=>setRefresh(v=>v+1)}>Atualizar</Button></div>
    {error&&<p role="alert" className="text-sm text-destructive">{localErrorText(error)}</p>}
    {writer&&<form className="flex gap-2" onSubmit={e=>{e.preventDefault();if(term.trim()&&!edit)void save({term,active:true,expected_version:0,operation_id:crypto.randomUUID()});}}>
      <Input aria-label="Palavra bloqueada" value={term.toLocaleUpperCase("pt-BR")} onChange={e=>setTerm(e.target.value)} maxLength={500} disabled={!!edit} placeholder="Artista ou música" />
      <Button type="submit" disabled={!term.trim()||!!edit}>Adicionar</Button>
    </form>}
    {edit&&<div className="flex gap-2 items-center"><p className="text-sm">{saving?"Gravando...":"Confirmação pendente: "+edit.term}</p>{!saving&&<Button onClick={()=>void save(edit)}>Confirmar novamente</Button>}</div>}
    {!page?<p>Carregando lista local...</p>:<>
      <p className="text-sm">{page.total.toLocaleString("pt-BR")} registros (ativos e inativos)</p>
      <div className="max-h-64 overflow-auto">
        {page.rows.map(row=><div key={row.term} className="flex justify-between items-center gap-2 border-b py-2">
          <span className="font-medium text-sm">{row.term.toLocaleUpperCase("pt-BR")} {!row.active&&<span className="text-muted-foreground"> (inativa)</span>}</span>
          {writer&&<Button size="sm" variant="outline" disabled={!!edit} onClick={()=>void save({term:row.term,active:!row.active,expected_version:row.version,operation_id:crypto.randomUUID()})}>{row.active?"Desativar":"Reativar"}</Button>}
        </div>)}
      </div>
      <div className="flex gap-2 items-center text-sm"><Button variant="outline" disabled={offset===0||!!edit} onClick={()=>setOffset(v=>Math.max(0,v-limit))}>Anterior</Button>
      <span>{page.total?offset+1:0}–{Math.min(offset+page.rows.length,page.total)} de {page.total}</span><Button variant="outline" disabled={offset+limit>=page.total||!!edit} onClick={()=>setOffset(v=>v+limit)}>Próxima</Button></div>
    </>}
  </section>;
}
