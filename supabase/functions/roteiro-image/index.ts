import { requireUser } from '../_shared/auth.ts';
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const allowed=new Set(['maisgoias.com.br','www.maisgoias.com.br','portal6.com.br','www.portal6.com.br']);
const limit=20*1024*1024;
Deno.serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(req.method!=='POST')return new Response('Método inválido',{status:405,headers:cors});
  const caller=await requireUser(req,cors);if(caller instanceof Response)return caller;
  try{
    const {url:raw}=await req.json();
    if(typeof raw!=='string'||raw.length>4096)throw Error();
    const url=new URL(raw);
    if(url.protocol!=='https:'||url.port||url.username||url.password||!allowed.has(url.hostname))throw Error();
    const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'image/webp,image/png,image/jpeg',Referer:url.origin+'/'}});
    const type=res.headers.get('content-type')?.split(';')[0]||'';
    if(!res.ok||!/^image\/(webp|png|jpeg)$/.test(type)||Number(res.headers.get('content-length'))>limit||!res.body)throw Error();
    const reader=res.body.getReader();const chunks:Uint8Array[]=[];let length=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>limit){await reader.cancel();throw Error();}chunks.push(value);}}finally{reader.releaseLock();}
    const bytes=new Uint8Array(length);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}
    const isPng=bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10';
    const isJpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    const isWebp=bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
    if(!(type==='image/png'&&isPng||type==='image/jpeg'&&isJpeg||type==='image/webp'&&isWebp))throw Error();
    return new Response(bytes,{headers:{...cors,'Content-Type':'application/octet-stream'}});
  }catch{return new Response('Imagem indisponível ou domínio não autorizado',{status:422,headers:cors});}
});
