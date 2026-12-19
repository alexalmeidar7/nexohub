import type {createHmoCommercialClient} from "@/lib/hmoLocalCommercial";
import type {CommercialRow} from "@/hooks/useLocalCommercial";
import type {Roteiro} from "./tp-utils";
import DOMPurify from "dompurify";

export const cleanTpText=(text:string,html:boolean)=>html?DOMPurify.sanitize(text):text;
export type TpClient=Pick<ReturnType<typeof createHmoCommercialClient>,"request"|"teleprompter">;
export function createTpLocal(client:TpClient){
  async function active(){
    const catalog=await client.request("commercial-list","teleprompters") as {rows:CommercialRow[]};
    const row=catalog.rows.filter(row=>row.data.ativo===true).sort((a,b)=>
      String(b.data.created_at??"").localeCompare(String(a.data.created_at??""))||a.id.localeCompare(b.id))[0];
    return row??await client.teleprompter.ensureActive() as CommercialRow;
  }
  let saves=Promise.resolve();
  return {
    ...client.teleprompter,
    active,
    save(text:string,html:boolean){
      const task=saves.then(async()=>{
        const row=await active();
        if(!row)throw Error("Nenhum teleprompter ativo.");
        await client.request("commercial-save",{domain:"teleprompters",id:row.id,expectedVersion:row.version,
          operationId:crypto.randomUUID(),inactive:false,data:{texto_atual:cleanTpText(text,html),is_html:html}});
      });
      saves=task.catch(()=>{});
      return task;
    },
    async scripts(){
      const result=await (client.request.scriptTicker?.()??client.request("script-list")) as {rows:{id:string;data:Record<string,unknown>}[]};
      return result.rows.filter(row=>!row.data.inactive).slice(0,30).map(({id,data})=>({
        id,programa_nome:String(data.program??""),titulo:String(data.title??""),
        data_programa:String(data.airDate??""),horario:String(data.airTime??""),conteudo_html:"",numero_roteiro:null,
      })) as Roteiro[];
    },
    async script(id:string){
      const result=await client.request("script-get",id) as {data:{text?:string}};
      return result.data.text??"";
    },
  };
}
export type TpLocal=ReturnType<typeof createTpLocal>;
