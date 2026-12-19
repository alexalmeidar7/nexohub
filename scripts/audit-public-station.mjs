import {createHash} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";
import {parse} from "dotenv";
const [input,output]=process.argv.slice(2);
const origin=new URL(parse(await readFile(".env","utf8")).VITE_SUPABASE_URL);
if(!/^https:\/\/[a-z0-9]+\.supabase\.co\/$/.test(origin.href))throw Error("invalid origin");
const sha=()=>createHash("sha256");
const items=JSON.parse(await readFile(input,"utf8"));
const results=[];
let index=0,stop=false;
async function worker(){
 while(!stop&&index<items.length){
  const {b,k,n,p}=items[index++];
  const parts=[b,...k.split("/")];
  if(p!==true||parts.some(x=>!x||x==="."||x===".."||x.includes("\\")))throw Error("invalid public object");
  const rec={bucket:b,keyHash:sha().update(b+"/"+k).digest("hex"),expected:Number(n)};
  results.push(rec);
  try{
    const res=await fetch(new URL("storage/v1/object/public/"+parts.map(encodeURIComponent).join("/"),origin),
      {method:"GET",redirect:"error",headers:{"accept-encoding":"identity"},signal:AbortSignal.timeout(60000)});
    rec.status=res.status;
    if(res.status===402||res.status===429)stop=true;
    if(res.status!==200){await res.body?.cancel();continue;}
    const digest=sha();let size=0;
    for await(const chunk of res.body){
      size+=chunk.length;
      if(size>rec.expected+1024*1024)throw Error("length");
      digest.update(chunk);
    }
    rec.sha256=digest.digest("hex");rec.size=size;
  }catch{rec.failed=true;}
 }
}
await Promise.all([worker(),worker(),worker()]);
const good=results.filter(r=>r.sha256&&r.expected===r.size);
const summary={expected:items.length,verified:good.length,bytes:good.reduce((n,r)=>n+r.size,0),
 duplicateCopies:good.length-new Set(good.map(r=>r.sha256)).size,
 statuses:results.reduce((m,r)=>{const k=r.status??"error";m[k]=(m[k]??0)+1;return m},{})};
await writeFile(output,JSON.stringify({summary,results},null,2),{flag:"wx",mode:0o600});
console.log(summary);
if(good.length!==items.length)process.exitCode=1;
