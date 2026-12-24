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
// approvedTarget: one musica.xml path, or a function giving the current list of paths (the station's
// online folders, radiofm and radiofm991, once known). Every path gets the same file.
function createLocalMusicXmlSink(directory,scope,approvedTarget){
  if(typeof scope!=="string"||!/^[a-f0-9]{64}$/.test(scope))throw Error("invalid_music_xml_scope");
  const check=filename=>{
    if(typeof filename!=="string"||!path.isAbsolute(filename)||path.basename(filename)!=="musica.xml")throw Error("invalid_music_xml_target");
    return filename;
  };
  const fixed=typeof approvedTarget==="function"?null:check(approvedTarget??path.join(directory,scope,"vmix","musica.xml"));
  const targets=()=>{
    if(fixed)return [fixed];
    const list=approvedTarget();
    if(!Array.isArray(list)||!list.length)throw Error("invalid_music_xml_target");
    return [...new Set(list.map(check))];
  };
  let latest=-1n,last=null,queue=Promise.resolve();
  const sink={
    get filename(){return targets()[0];},
    publish(snapshot){
      if(!snapshot||!/^\d{1,19}$/.test(snapshot.cursor??""))return Promise.reject(Error("invalid_music_xml_cursor"));
      const cursor=BigInt(snapshot.cursor);
      const work=queue.catch(()=>{}).then(async()=>{
        const files=targets();
        if(cursor<latest)return {path:files[0],changed:false};
        const xml=renderLocalMusicXml(snapshot);
        let first;
        for(const filename of files){
          await fs.mkdir(path.dirname(filename),{recursive:true});
          const result=await writeXmlIfChanged(filename,xml);
          first??=result;
        }
        latest=cursor;last=snapshot;
        return first;
      });
      queue=work;
      return work;
    },
    // The folders changed: the song on air goes to the new folders right away.
    refresh(){return last?sink.publish(last):Promise.resolve(null);},
  };
  return sink;
}
module.exports={renderLocalMusicXml,createLocalMusicXmlSink};
