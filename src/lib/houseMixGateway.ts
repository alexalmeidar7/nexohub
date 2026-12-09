export type GatewayMusic={slug:string;userId:string;epoch:string;plan:"A"|"B"|"C";cursor:string|null;available:boolean;musicData:{titulo:string;artista:string;capa:string;duracao:number;horario:string}|null;musicStartTime:number|null;serverSentAt:number};
const slugPattern=/^[a-z0-9][a-z0-9-]{1,62}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const counter=(s:unknown)=>typeof s==="string"&&/^(0|[1-9]\d{0,18})$/.test(s)&&BigInt(s)<=9223372036854775807n;
const allowed=new Set(String(import.meta.env.VITE_HOUSEMIX_GATEWAY_STATIONS??"").toLowerCase().split(",").map(x=>x.trim()).filter(x=>slugPattern.test(x)));
// Same-origin HTTPS reverse proxy. Never derive an arbitrary hostname from a
// station or a user-controlled URL. Explicitly selected stations fail closed.
export function gatewayEnabled(slug?:string|null){return allowed.has((slug??"").toLowerCase().trim());}
export function gatewayMusicPath(slug:string,resource:"music"|"events"){
 const key=slug.toLowerCase().trim();if(!slugPattern.test(key))throw Error("Emissora inválida");
 return "/housemix-gateway/v1/stations/"+key+"/"+resource;
}
export function acceptGatewayMusic(value:unknown,slug:string,owner?:string|null,previous?:GatewayMusic|null):GatewayMusic{
 const v=value as GatewayMusic;
 if(!v||v.slug!==slug||!uuid.test(v.userId??"")||(owner&&owner!==v.userId)||
    !counter(v.epoch)||v.epoch==="0"||!["A","B","C"].includes(v.plan)||typeof v.available!=="boolean"||
    !(v.cursor===null||counter(v.cursor))||!Number.isSafeInteger(v.serverSentAt))throw Error("Gateway inválido");
 if(previous&&(previous.userId!==v.userId||BigInt(v.epoch)<BigInt(previous.epoch)||v.epoch===previous.epoch&&(v.plan!==previous.plan||v.cursor!==null&&previous.cursor!==null&&BigInt(v.cursor)<BigInt(previous.cursor))))throw Error("Gateway obsoleto");
 if(v.available&&v.cursor===null||!v.available&&v.musicData!==null)throw Error("Gateway inválido");
 const m=v.musicData;
 if(m!==null&&(!m||typeof m.titulo!=="string"||!m.titulo.trim()||m.titulo.length>500||typeof m.artista!=="string"||m.artista.length>500||m.capa!==""||!Number.isInteger(m.duracao)||m.duracao<0||m.duracao>86400||!Number.isSafeInteger(v.musicStartTime)||Number(v.musicStartTime)<=0))throw Error("Música inválida");
 return v;
}
