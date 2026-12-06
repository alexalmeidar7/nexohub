export type CuriosityInput = { artista:string; musica:string; curiosidade:string };
export const importLabel=(value:unknown)=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').trim().toLocaleLowerCase('pt-BR').replace(/\s+/g,' ');
export const importTrackKey=(a:unknown,m:unknown)=>JSON.stringify([importLabel(a),importLabel(m)]);
export function parseCuriositySheet(rows:Record<string,unknown>[]) {
  const unique=new Map<string,CuriosityInput>(); let invalid=0, duplicates=0;
  for(const row of rows){
    const values=Object.fromEntries(Object.entries(row).map(([key,value])=>[importLabel(key),String(value??'').trim()]));
    const item={artista:values.artista||values.interprete||'',musica:values.musica||values.titulo||'',curiosidade:values.curiosidade||''};
    if(!item.artista||!item.musica||!item.curiosidade){invalid++;continue;}
    const k=importTrackKey(item.artista,item.musica);if(unique.has(k)){duplicates++;continue;} unique.set(k,item);
  }
  return {items:[...unique.values()],invalid,duplicates};
}
const errorCode=(e:unknown)=>String((e as {code?:unknown})?.code??'');
const isFatal=(e:unknown)=>['42501','42P01','PGRST301','PGRST302','PGRST205','401','403'].includes(errorCode(e))||[401,403].includes(Number((e as {status?:unknown})?.status));
const rowError=(e:unknown)=>/^(22|23)/.test(errorCode(e))||Boolean((e as {rowSpecific?:boolean})?.rowSpecific);
export async function retryCuriosity<T>(task:()=>Promise<T>,sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms))):Promise<T>{
  let last:unknown;
  for(let i=0;i<3;i++){try{return await task();}catch(e){last=e;if(isFatal(e)||rowError(e))throw e;if(i<2)await sleep(300*(i+1));}}
  throw last;
}
// Split only failed batches; acknowledged batches are never submitted again.
export async function confirmedBatches<T>(items:T[],write:(batch:T[])=>Promise<void>,progress:(done:number,total:number)=>void, size=50){
  const failed:T[]=[];let done=0, interrupted=false, consecutiveFailures=0;
  const run=async(batch:T[]):Promise<void>=>{
    if(interrupted){failed.push(...batch);return;}
    try{await retryCuriosity(()=>write(batch));done+=batch.length;consecutiveFailures=0;progress(done,items.length);}
    catch(error){
      if(rowError(error)&&batch.length>1){const mid=Math.floor(batch.length/2);await run(batch.slice(0,mid));await run(batch.slice(mid));return;}
      failed.push(...batch);
      if(isFatal(error)||(!rowError(error)&&++consecutiveFailures>=2))interrupted=true;
    }
  };
  for(let i=0;i<items.length;i+=size)await run(items.slice(i,i+size));
  return {done,failed,interrupted};
}
