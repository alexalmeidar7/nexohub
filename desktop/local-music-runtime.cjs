const path=require("node:path");
const {openLocalMusicOutbox}=require("./local-music-outbox.cjs");
const {openLocalJournalReplica}=require("./local-journal-replica.cjs");
const {applyMusicEvent,projectMusic}=require("./local-music-api.cjs");

function createLocalMusicRuntime({api,directory,encryption,onSnapshot=()=>{},onStatus=()=>{},autoFlush=true,expectedBinding=null}){
  const outbox=openLocalMusicOutbox(path.join(directory,api.scope+".outbox"),encryption,{scope:api.scope});
  const replica=openLocalJournalReplica(path.join(directory,api.scope+".replica"),encryption,{scope:api.scope,applyEvent:applyMusicEvent});
  let token=null,role=null,writer=false,editor=false,closed=false,stopWatch,timer,expiryTimer,activeFlush,dirty=false,failures=0,blocked=false;
  let snapshot=null,connected=false,renewTimer,lastSyncAt=null,statusSequence=0,deviceLabel=null;
  const publishStatus=async(error=null)=>{
    if(closed)return;
    const sequence=++statusSequence;
    let pending;
    try{pending=(await outbox.status()).pending;}catch{error="music_outbox_unavailable";}
    if(!closed&&sequence===statusSequence)onStatus({connected,pending:pending??null,blocked,error,role,
      deviceLabel,serverHostname:api.serverHostname,transport:(api.loopback??api.localWriterAllowed)?"loopback":"lan",lastSyncAt});
  };
  function publishSnapshot(value){
    if(closed||!token)return;
    snapshot=projectMusic(value);
    onSnapshot(snapshot);
    clearTimeout(expiryTimer);
    const expiry=snapshot.state?.curiosity_expires_ms;
    if(expiry>Date.now()){
      expiryTimer=setTimeout(()=>{
        if(!closed&&token&&snapshot){snapshot=projectMusic(snapshot);onSnapshot(snapshot);}
      },expiry-Date.now()+5);
      expiryTimer.unref?.();
    }
  }
  function scheduleRenew(delay=30*60*1000){
    clearTimeout(renewTimer);
    if(closed||!token||!writer||typeof api.renew!=="function")return;
    const auth=token;
    renewTimer=setTimeout(async()=>{
      if(closed||token!==auth)return;
      try{
        await api.renew(auth);
        if(!closed&&token===auth)scheduleRenew();
      }catch(error){
        if(closed||token!==auth)return;
        if(error.message==="invalid_local_session"||error.message==="invalid_device_credentials"){
          blocked=true;token=null;snapshot=null;connected=false;stopWatch?.();clearTimeout(expiryTimer);
          onSnapshot(null);void publishStatus("invalid_local_session");
        }else{void publishStatus("local_session_renewal_pending");scheduleRenew(60000);}
      }
    },delay);
    renewTimer.unref?.();
  }
  function schedule(delay=0){
    if(!autoFlush||closed||!token||!writer||blocked||timer)return;
    if(activeFlush){dirty=true;return;}
    timer=setTimeout(()=>{timer=null;void flush().catch(()=>{});},delay);
    timer.unref?.();
  }
  function flush(){
    if(closed||!token||!writer)throw Error("local_music_primary_required");
    if(blocked)throw Error("music_outbox_requires_review");
    if(activeFlush)return activeFlush;
    const auth=token;
    dirty=false;
    const work=(async()=>{
      try{
        const result=await outbox.drain(async operation=>{
          if(closed||token!==auth)throw Error("invalid_local_session");
          try{return await api.write(auth,operation);}
          catch(error){
            if(error.message==="stale_music_start"&&!closed&&token===auth)return api.replay(auth,operation);
            throw error;
          }
        });
        failures=0;
        await publishStatus();
        return result;
      }catch(error){
        failures=Math.min(failures+1,6);
        if(["music_history_identity_conflict","music_start_conflict","idempotency_conflict","invalid_music_operation",
          "music_outbox_missing_ack","music_outbox_head_changed","music_primary_required","invalid_local_session","invalid_device_credentials"].includes(error.message))blocked=true;
        await publishStatus(error.message);
        throw error;
      }
    })();
    activeFlush=work;
    void work.then(result=>{
      activeFlush=null;
      if(result.pending||dirty)schedule(0);
    },()=>{
      activeFlush=null;
      schedule(500*2**failures+Math.floor(Math.random()*250));
    });
    return work;
  }
  async function close(){
    if(closed)return;
    closed=true;clearTimeout(timer);clearTimeout(expiryTimer);clearTimeout(renewTimer);stopWatch?.();
    const previous=token;token=null;snapshot=null;
    if(previous)await api.logout(previous).catch(()=>{});
  }
  return {
    canCapture: () => !closed && Boolean(token) && writer,
    async login(credentials){
      if(closed||token)throw Error("invalid_local_music_login");
      const result=await api.session(credentials);
      if(closed){if(result.token)void api.logout(result.token).catch(()=>{});throw Error("local_music_login_superseded");}
      if(typeof result.token!=="string"||!["primary_server","workstation"].includes(result.deviceRole))throw Error("invalid_local_session");
      if(expectedBinding){
        try{
          const binding=await api.binding(result.token);
          if(binding.sourceOwner!==expectedBinding.sourceOwner||binding.slug!==expectedBinding.slug)throw Error("music_station_binding_mismatch");
        }catch(error){await api.logout(result.token).catch(()=>{});throw error;}
        if(closed){await api.logout(result.token).catch(()=>{});throw Error("local_music_login_superseded");}
      }
      token=result.token;role=result.deviceRole;
      deviceLabel=typeof result.deviceLabel==="string"?result.deviceLabel:null;
      // Only the principal captures the song on air; a secondary may still edit curiosities and blocked songs.
      editor=api.localWriterAllowed!==false&&["owner","admin","operator"].includes(result.user?.role);
      writer=editor&&role==="primary_server";
      stopWatch=api.watch(token,replica,value=>{
        if(closed||!token)return;
        connected=true;lastSyncAt=Date.now();publishSnapshot(value);void publishStatus();
      },reason=>{
        if(closed)return;
        connected=false;
        if(reason==="invalid_local_session"){blocked=true;token=null;snapshot=null;clearTimeout(expiryTimer);clearTimeout(renewTimer);onSnapshot(null);}
        void publishStatus(reason||"connection_lost");
      });
      schedule(0);
      scheduleRenew();
      await publishStatus();
      return {owner:api.owner,role,writer,editor};
    },
    async enqueue(track){
      if(closed||!token||!writer)throw Error("local_music_primary_required");
      const result=await outbox.enqueue(track);
      schedule(0);void publishStatus();
      return {...result,localOnly:true};
    },
    async read(){
      if(closed||!token)throw Error("invalid_local_session");
      if(snapshot)return {snapshot:projectMusic(snapshot),connected};
      const current=await api.read(token);
      if(closed||!token)throw Error("invalid_local_session");
      return {snapshot:current,connected:false};
    },
    async catalog(query){
      if(closed||!token)throw Error("invalid_local_session");
      const auth=token,result=await api.catalog(auth,query);
      if(closed||token!==auth)throw Error("invalid_local_session");
      return result;
    },
    async distributionStatus(){
      if(closed||!token)throw Error("invalid_local_session");
      const auth=token,result=await api.distributionStatus(auth);
      if(closed||token!==auth)throw Error("invalid_local_session");
      return result;
    },
    async saveBlocked(edit){
      if(closed||!token||!editor)throw Error("local_music_primary_required");
      const auth=token,result=await api.saveBlocked(auth,edit);
      if(closed||token!==auth)throw Error("invalid_local_session");
      return result;
    },
    async cleaning(value){
      if(closed||!token||(value!=null&&!editor))throw Error("local_music_primary_required");
      return api.cleaning(token,value);
    },
    async saveBlockedImages(edit){
      if(closed||!token||!editor)throw Error("local_music_primary_required");
      return api.saveBlockedImages(token,edit);
    },
    async showCuriosity(edit){
      if(closed||!token||!editor)throw Error("local_music_primary_required");
      return api.showCuriosity(token,edit);
    },
    async importCuriosities(rows){
      if(closed||!token||!editor)throw Error("local_music_primary_required");
      const auth=token,result=await api.importCuriosities(auth,rows);
      if(closed||token!==auth)throw Error("invalid_local_session");
      return result;
    },
    async saveCuriosity(edit){
      if(closed||!token||!editor)throw Error("local_music_primary_required");
      const auth=token,result=await api.saveCuriosity(auth,edit);
      if(closed||token!==auth)throw Error("invalid_local_session");
      return result;
    },
    flush,close,
  };
}
module.exports={createLocalMusicRuntime};
