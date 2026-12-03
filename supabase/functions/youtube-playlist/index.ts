import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

type PlaylistVideo = { videoId: string; title: string; thumbnail: string; published: string };
const cache = new Map<string,{expires:number;videos:PlaylistVideo[]}>();
const inflight = new Map<string,Promise<PlaylistVideo[]>>();
const ID=/^[A-Za-z0-9_-]{2,150}$/;
const videoIdPattern=/^[A-Za-z0-9_-]{11}$/;
const apiKey=()=>Deno.env.get("YOUTUBE_API_KEY")||Deno.env.get("YOUTUBE_DATA_API_KEY")||"";
async function officialPlaylist(playlistId:string):Promise<PlaylistVideo[]|null>{
 const key=apiKey();if(!key)return null;
 const params=new URLSearchParams({part:"snippet,contentDetails",playlistId,maxResults:"50",key});
 const response=await fetch("https://www.googleapis.com/youtube/v3/playlistItems?"+params,{signal:AbortSignal.timeout(8000)});
 if(!response.ok)return null;
 const body=await response.json();
 const items=(Array.isArray(body.items)?body.items:[]).filter((x:any)=>videoIdPattern.test(x.contentDetails?.videoId||""));
 if(!items.length)return [];
 const ids=[...new Set<string>(items.map((x:any)=>x.contentDetails.videoId))];
 const status=await fetch("https://www.googleapis.com/youtube/v3/videos?"+new URLSearchParams({part:"status",id:ids.join(","),key}),{signal:AbortSignal.timeout(8000)});
 if(!status.ok)return null;
 const statuses=await status.json();
 const allowed=new Set((statuses.items||[]).filter((x:any)=>x.status?.embeddable===true&&x.status?.privacyStatus==="public").map((x:any)=>x.id));
 return items.filter((x:any)=>allowed.has(x.contentDetails.videoId)).map((x:any)=>({videoId:x.contentDetails.videoId,title:x.snippet?.title||"",thumbnail:x.snippet?.thumbnails?.medium?.url||"https://i.ytimg.com/vi/"+x.contentDetails.videoId+"/mqdefault.jpg",published:x.contentDetails?.videoPublishedAt||x.snippet?.publishedAt||""}));
}
async function playlist(playlistId:string):Promise<PlaylistVideo[]>{
 const hit=cache.get(playlistId);if(hit&&hit.expires>Date.now())return hit.videos;
 const active=inflight.get(playlistId);if(active)return active;
 const work=(async()=>{
  let videos:PlaylistVideo[]|null=null;
  try{videos=await officialPlaylist(playlistId)}catch{}
  const verified=videos!==null;
  if(videos===null){
   const url="https://www.youtube.com/feeds/videos.xml?"+new URLSearchParams({playlist_id:playlistId});
   const res=await fetch(url,{headers:{Accept:"application/xml, text/xml, */*"},signal:AbortSignal.timeout(8000)});
   if(!res.ok)throw new Error("Playlist indisponível");
   const xml=await res.text();
   videos=[];
   for(const match of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)){
    const entry=match[1],videoId=entry.match(/<yt:videoId>(.*?)<\/yt:videoId>/)?.[1]||"",title=entry.match(/<title>([\s\S]*?)<\/title>/)?.[1]||"";
    if(!videoIdPattern.test(videoId)||!title)continue;
    videos.push({videoId,title:title.replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&#39;/g,"'").replace(/&quot;/g,'"'),thumbnail:"https://i.ytimg.com/vi/"+videoId+"/mqdefault.jpg",published:entry.match(/<published>(.*?)<\/published>/)?.[1]||""});
   }
  }
  if(cache.size>=128)cache.delete(cache.keys().next().value!);
  cache.set(playlistId,{expires:Date.now()+(verified?600000:60000),videos});
  return videos;
 })().finally(()=>inflight.delete(playlistId));
 inflight.set(playlistId,work);return work;
}
serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    if(req.method!=="POST")return new Response(JSON.stringify({error:"method_not_allowed",videos:[]}),{status:405,headers:{...corsHeaders,"Content-Type":"application/json"}});
    const {playlistId}=await req.json();
    if(typeof playlistId!=="string"||!ID.test(playlistId))return new Response(JSON.stringify({error:"invalid_playlist_id",videos:[]}),{status:400,headers:{...corsHeaders,"Content-Type":"application/json"}});
    return new Response(JSON.stringify({videos:await playlist(playlistId)}),{headers:{...corsHeaders,"Content-Type":"application/json"}});
  } catch (err) {
    console.error("youtube-playlist error:", String(err));
    return new Response(JSON.stringify({ error: String(err), videos: [] }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
