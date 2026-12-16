// Some encoders retain an old target longer than the entire playable window.
// Keep reload scheduling inside hls.js and never shorten below a listed segment.
export function mobileLivePlaylist(body:string){
  if(!body.startsWith("#EXTM3U")||body.includes("#EXT-X-ENDLIST")||body.includes("#EXT-X-PART:"))return body;
  const target=body.match(/^#EXT-X-TARGETDURATION:(\d+)/m);
  if(!target)return body;
  const segments=Array.from(body.matchAll(/^#EXTINF:([\d.]+)/gm),m=>Number(m[1]));
  if(segments.length<3||segments.some(t=>!Number.isFinite(t)||t<=0))return body;
  const longest=Math.max(2,Math.ceil(Math.max(...segments)));
  if(Number(target[1])<=longest*2)return body;
  return body.replace(target[0],"#EXT-X-TARGETDURATION:"+longest);
}
