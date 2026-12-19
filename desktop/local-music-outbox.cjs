const fs=require("node:fs/promises");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const locks=new Map(), drains=new Map();
const limit=10000,maxBytes=64*1024*1024;
function openLocalMusicOutbox(filename,encryption,{scope}){
  if(typeof scope!=="string"||!/^[a-f0-9]{64}$/.test(scope))throw Error("invalid_music_outbox_scope");
  filename=path.resolve(filename);
  const lockKey=process.platform==="win32"?filename.toLowerCase():filename;
  function ordered(fn){
    const result=(locks.get(lockKey)||Promise.resolve()).then(fn);
    const tail=result.catch(()=>{});locks.set(lockKey,tail);
    void tail.then(()=>{if(locks.get(lockKey)===tail)locks.delete(lockKey);});
    return result;
  }
  async function load(){
    let raw;
    try{
      const info=await fs.lstat(filename);
      if(!info.isFile()||info.size>maxBytes)throw Error("invalid_music_outbox");
      raw=await fs.readFile(filename);
    }catch(error){if(error.code==="ENOENT")return [];throw error;}
    const data=JSON.parse(encryption.decryptString(raw));
    if(data.scope!==scope||!Array.isArray(data.items)||data.items.length>limit)throw Error("invalid_music_outbox");
    return data.items;
  }
  async function save(items){
    const bytes=encryption.encryptString(JSON.stringify({scope,items}));
    if(!Buffer.isBuffer(bytes)||bytes.length>maxBytes)throw Error("music_outbox_capacity");
    await fs.mkdir(path.dirname(filename),{recursive:true});
    const temp=filename+"."+randomUUID()+".tmp";
    try{await fs.writeFile(temp,bytes,{flag:"wx",mode:0o600,flush:true});await require("./atomic-publish.cjs").publishAtomically(fs,temp,filename);}
    finally{await fs.unlink(temp).catch(e=>{if(e.code!=="ENOENT")throw e;});}
  }
  return {
    status:()=>ordered(async()=>({pending:(await load()).length})),
    enqueue(track){
      const {start_ms,artista,musica,duration_seconds,cover=""}=track??{};
      if(!Number.isSafeInteger(start_ms)||start_ms<946684800000||start_ms>=4102444800000||typeof artista!=="string"||
        typeof musica!=="string"||artista.length>500||musica.length>500||!Number.isInteger(duration_seconds)||
        duration_seconds<0||duration_seconds>86400||typeof cover!=="string"||cover.length>2048||
        (!!artista.trim()!==!!musica.trim())||(cover&&!/^https:\/\/|^\/__housemix_program_media\/[a-f0-9]{64}$/.test(cover)))throw Error("invalid_music_outbox_track");
      const payload={start_ms,artista:artista.trim(),musica:musica.trim(),duration_seconds,cover};
      return ordered(async()=>{
        const items=await load();
        const last=items.at(-1);
        if(last&&JSON.stringify(last.track)===JSON.stringify(payload))return {operation_id:last.operation_id,pending:items.length};
        if(last&&last.track.start_ms>payload.start_ms)throw Error("music_outbox_out_of_order");
        if(items.length>=limit)throw Error("music_outbox_capacity");
        const operation_id=randomUUID();
        items.push({operation_id,track:payload});await save(items);
        return {operation_id,pending:items.length};
      });
    },
    drain(send,max=50){
      if(typeof send!=="function"||!Number.isInteger(max)||max<1||max>100)throw Error("invalid_music_outbox_drain");
      const active=drains.get(lockKey);
      if(active){
        if(active.scope!==scope) return Promise.reject(Error("invalid_music_outbox_scope"));
        return active.promise;
      }
      // Only disk mutations take the file lock. Capturing a new track must
      // never wait for a slow HTTP response or a retry of an earlier track.
      const promise=(async()=>{
        let count=0;
        while(count<max){
          const item=await ordered(async()=>(await load())[0]);
          if(!item)break;
          const response=await send(item);
          if(response?.operation_id!==item.operation_id||response.accepted_start_ms!==item.track.start_ms||
            !/^[1-9]\d{0,18}$/.test(response.event?.sequence??""))throw Error("music_outbox_missing_ack");
          await ordered(async()=>{
            const items=await load();
            if(items[0]?.operation_id!==item.operation_id)throw Error("music_outbox_head_changed");
            await save(items.slice(1));
          });
          count++;
        }
        return {confirmed:count,pending:await ordered(async()=>(await load()).length)};
      })();
      drains.set(lockKey,{scope,promise});
      const cleanup=()=>{if(drains.get(lockKey)?.promise===promise)drains.delete(lockKey);};
      void promise.then(cleanup,cleanup);
      return promise;
    },
  };
}
module.exports={openLocalMusicOutbox};
