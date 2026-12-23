import {useEffect,useRef,useState} from "react";
import { localErrorText } from "@/lib/localErrorText";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {prepareLocalCuriosityImport,createLocalCuriosityImport} from "@/lib/localCuriosityImport";
import {Textarea} from "@/components/ui/textarea";

type Row={artista:string;musica:string;curiosidade?:string;version?:number;ultima?:string};
type Page={rows:Row[];total:number;offset:number;limit:number};
type Edit={artista:string;musica:string;curiosidade:string;expected_version:number;operation_id:string};
type Bridge=NonNullable<NonNullable<Window["houseMixDesktop"]>["localMusic"]>;
const limit=50;
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);

export default function LocalMusicCatalog({call,writer}:{call:Bridge;writer:boolean}){
  const [kind,setKind]=useState<"known"|"missing">("missing"),[offset,setOffset]=useState(0);
  const [page,setPage]=useState<Page|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(false);
  const [revision,reload]=useState(0),[edit,setEdit]=useState<Edit|null>(null),[saving,setSaving]=useState(false);
  const [uncertain,setUncertain]=useState(false);
  const savingRef=useRef(false);
  const fileRef=useRef<HTMLInputElement>(null),jobRef=useRef<ReturnType<typeof createLocalCuriosityImport>|null>(null);
  const [importing,setImporting]=useState(false),[importStatus,setImportStatus]=useState(""),[importPending,setImportPending]=useState(false);
  useEffect(()=>{
    let active=true;setLoading(true);setError("");setPage(null);
    void call("catalog",{kind,offset,limit}).then(value=>{
      if(active){const next=value as Page;if(!Array.isArray(next.rows)||!Number.isSafeInteger(next.total))throw Error("Resposta de catálogo inválida");setPage(next);}
    }).catch(e=>{if(active)setError(errorText(e));}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[call,kind,offset,revision]);
  function select(row?:Row){
    setError("");setUncertain(false);
    setEdit({artista:row?.artista??"",musica:row?.musica??"",curiosidade:row?.curiosidade??"",
      expected_version:row?.version??0,operation_id:crypto.randomUUID()});
  }
  async function save(){
    if(!edit||savingRef.current)return;
    savingRef.current=true;setSaving(true);setError("");
    try{
      const result=await call("save-curiosity",edit) as {version:number};
      if(!Number.isSafeInteger(result.version)||result.version!==edit.expected_version+1)throw Error("Confirmação inválida");
      setEdit(null);setUncertain(false);setOffset(0);reload(v=>v+1);
    }catch(e){
      const text=errorText(e);setError(text);
      // Keep exact operation ID and payload if the response may have been lost.
      // A known conflict requires reloading before attempting a new edit.
      if(!/catalog_version_conflict|blocked_music_catalog_edit|invalid_catalog_edit|music_primary_required/.test(text))setUncertain(true);
    }finally{savingRef.current=false;setSaving(false);}
  }
  async function runImport(){
    const job=jobRef.current;if(!job||importing)return;
    setImporting(true);setError("");
    const progress=()=>{const s=job.status();setImportStatus(`Importando ${s.processed} de ${s.total}…`);};
    try{await job.run(batch=>call("import-curiosities",batch),progress);
      const s=job.status();setImportStatus(`Importação concluída: ${s.inserted} cadastradas, ${s.existing} já existentes, ${s.blocked} bloqueadas.`);
      jobRef.current=null;setImportPending(false);setOffset(0);reload(v=>v+1);
    }catch(e){setError(errorText(e));setImportPending(true);setOffset(0);reload(v=>v+1);}
    finally{setImporting(false);}
  }
  async function readFile(file:File){
    if(file.size>10*1024*1024){setError("Planilha excede 10 MB");return;}
    setImporting(true);setError("");
    try{
      const XLSX=await import("xlsx"),wb=XLSX.read(await file.arrayBuffer(),{type:"array",sheetRows:10002});
      const sheet=wb.Sheets[wb.SheetNames[0]];
      if(!sheet)throw Error("Planilha vazia");
      const rows=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:""});
      if(rows.length>10000)throw Error("Limite de 10.000 linhas por importação");
      const result=prepareLocalCuriosityImport(rows);
      if(!result.rows.length)throw Error("Nenhuma curiosidade válida");
      jobRef.current=createLocalCuriosityImport(result.rows);setImportPending(true);
      setImportStatus(`${result.rows.length} curiosidades prontas. ${result.invalid} inválidas, ${result.duplicates} repetidas na planilha.`);
    }catch(e){setError(errorText(e));}finally{setImporting(false);}
  }
  return <section className="space-y-3 border rounded-md p-4">
    <div className="flex gap-2 flex-wrap items-center">
      <h2 className="font-semibold mr-2">Curiosidades locais</h2>
      <Button variant={kind==="missing"?"default":"outline"} disabled={!!edit} onClick={()=>{setKind("missing");setOffset(0);}}>Pendentes</Button>
      <Button variant={kind==="known"?"default":"outline"} disabled={!!edit} onClick={()=>{setKind("known");setOffset(0);}}>Cadastradas</Button>
      <Button variant="outline" disabled={loading||!!edit} onClick={()=>reload(v=>v+1)}>Atualizar</Button>
      {writer&&<><Button variant="outline" disabled={!!edit||importing||importPending} onClick={()=>select()}>Adicionar</Button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls" hidden onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void readFile(file);}}/>
        <Button variant="outline" disabled={!!edit||importing||importPending} onClick={()=>fileRef.current?.click()}>Importar Excel</Button></>}
    </div>
    {importStatus&&<p role="status" className="text-sm">{importStatus}</p>}
    {importPending&&<Button disabled={importing} onClick={()=>void runImport()}>{importing?"Importando…":"Iniciar ou retomar importação"}</Button>}
    {error&&<p role="alert" className="text-sm text-destructive">{localErrorText(error)}</p>}
    {edit&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void save();}}>
      <Input aria-label="Artista" placeholder="Artista" maxLength={500} required disabled={saving||uncertain||edit.expected_version>0} value={edit.artista} onChange={e=>setEdit({...edit,artista:e.target.value})}/>
      <Input aria-label="Música" placeholder="Música" maxLength={500} required disabled={saving||uncertain||edit.expected_version>0} value={edit.musica} onChange={e=>setEdit({...edit,musica:e.target.value})}/>
      <Textarea aria-label="Curiosidade" placeholder="Curiosidade" maxLength={16000} required disabled={saving||uncertain} value={edit.curiosidade} onChange={e=>setEdit({...edit,curiosidade:e.target.value})}/>
      {uncertain&&<p className="text-sm">Confirmação ainda não recebida. Reenvie a mesma operação; não altere o conteúdo até confirmar.</p>}
      <div className="flex gap-2"><Button type="submit" disabled={saving||!edit.artista.trim()||!edit.musica.trim()||!edit.curiosidade.trim()}>{uncertain?"Confirmar novamente":"Salvar"}</Button>
      <Button type="button" variant="outline" disabled={saving||uncertain} onClick={()=>{setEdit(null);reload(v=>v+1);}}>Cancelar</Button></div>
    </form>}
    {loading?<p>Carregando catálogo local...</p>:page&&<>
      <p className="text-sm">{page.total.toLocaleString("pt-BR")} registros</p>
      <div className="max-h-96 overflow-auto">
        {page.rows.map(row=><div key={JSON.stringify([row.artista,row.musica])} className="border-b py-2 flex gap-3 items-start justify-between">
          <div><p className="text-sm font-medium">{row.artista} — {row.musica}</p>{row.curiosidade&&<p className="text-sm">{row.curiosidade}</p>}</div>
          {writer&&<Button size="sm" variant="outline" disabled={!!edit||importing||importPending} onClick={()=>select(row)}>{kind==="missing"?"Preencher":"Editar"}</Button>}
        </div>)}
      </div>
      <div className="flex gap-2 items-center text-sm"><Button variant="outline" disabled={offset===0||!!edit} onClick={()=>setOffset(v=>Math.max(0,v-limit))}>Anterior</Button>
      <span>{page.total?offset+1:0}–{Math.min(offset+page.rows.length,page.total)} de {page.total}</span>
      <Button variant="outline" disabled={offset+limit>=page.total||!!edit} onClick={()=>setOffset(v=>v+limit)}>Próxima</Button></div>
    </>}
  </section>;
}
