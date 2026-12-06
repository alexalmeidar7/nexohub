// Scheduled maintenance endpoint; intentionally not enabled by the local installer.
// Protect every existing roteiro reference (including archived and scheduled ones).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.95.3';
const validOwner=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const validFile=/^[0-9a-f]{64}\.png$/;
const age=12*60*60*1000;
Deno.serve(async(req)=>{
 if(req.method!=='POST')return new Response('Method not allowed',{status:405});
 const secret=Deno.env.get('ROTEIRO_CLEANUP_SECRET');
 if(!secret||req.headers.get('Authorization')!==`Bearer ${secret}`)return new Response('Unauthorized',{status:401});
 try{
  const {owner,dryRun=true}=await req.json();
  if(typeof owner!=='string'||!validOwner.test(owner))return new Response('Invalid owner',{status:400});
  const client=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const bucket=client.storage.from('empresa-assets'), prefix=`${owner}/roteiro-temp`;
  const candidates:string[]=[]; const cutoff=Date.now()-age;
  // Read candidates before removal so pagination is stable.
  for(let offset=0;;offset+=100){
   const {data,error}=await bucket.list(prefix,{limit:100,offset,sortBy:{column:'name',order:'asc'}});if(error)throw error;
   for(const f of data||[]){if(f.id&&validFile.test(f.name)&&f.created_at&&Date.parse(f.created_at)<cutoff&&(!f.updated_at||Date.parse(f.updated_at)<cutoff))candidates.push(f.name);}
   if((data||[]).length<100)break;
  }
  // Fail closed: if even one reference query fails, do not remove that file.
  let retained=0,removed=0;const eligible:string[]=[];
  for(const filename of candidates){
   const objectPath=`${prefix}/${filename}`;
   // Check the hash in serialized roteiro/HTML fields irrespective of owner, so shared images are retained too.
   const result=await client.from('roteiros').select('id').or(`participantes.ilike.%${filename}%,conteudo_html.ilike.%${filename}%`).limit(1);
   if(result.error)throw result.error;
   if(result.data?.length){retained++;continue;}
   eligible.push(objectPath);
  }
  // Dry run is the default. Activate deletion only after isolated reference/retention validation.
  if(dryRun===false){
   if(Deno.env.get('ROTEIRO_CLEANUP_ENABLE_DELETE')!=='true')return Response.json({error:'Deletion disabled',eligible:eligible.length,retained},{status:409});
   for(const objectPath of eligible.slice(0,100)){
    const filename=objectPath.split('/').pop()!;
    const ref=await client.from('roteiros').select('id').or(`participantes.ilike.%${filename}%,conteudo_html.ilike.%${filename}%`).limit(1);
    if(ref.error)throw ref.error;if(ref.data?.length){retained++;continue;}
    const {error}=await bucket.remove([objectPath]);if(error)throw error;removed++;
   }
  }
  return Response.json({dryRun:dryRun!==false,eligible:eligible.length,retained,removed});
 }catch(e){console.error('[roteiro-temp-cleanup]',e);return Response.json({error:'Cleanup verification failed; remaining assets retained'},{status:500});}
});
