import {parseCuriositySheet,type CuriosityInput} from "@/lib/curiosityImport";
type Row=CuriosityInput&{operation_id:string};
type Receipt={operation_id:string;status:"inserted"|"existing"|"blocked"};
export function prepareLocalCuriosityImport(rows:Record<string,unknown>[]){
  const parsed=parseCuriositySheet(rows);
  const valid=parsed.items.filter(item=>item.artista.length<=500&&item.musica.length<=500&&item.curiosidade.length<=16000);
  return {rows:valid.map(item=>({...item,operation_id:crypto.randomUUID()})),invalid:parsed.invalid+parsed.items.length-valid.length,duplicates:parsed.duplicates};
}
export function createLocalCuriosityImport(rows:Row[]){
  let offset=0,inserted=0,existing=0,blocked=0,running=false;
  return {
    status:()=>({processed:offset,total:rows.length,inserted,existing,blocked}),
    async run(send:(batch:Row[])=>Promise<unknown>,progress:()=>void){
      if(running)throw Error("Importação em andamento");running=true;
      try{
        while(offset<rows.length){
          const batch:Row[]=[];
          for(const row of rows.slice(offset,offset+20)){
            if(new TextEncoder().encode(JSON.stringify({rows:[...batch,row]})).length>60000){
              if(!batch.length)throw Error("Curiosidade excede limite de importação");
              break;
            }
            batch.push(row);
          }
          const result=await send(batch) as {confirmed:Receipt[]};
          const expected=new Set(batch.map(row=>row.operation_id));
          if(!Array.isArray(result?.confirmed)||result.confirmed.length!==batch.length||
             result.confirmed.some(row=>!expected.delete(row.operation_id)||!["inserted","existing","blocked"].includes(row.status))||expected.size)
            throw Error("Gravação não confirmada");
          for(const receipt of result.confirmed){if(receipt.status==="inserted")inserted++;else if(receipt.status==="existing")existing++;else blocked++;}
          offset+=batch.length;progress();
        }
      }finally{running=false;}
    },
  };
}
