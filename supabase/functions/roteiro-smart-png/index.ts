import { requireUser } from '../_shared/auth.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.95.3';
// Optional server-side converter. Deployment and WASM packaging must be validated before production.
// Based on Supabase's documented ImageMagick WASM integration.
import { ImageMagick, initializeImageMagick, MagickFormat } from 'npm:@imagemagick/magick-wasm@0.0.30';
let ready: Promise<void> | undefined;
async function pngOnServer(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  if (!ready) ready = (async()=>{
    let wasm:Uint8Array;
    try { wasm = await Deno.readFile(new URL('magick.wasm', import.meta.resolve('npm:@imagemagick/magick-wasm@0.0.30'))); }
    catch { const res=await fetch('https://cdn.jsdelivr.net/npm/@imagemagick/magick-wasm@0.0.30/dist/magick.wasm',{signal:AbortSignal.timeout(10000),redirect:'error'});if(!res.ok)throw Error('WASM indisponível');wasm=new Uint8Array(await res.arrayBuffer()); }
    if(wasm[0]!==0||wasm[1]!==97||wasm[2]!==115||wasm[3]!==109)throw Error('WASM inválido');
    await initializeImageMagick(wasm);
  })().catch(e=>{ready=undefined;throw e;});
  await ready;
  const result=ImageMagick.read(bytes, img=>{
    if(!img.width||!img.height||img.width*img.height>16_000_000)throw Error('Dimensoes invalidas');
    return img.write(MagickFormat.Png, data=>Uint8Array.from(data));
  });
  if(result.length>20*1024*1024||result.slice(0,8).join(',')!=='137,80,78,71,13,10,26,10')throw Error('PNG invalido');
  return result;
}

const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const allowed=new Set(['maisgoias.com.br','www.maisgoias.com.br','portal6.com.br','www.portal6.com.br']);
const limit=20*1024*1024;
Deno.serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(req.method!=='POST')return new Response('Método inválido',{status:405,headers:cors});
  const caller=await requireUser(req,cors);if(caller instanceof Response)return caller;
  try{
    const {url:raw,owner,mode}=await req.json();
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
    if(mode==='smart-png'){
      const client=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:req.headers.get('Authorization')!}},auth:{persistSession:false}});
      if(typeof owner!=='string'||!/^[0-9a-f-]{36}$/i.test(owner))throw Error('Conta inválida');
      if(owner!==caller.sub){const {data,error}=await client.rpc('current_tenant_user_id');if(error||data!==owner)throw Error('Conta não autorizada');}
      if(bytes.length>5*1024*1024)throw Error('Imagem excede limite do conversor remoto');
      const png=await pngOnServer(bytes);
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',png)),v=>v.toString(16).padStart(2,'0')).join('');
      const path=owner+'/roteiro-temp/'+hash+'.png';
      const bucket=client.storage.from('empresa-assets');
      const {error}=await bucket.upload(path,png,{contentType:'image/png',upsert:false,cacheControl:'300'});
      const url=bucket.getPublicUrl(path).data.publicUrl;
      const result=await fetch(url,{signal:AbortSignal.timeout(8000),cache:'no-store'});
      if(!result.ok)throw error||Error('PNG não disponível');
      const check=new Uint8Array(await result.arrayBuffer());
      if(check.slice(0,8).join(',')!=='137,80,78,71,13,10,26,10')throw Error('PNG inválido');
      return Response.json({url},{headers:cors});
    }
    return new Response(bytes,{headers:{...cors,'Content-Type':'application/octet-stream'}});
  }catch{return new Response('Imagem indisponível ou domínio não autorizado',{status:422,headers:cors});}
});
