const fs=require("node:fs/promises");
const path=require("node:path");
const {writeXmlIfChanged}=require("./local-xml-write.cjs");
const {validReplicaXml}=require("./xml-replica-policy.cjs");
const esc=value=>String(value??"").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
function renderLocalMusicXml(snapshot,now=Date.now()){
  const state=snapshot?.state;
  if(state&&typeof state.playable!=="boolean")throw Error("invalid_music_xml_state");
  const playable=state?.playable===true;
  // Preserve the existing five-field reduced vMix contract. Art references
  // are blank until the local artwork cache has verified actual PNG files.
  const fields={musica_atual:playable?state.musica:"",artista_atual:playable?state.artista:"",
    musica_capa:"",deezer_artist_img:"",
    info_music:playable&&state.curiosity_expires_ms>now?state.curiosity:""};
  const xml='<?xml version="1.0" encoding="UTF-8"?>\n<items>\n  <dados>\n'+
    Object.entries(fields).map(([key,value])=>"    <"+key+">"+esc(value)+"</"+key+">").join("\n")+"\n  </dados>\n</items>";
  if(!validReplicaXml("musica.xml",xml))throw Error("invalid_music_xml_contract");
  return xml;
}
function createLocalMusicXmlSink(directory,scope,approvedTarget){
  if(typeof scope!=="string"||!/^[a-f0-9]{64}$/.test(scope))throw Error("invalid_music_xml_scope");
  const filename=approvedTarget??path.join(directory,scope,"vmix","musica.xml");
  if(!path.isAbsolute(filename)||path.basename(filename)!=="musica.xml")throw Error("invalid_music_xml_target");
  let latest=-1n,queue=Promise.resolve();
  return {filename,
    publish(snapshot){
      if(!snapshot||!/^\d{1,19}$/.test(snapshot.cursor??""))return Promise.reject(Error("invalid_music_xml_cursor"));
      const cursor=BigInt(snapshot.cursor);
      const work=queue.catch(()=>{}).then(async()=>{
        if(cursor<latest)return {path:filename,changed:false};
        const xml=renderLocalMusicXml(snapshot);
        await fs.mkdir(path.dirname(filename),{recursive:true});
        const result=await writeXmlIfChanged(filename,xml);
        latest=cursor;
        return result;
      });
      queue=work;
      return work;
    }};
}
module.exports={renderLocalMusicXml,createLocalMusicXmlSink};
