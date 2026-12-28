const { createLocalProgramApi } = require("./local-program-api.cjs");
const { createHash } = require("node:crypto");

function projectMusic(snapshot, now = Date.now()) {
  const state = snapshot.state;
  if (!state) return snapshot;
  return { ...snapshot, state: { ...state,
    curiosity: state.curiosity_expires_ms > now ? state.curiosity : "",
    curiosity_expires_ms: state.curiosity_expires_ms > now ? state.curiosity_expires_ms : null } };
}
function applyMusicEvent(rows,event) {
  if (rows.length !== 1 || !Array.isArray(rows[0].history) || !event.data?.state ||
      typeof event.data.state.start_ms !== "number") throw new Error("invalid_music_replica_event");
  const prior = rows[0];
  if (prior.state && event.data.state.start_ms < prior.state.start_ms) throw new Error("stale_music_replica_event");
  const play = event.data.play;
  const history = play ? [play,...prior.history.filter(row => row.id !== play.id)]
    .sort((a,b)=>Number(b.start_ms)-Number(a.start_ms)||String(b.id).localeCompare(String(a.id))).slice(0,50) : prior.history;
  return [{state:event.data.state,history}];
}
function createLocalMusicApi(env, fetchRequest=fetch) {
  if (env.HOUSEMIX_ENABLE_LOCAL_MUSIC !== "true") return null;
  const api = createLocalProgramApi({
    HOUSEMIX_ENABLE_LOCAL_PROGRAMS:"true",
    HOUSEMIX_PROGRAMS_API_URL:env.HOUSEMIX_MUSIC_API_URL,
    HOUSEMIX_PROGRAMS_OWNER_ID:env.HOUSEMIX_MUSIC_TENANT_ID,
    HOUSEMIX_PROGRAMS_DEVICE_KEY:env.HOUSEMIX_MUSIC_DEVICE_KEY,
    HOUSEMIX_PROGRAMS_LAN_APPROVED:env.HOUSEMIX_MUSIC_LAN_APPROVED,
    HOUSEMIX_PROGRAMS_LAN_CERT_FILE:env.HOUSEMIX_MUSIC_LAN_CERT_FILE,
    HOUSEMIX_PROGRAMS_LAN_CERT_PEM:env.HOUSEMIX_MUSIC_LAN_CERT_PEM,
    HOUSEMIX_PROGRAMS_LAN_PORT:env.HOUSEMIX_MUSIC_LAN_PORT,
  },fetchRequest,"music");
  const scope = createHash("sha256").update(JSON.stringify([api.owner,env.HOUSEMIX_MUSIC_API_URL,env.HOUSEMIX_MUSIC_DEVICE_KEY])).digest("hex");
  return {
    owner:api.owner,scope,get serverHostname(){return api.serverHostname;},localWriterAllowed:api.localWriterAllowed,loopback:api.loopback,session:api.session,logout:api.logout,
    renew:env.HOUSEMIX_PRIMARY_SESSION_RENEWAL_APPROVED==="true"&&api.loopback?api.renew:null,
    read:async token=>projectMusic(await api.read(token)),
    distributionStatus:api.distributionStatus,
    binding:api.binding,catalog:api.catalog,saveCuriosity:api.saveCuriosity,saveBlocked:api.saveBlocked,saveBlockedImages:api.saveBlockedImages,cleaning:api.cleaning,showCuriosity:api.showCuriosity,importCuriosities:api.importCuriosities,
    write:api.write,
    replay:(token,operation)=>api.write(token,operation,true),
    watch:(token,replica,onSnapshot,onError)=>api.watch(token,replica,state=>onSnapshot(projectMusic(state)),onError),
  };
}
module.exports={createLocalMusicApi,applyMusicEvent,projectMusic};
