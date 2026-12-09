import { sign, verify, createHash } from 'node:crypto';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const counter=n=>typeof n==='string'&&/^(0|[1-9]\d{0,18})$/.test(n)&&BigInt(n)<=9223372036854775807n;
const text=(v,max)=>typeof v==='string'&&v.length<=max;
const time=n=>Number.isSafeInteger(n)&&n>=946684800000&&n<4102444800000;
const fields=['playable','artista','musica','start_ms','duration_seconds','curiosity','curiosity_expires_ms'];
function exact(o,keys){return o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));}
export function publicMusicProjection(state){
  if(state?.public_break===true){const p={playable:true,artista:'BREAK',musica:'BREAK',start_ms:state.start_ms,duration_seconds:state.public_break_duration??0,curiosity:'',curiosity_expires_ms:null};if(!validProjection(p))throw Error('invalid_gateway_projection');return p;}
  if(!state?.playable)return null;
  const p={playable:true,artista:state.artista,musica:state.musica,start_ms:state.start_ms,duration_seconds:state.duration_seconds,
    curiosity:state.curiosity??'',curiosity_expires_ms:state.curiosity_expires_ms??null};
  if(!validProjection(p))throw Error('invalid_gateway_projection');return p;
}
function validProjection(p){return p===null||exact(p,fields)&&p.playable===true&&text(p.artista,500)&&p.artista.trim()&&text(p.musica,500)&&p.musica.trim()&&time(p.start_ms)&&Number.isInteger(p.duration_seconds)&&p.duration_seconds>=0&&p.duration_seconds<=86400&&text(p.curiosity,16000)&&(p.curiosity_expires_ms===null||time(p.curiosity_expires_ms));}
const payload=p=>JSON.stringify(p===null?null:Object.fromEntries(fields.map(k=>[k,p[k]])));
const message=e=>Buffer.from(['housemix-public-music-v1',e.tenantId,e.epoch,e.cursor,String(e.issuedAt),payload(e.state)].join('\n'));
const fingerprint=e=>createHash('sha256').update(payload(e.state)).digest('hex');
function validEnvelope(e){return exact(e,['tenantId','epoch','cursor','issuedAt','state'])&&uuid.test(e.tenantId)&&counter(e.epoch)&&e.epoch!=='0'&&counter(e.cursor)&&time(e.issuedAt)&&validProjection(e.state);}
export function signPublicMusic(envelope,privateKey){
  if(!validEnvelope(envelope)||privateKey.asymmetricKeyType!=='ed25519')throw Error('invalid_gateway_envelope');
  return {envelope,signature:sign(null,message(envelope),privateKey).toString('base64url')};
}
export function acceptPublicMusic(packet,{tenantId,epoch,publicKey,previous=null,now=Date.now(),maxAgeMs=90000}){
  const e=packet?.envelope,s=packet?.signature;
  if(!validEnvelope(e)||e.tenantId!==tenantId||e.epoch!==epoch||publicKey.asymmetricKeyType!=='ed25519'||typeof s!=='string'||! /^[A-Za-z0-9_-]{86}$/.test(s)||
     !verify(null,message(e),publicKey,Buffer.from(s,'base64url')))throw Error('gateway_signature_invalid');
  if(e.issuedAt>now+5000||now-e.issuedAt>maxAgeMs||e.state&&e.state.start_ms>e.issuedAt+5000)throw Error('gateway_snapshot_expired');
  if(previous){
    // Epochs are provisioned out-of-band, not accepted from a sender. A stale
    // server cannot promote itself by increasing the epoch in its own packet.
    if(previous.tenantId!==tenantId||previous.epoch!==epoch||BigInt(e.cursor)<BigInt(previous.cursor)||e.issuedAt<previous.issuedAt)throw Error('gateway_snapshot_rollback');
    if(e.cursor===previous.cursor&&fingerprint(e)!==fingerprint(previous))throw Error('gateway_cursor_conflict');
  }
  return structuredClone(e);
}
export function readPublicMusic(snapshot,now=Date.now(),maxAgeMs=90000){
  if(!snapshot||snapshot.issuedAt>now+5000||now-snapshot.issuedAt>maxAgeMs)return {available:false,state:null};
  const state=snapshot.state;
  return {available:true,cursor:snapshot.cursor,state:state?{...state,curiosity:state.curiosity_expires_ms>now?state.curiosity:'',curiosity_expires_ms:state.curiosity_expires_ms>now?state.curiosity_expires_ms:null}:null};
}
