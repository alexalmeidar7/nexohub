import type {LocalLocutorSnapshot} from "./localLocutor";
type Row={id:string;data:Record<string,unknown>};
type Page={rows:Row[]}|null;
const pick=(row:Record<string,unknown>|undefined,fields:string[])=>row?Object.fromEntries(fields.filter(field=>row[field]!==undefined).map(field=>[field,row[field]])):null;
/** The same information the separate Locutor program receives (desktop/locutor-local-session.cjs), read by the House Mix window. */
export async function readLocutorSnapshot(request:(operation:never,value?:never)=>Promise<unknown>):Promise<LocalLocutorSnapshot>{
  const ask=request as unknown as (operation:string,value?:unknown)=>Promise<unknown>;
  const list=async(domain:string)=>{
    try{return await ask("commercial-list",domain) as Page;}
    catch(error){if(/invalid_local_session|invalid_device_credentials/.test(String(error)))throw error;
      if(domain==="promotions"||domain==="citations"){if(String(error).includes("commercial_import_required"))return null;throw error;}return null;}
  };
  const [programs,promotions,citations,promoScreen,company,settings,blitz,polls,battles,buttons]=await Promise.all([ask("list"),
    ...["promotions","citations","promo-screen","station-profile","station-settings","blitz","poll-history","battle-history","vmix-buttons"].map(list)]) as [LocalLocutorSnapshot["programs"],...Page[]];
  return {programs,promotions,citations,promoScreen,company:company?.rows[0]?.data??null,
    weather:pick(settings?.rows[0]?.data,["weather_city","weather_lat","weather_lon"]),blitz:blitz?.rows??[],polls:polls?.rows??[],battles:battles?.rows??[],
    shortcuts:(buttons?.rows??[]).filter(row=>typeof row.data.shortcut==="string"&&row.data.shortcut.trim()).map(row=>({id:row.id,nome:String(row.data.nome||"Botão personalizado"),shortcut:String(row.data.shortcut).trim(),category:String(row.data.category||(Array.isArray(row.data.commands)?(row.data.commands as {_buttonCategory?:string}[]).find(command=>command?._buttonCategory)?._buttonCategory:"")||"OUTROS").trim()}))};
}
