import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

type SearchResult={query:string;videoId:string;title:string;thumbnail:string};
const cache=new Map<string,{expires:number;value:SearchResult}>();
const pending=new Map<string,Promise<SearchResult|null>>();
const validId=/^[A-Za-z0-9_-]{11}$/;
const apiKey=()=>Deno.env.get("YOUTUBE_API_KEY")||Deno.env.get("YOUTUBE_DATA_API_KEY")||"";
async function verifiedSearch(query:string,excluded:Set<string>):Promise<SearchResult|null>{
 const key=apiKey();if(!key)return null;
 const params=new URLSearchParams({part:"snippet",type:"video",videoEmbeddable:"true",videoSyndicated:"true",maxResults:"5",q:query+" official video",key});
 const res=await fetch("https://www.googleapis.com/youtube/v3/search?"+params,{signal:AbortSignal.timeout(8000)});
 if(!res.ok)return null;
 const body=await res.json();
 const item=(body.items||[]).find((x:any)=>validId.test(x.id?.videoId||"")&&!excluded.has(x.id.videoId));
 if(!item)return null;
 return {query,videoId:item.id.videoId,title:item.snippet?.title||query,thumbnail:item.snippet?.thumbnails?.medium?.url||"https://i.ytimg.com/vi/"+item.id.videoId+"/mqdefault.jpg"};
}
type CacheRow={query:string;artista:string;titulo:string;video_id:string|null;thumbnail:string|null;created_at:string|null};
const queryKey=(q:string)=>q.trim().toLowerCase();
function sessionHeaders(req:Request):{base:string;headers:Record<string,string>}|null{
 const base=(Deno.env.get("SUPABASE_URL")||"").replace(/\/$/,"");
 const anon=Deno.env.get("SUPABASE_ANON_KEY")||"";
 const authorization=req.headers.get("Authorization")||"";
 if(!base||!anon||!authorization.startsWith("Bearer "))return null;
 return {base,headers:{apikey:anon,Authorization:authorization,"Content-Type":"application/json"}};
}
async function readPersistent(req:Request,queries:string[]):Promise<CacheRow[]>{
 const session=sessionHeaders(req);if(!session||!queries.length)return [];
 try{const res=await fetch(session.base+"/rest/v1/rpc/nexo_youtube_cache_lookup",{method:"POST",headers:session.headers,body:JSON.stringify({p_queries:queries}),signal:AbortSignal.timeout(4000)});
 if(!res.ok)return [];const rows=await res.json();return Array.isArray(rows)?rows:[];}catch{return [];}
}
async function verifyCached(ids:string[]):Promise<Set<string>|null>{
 const key=apiKey();if(!key)return null;
 if(!ids.length)return new Set();
 try{const res=await fetch("https://www.googleapis.com/youtube/v3/videos?"+new URLSearchParams({part:"status",id:[...new Set(ids)].join(","),key}),{signal:AbortSignal.timeout(8000)});
 if(!res.ok)return new Set();
 const data=await res.json();return new Set<string>((data.items||[]).filter((v:any)=>v.status?.embeddable===true&&v.status?.privacyStatus==="public").map((v:any)=>v.id));}catch{return new Set();}
}
async function writePersistent(req:Request,rows:CacheRow[],results:SearchResult[],hits:Set<string>){
 const session=sessionHeaders(req);if(!session||!rows.length)return;
 const byQuery=new Map(rows.map(r=>[queryKey(r.query),r]));
 const items=new Map<string,{artista:string;titulo:string;video_id:string;thumbnail:string;created_at:string}>();
 for(const result of results){const q=queryKey(result.query);const row=byQuery.get(q);if(!row||!row.artista||!row.titulo||hits.has(q)||!validId.test(result.videoId))continue;
 items.set(JSON.stringify([row.artista,row.titulo]),{artista:row.artista,titulo:row.titulo,video_id:result.videoId,thumbnail:result.thumbnail,created_at:new Date().toISOString()});}
 if(!items.size)return;
 try{const auth=await fetch(session.base+"/auth/v1/user",{headers:session.headers,signal:AbortSignal.timeout(4000)});if(!auth.ok)return;
 const user=await auth.json();if(!user.id||user.is_anonymous)return;
 await fetch(session.base+"/rest/v1/music_likes_youtube_cache?on_conflict=user_id,artista,titulo",{method:"POST",headers:{...session.headers,Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify([...items.values()].map(x=>({...x,user_id:user.id}))),signal:AbortSignal.timeout(4000)});
 }catch{/* Cache failure must never break playback discovery. */}
}
serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { queries, invalidVideoIds } = await req.json() as { queries: string[]; invalidVideoIds?: string[] };
    const excluded=new Set<string>(Array.isArray(invalidVideoIds)?invalidVideoIds.filter(x=>typeof x==="string"&&validId.test(x)).slice(0,20):[]);

    if (!queries || !Array.isArray(queries) || queries.length === 0) {
      return new Response(JSON.stringify({ error: "queries array required", results: [] }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Limit to 10 searches
    const limited = queries.filter(q=>typeof q==='string'&&q.trim().length>0&&q.length<=300).slice(0,10);
    const missing=limited.filter(q=>{const c=cache.get(queryKey(q));return !c||c.expires<=Date.now()||excluded.has(c.value.videoId);});
    const persistent=await readPersistent(req,missing);
    const ttl=apiKey()?86400000:3600000;
    const fresh=persistent.filter(r=>r.video_id&&validId.test(r.video_id)&&!excluded.has(r.video_id)&&r.created_at&&Date.now()-Date.parse(r.created_at)<ttl&&Date.parse(r.created_at)<=Date.now());
    const verified=await verifyCached(fresh.map(r=>r.video_id!));
    const persistentHits=new Set<string>();
    const persistentMap=new Map<string,SearchResult>();
    for(const r of fresh){if(verified&&!verified.has(r.video_id!))continue;const q=queryKey(r.query);
      persistentHits.add(q);persistentMap.set(q,{query:r.query,videoId:r.video_id!,title:r.titulo,thumbnail:"https://i.ytimg.com/vi/"+r.video_id+"/mqdefault.jpg"});}


    // Search a single query with an abort timeout so a slow lookup doesn't hold the whole batch.
    const searchOne = async (query: string): Promise<{ query: string; videoId: string; title: string; thumbnail: string } | null> => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query + " official video")}&sp=EgIQAQ%3D%3D`;
        const res = await fetch(searchUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8",
          },
          signal: controller.signal,
        });
        if (!res.ok) {
          console.error(`YouTube search failed for "${query}": ${res.status}`);
          return null;
        }
        const html = await res.text();
        const dataMatch = html.match(/var ytInitialData = ({.*?});<\/script>/s);
        if (dataMatch) {
          const jsonStr = dataMatch[1];
          const vidMatch = jsonStr.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
          if (vidMatch) {
            const videoId = vidMatch[1];
            const titleMatch = jsonStr.match(new RegExp(`"videoId":"${videoId}"[^}]*?"title":\\{"runs":\\[\\{"text":"(.*?)"\\}`));
            const title = titleMatch ? titleMatch[1].replace(/\\u0026/g, "&").replace(/\\"/g, '"') : query;
            return { query, videoId, title, thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` };
          }
        }
        const fallbackMatch = html.match(/\/watch\?v=([a-zA-Z0-9_-]{11})/);
        if (fallbackMatch) {
          return { query, videoId: fallbackMatch[1], title: query, thumbnail: `https://i.ytimg.com/vi/${fallbackMatch[1]}/mqdefault.jpg` };
        }
        return null;
      } catch (err) {
        console.error(`Error searching for "${query}":`, String(err));
        return null;
      } finally {
        clearTimeout(timeout);
      }
    };

    // Run all lookups in parallel — dramatically faster than the previous sequential loop.
    const lookup=async(query:string):Promise<SearchResult|null>=>{
      const normalized=queryKey(query);
      const stored=persistentMap.get(normalized);if(stored)return {...stored,query};
      const hit=cache.get(normalized);
      if(hit&&hit.expires>Date.now()&&!excluded.has(hit.value.videoId))return {...hit.value,query};
      const key=normalized+"|"+[...excluded].sort().join(",");
      const active=pending.get(key);if(active){const value=await active;return value?{...value,query}:null;}
      const work=(async()=>{
        let value:SearchResult|null=null;
        if(apiKey()){try{value=await verifiedSearch(query,excluded)}catch{}}
        else {value=await searchOne(query);if(value&&excluded.has(value.videoId))value=null;}
        if(value&&!excluded.size){if(cache.size>=512)cache.delete(cache.keys().next().value!);cache.set(normalized,{value,expires:Date.now()+(apiKey()?600000:60000)});}
        return value;
      })().finally(()=>pending.delete(key));
      pending.set(key,work);return work;
    };
    const settled = await Promise.all(limited.map(lookup));
    const results = settled.filter((r): r is { query: string; videoId: string; title: string; thumbnail: string } => !!r);

    await writePersistent(req,persistent,results,persistentHits);
    return new Response(JSON.stringify({ results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("youtube-search error:", String(err));
    return new Response(JSON.stringify({ error: String(err), results: [] }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
