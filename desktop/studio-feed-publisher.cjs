"use strict";
const {pathToFileURL}=require("node:url");

const feeds=[
  {kind:"broadcast",filename:"broadcast.xml",interval:5000,root:"items"},
  {kind:"studio-images",filename:"cenarios-estudio.xml",interval:30000,root:"cenarios_estudio"},
  // Same cadence as the 1.0.104 cloud refresh; files only change on disk when their content changes.
  {kind:"geral",filename:"geral.xml",interval:5000,root:"geral"},
  {kind:"enquete",filename:"enquete.xml",interval:5000,root:"items"},
  {kind:"batalha",filename:"batalha.xml",interval:5000,root:"items"},
  {kind:"quiz",filename:"quiz.xml",interval:5000,root:"items"},
  {kind:"tclock-shows",filename:"tclock-shows.xml",interval:10000,root:"items"},
  {kind:"vmix-live",filename:"vmix-live.xml",interval:5000,root:"vmix_live"},
  // Seven-second logo rotation; checked every second, written only when the logo changes.
  {kind:"logos",filename:"logos.xml",interval:1000,root:"estudio"},
];
// The cloud blank sponsor image; offline the vMix cannot load it, so a local transparent PNG replaces it.
const BLANK_LOGO_URL="https://qazvgmgdidjhbvcuinpy.supabase.co/storage/v1/object/public/xml-files/broadcast/imgblanck.png";
const assetTag=/(>)(\/v1\/programs\/media\/([a-f0-9]{64})(?:\.png)?)(?=<)/g;
const comparable=xml=>xml.replace(/<(xml_atualizado_em|atualizado_em|gerado_em)>[^<]*<\/\1>/g,"");
const escapeXml=text=>text.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");

async function publishStudioFeed(feed,{fetchXml,materialize,persist,active,previous,exists=async()=>true,blank,icons}){
  const xml=await fetchXml(feed.kind);
  if(!new RegExp("^(?:<\\?xml[^?]*\\?>\\s*)?<"+feed.root+">").test(xml) ||
     !xml.trimEnd().endsWith("</"+feed.root+">"))throw Error("invalid_studio_xml");
  const assets=new Map();
  for(const [,,reference,hash] of xml.matchAll(assetTag)){
    if(!active())return;
    if(!assets.has(reference))assets.set(reference,escapeXml(pathToFileURL(await materialize(hash)).href));
  }
  let localized=xml.replace(assetTag,(_match,prefix,reference)=>prefix+assets.get(reference));
  if(blank&&localized.includes(">"+BLANK_LOGO_URL+"<")){
    const local=escapeXml(pathToFileURL(await blank()).href);
    if(!active())return;
    localized=localized.split(">"+BLANK_LOGO_URL+"<").join(">"+local+"<");
  }
  if(icons&&localized.includes(">/v1/weather-icon/"))localized=await icons(localized);
  if(!active())return;
  const changed=previous===undefined||comparable(previous)!==comparable(localized);
  if((changed||!await exists(feed.filename))&&active())await persist(feed.filename,localized);
  return localized;
}

function startStudioFeeds({fetchXml,materialize,persist,exists,active,blank,icons,onError=()=>{}}){
  let stopped=false,running=false,queued=false,timer;
  const state=feeds.map(feed=>({feed,due:0,failures:0,previous:undefined}));
  // Items to write again even if unchanged (the station's XML folders changed).
  const rewrite=new Set();
  const isActive=()=>!stopped&&active();
  async function run(){
    if(!isActive()||running)return;
    running=true;
    for(const item of state){
      if(item.due>Date.now()||!isActive())continue;
      if(rewrite.delete(item))item.previous=undefined;
      try{
        item.previous=await publishStudioFeed(item.feed,{fetchXml,materialize,persist,exists,blank,icons,active:isActive,previous:item.previous});
        item.failures=0;
      }catch(error){
        item.failures++;
        try{onError(item.feed.filename,error);}catch{/* Keep the other feed running. */}
      }
      item.due=Date.now()+Math.min(120000,item.feed.interval*2**Math.min(item.failures,4));
    }
    running=false;
    if(queued){
      queued=false;
      for(const item of state)item.due=0;
    }
    if(isActive())timer=setTimeout(run,Math.max(0,Math.min(...state.map(item=>item.due))-Date.now()));
  }
  void run();
  return {
    stop(){stopped=true;clearTimeout(timer);},
    refresh(all=false){
      if(all)for(const item of state)rewrite.add(item);
      if(running){queued=true;return;}
      for(const item of state)item.due=0;
      clearTimeout(timer);
      void run();
    },
  };
}

module.exports={startStudioFeeds,publishStudioFeed,feeds,BLANK_LOGO_URL};
