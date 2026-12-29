"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {localModeRequestAllowed:ok,localMediaHash,createLocalMediaReader,createTrackArtwork}=require("./local-mode-media.cjs");
const {renderLocalMusicXml}=require("./local-music-xml.cjs");
test("local mode reaches only NDI helper and album art",()=>{
  for(const u of ["housemix://desktop/x","http://127.0.0.1:8765/ndi/sources","ws://127.0.0.1:8765/ndi/audio?source=a","https://itunes.apple.com/search?term=a","https://is1-ssl.mzstatic.com/a.jpg","https://api.deezer.com/search","https://e-cdns-images.dzcdn.net/a.jpg"])assert.equal(ok(u),true,u);
  for(const u of ["https://qazvgmgdidjhbvcuinpy.supabase.co/rest/v1/x","wss://a.supabase.co/x","http://127.0.0.1:8787/v1","http://127.0.0.1:8765/other","http://itunes.apple.com/","https://itunes.apple.com.evil.com/","https://evilmzstatic.com/","https://x@evil.com/"])assert.equal(ok(u),false,u);
});
test("the video editor: its own address in this computer and the player of the YouTube",()=>{
  const key="a".repeat(24),id="0".repeat(8)+"-0000-4000-8000-"+"0".repeat(12);
  for(const [u,t] of [[`http://127.0.0.1:5123/${key}/youtube?v=dQw4w9WgXcQ`,"subFrame"],[`http://127.0.0.1:5123/${key}/${id}`,"media"],["https://www.youtube.com/iframe_api","script"],["https://rr1---sn-x.googlevideo.com/videoplayback","xhr"],["https://i.ytimg.com/vi/a/mqdefault.jpg","image"]])assert.equal(ok(u,t),true,u);
  for(const [u,t] of [[`http://127.0.0.1:5123/${key}/outra`,"subFrame"],[`http://127.0.0.1:5123/${key}/youtube`,"script"],["https://youtube.com.evil.com/x","script"],["http://www.youtube.com/x","script"],["https://www.google.com/search","xhr"]])assert.equal(ok(u,t),false,u);
});
test("the station's channels play, the paused cloud stays closed",()=>{
  for(const [u,t] of [["http://stream.radio.com:8000/live","media"],["https://stream.radio.com/live","media"],["https://cdn.radio.com/a/index.m3u8?x=1","xhr"],["https://cdn.radio.com/a/1.ts","xhr"]])assert.equal(ok(u,t),true,u);
  for(const [u,t] of [["http://stream.radio.com:8000/live","xhr"],["https://a.supabase.co/storage/v1/a.mp4","media"],["http://127.0.0.1:8787/v1","media"],["https://radio.com/a.m3u8","image"],["https://radio.com/a","script"]])assert.equal(ok(u,t),false,u);
});
test("station image: waits for login, caches, retries after failure",async()=>{
  const sha="a".repeat(64);
  assert.equal(localMediaHash("housemix://desktop/__housemix_program_media/"+sha),sha);
  assert.equal(localMediaHash("housemix://desktop/__housemix_program_media/../x"),null);
  let token,reads=0,fail=true;
  const read=createLocalMediaReader({session:()=>token,wait:async()=>{token="t";},read:async()=>{reads++;if(fail)throw Error("x");return "data:image/png;base64,"+Buffer.from("ok").toString("base64");}});
  await assert.rejects(read(sha));fail=false;
  assert.equal((await read(sha)).bytes.toString(),"ok");await read(sha);assert.equal(reads,2);
});
test("artwork: right artist only, song never waits, XML receives only saved PNG",async()=>{
  let ready;const done=new Promise(r=>ready=r);
  const art=createTrackArtwork({cacheImage:async(u,h)=>"file:///D:/x/"+(h==="capa"?"capa":"artista")+".png",onReady:ready,
    fetchImpl:async u=>({ok:true,json:async()=>u.includes("itunes")?{results:[{artistName:"Outro",artworkUrl100:"https://a/no/100x100.jpg"},{artistName:"Zé Neto & Cristiano",artworkUrl100:"https://a/100x100.jpg"}]}:{data:[{name:"Ze Neto & Cristiano",picture_xl:"https://b/p.jpg"}]}})});
  assert.deepEqual(art("Tudo Acabou","Zé Neto & Cristiano"),{cover:"",artist:""});
  await done;const saved=art("Tudo Acabou","Zé Neto & Cristiano");
  assert.deepEqual(saved,{cover:"file:///D:/x/capa.png",artist:"file:///D:/x/artista.png"});
});
