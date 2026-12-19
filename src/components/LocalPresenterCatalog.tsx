import {useState,type FormEvent} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {useLocalCommercial,type CommercialRow,type LocalProgramsRequest} from "@/hooks/useLocalCommercial";
import LocalCommercialImage from "./LocalCommercialImage";

const fields={nome:"Nome",cargo:"Cargo",categoria:"Categoria",instagram:"Instagram",whatsapp:"WhatsApp"} as const;
const images={foto:"Foto",background_url:"Imagem de fundo"} as const;
export default function LocalPresenterCatalog({request}:{request:LocalProgramsRequest}){
  const catalogue=useLocalCommercial("presenters",request);
  const [editing,setEditing]=useState<CommercialRow|null>();
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy||!catalogue.canWrite)return;
    const form=new FormData(event.currentTarget);
    const data:Record<string,unknown>=Object.fromEntries(Object.keys(fields).map(field=>[field,String(form.get(field)??"")]));
    data.ativo=form.get("ativo")==="on";
    setBusy(true);setMessage("");
    try{
      for(const field of Object.keys(images)){
        const file=form.get(field);
        if(file instanceof File&&file.size){
          data[field]=await request("commercial-upload",{domain:"presenters",bytes:new Uint8Array(await file.arrayBuffer()),mime:file.type});
        }
      }
      await catalogue.commit(editing?.id??null,editing?.version??0,data);
      setEditing(undefined);
      setMessage("Apresentador salvo.");
    }catch(error){setMessage(error instanceof Error?error.message:"Não foi possível salvar o apresentador.");}
    finally{setBusy(false);}
  }
  return <section className="space-y-4">
    <Button disabled={!catalogue.canWrite||busy||catalogue.unconfirmed} onClick={()=>{setEditing(null);setMessage("");}}>Novo apresentador</Button>
    {catalogue.error&&<p role="alert">{catalogue.error}</p>}
    {message&&<p role="status">{message}</p>}
    {editing!==undefined&&<form key={editing?.id??"new"} className="max-w-lg space-y-3" onSubmit={save}>
      {Object.entries(fields).map(([field,label])=><label key={field} className="block">{label}
        <Input name={field} required={field==="nome"} maxLength={120} defaultValue={String(editing?.data[field]??"")}/>
      </label>)}
      {Object.entries(images).map(([field,label])=><div key={field}>
        {typeof editing?.data[field]==="string"&&<div className="w-24"><LocalCommercialImage request={request} reference={String(editing.data[field])} alt={label}/></div>}
        <label className="block">{label}<Input name={field} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif"/></label>
      </div>)}
      <label className="flex items-center gap-2"><input name="ativo" type="checkbox" defaultChecked={editing?.data.ativo!==false}/>Ativo</label>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy||!catalogue.canWrite}>Salvar</Button>
        <Button type="button" variant="outline" disabled={busy||catalogue.unconfirmed} onClick={()=>setEditing(undefined)}>Cancelar</Button>
      </div>
    </form>}
    {catalogue.loading?<p role="status">Carregando apresentadores…</p>:<ul className="space-y-2">
      {catalogue.rows.map(row=><li key={row.id} className="flex items-center justify-between gap-3 border-b pb-2">
        <span>{String(row.data.nome??"")}{row.data.ativo===false?" (inativo)":""}</span>
        <Button variant="outline" disabled={!catalogue.canWrite||busy||catalogue.unconfirmed} onClick={()=>{setEditing(row);setMessage("");}}>Editar</Button>
      </li>)}
    </ul>}
  </section>;
}
