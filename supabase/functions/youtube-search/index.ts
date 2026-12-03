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
      const normalized=query.trim().toLowerCase();
      const hit=cache.get(normalized);
      if(hit&&hit.expires>Date.now()&&!excluded.has(hit.value.videoId))return {...hit.value,query};
      const key=normalized+"|"+[...excluded].sort().join(",");
      const active=pending.get(key);if(active){const value=await active;return value?{...value,query}:null;}
      const work=(async()=>{
        let value:SearchResult|null=null;
        if(apiKey()){try{value=await verifiedSearch(query,excluded)}catch{}}
        else {value=await searchOne(query);if(value&&excluded.has(value.videoId))value=null;}
        if(value){if(cache.size>=512)cache.delete(cache.keys().next().value!);cache.set(normalized,{value,expires:Date.now()+(apiKey()?600000:60000)});}
        return value;
      })().finally(()=>pending.delete(key));
      pending.set(key,work);return work;
    };
    const settled = await Promise.all(limited.map(lookup));
    const results = settled.filter((r): r is { query: string; videoId: string; title: string; thumbnail: string } => !!r);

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
