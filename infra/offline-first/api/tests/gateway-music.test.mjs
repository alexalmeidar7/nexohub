import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {publicMusicProjection,signPublicMusic,acceptPublicMusic,readPublicMusic} from '../gateway-music.mjs';
test('signed public snapshots exclude private records, reject rollback, conflicting cursor, wrong epoch and expired packets',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),tenantId=randomUUID(),now=Date.now(),epoch='2';
 const state=publicMusicProjection({playable:true,artista:'A',musica:'B',start_ms:now-1000,duration_seconds:180,curiosity:'Text',curiosity_expires_ms:now+500,private:'secret',identity:'private-hash',cover:'file:///private'});
 assert(!JSON.stringify(state).includes('private'));const e={tenantId,epoch,cursor:'7',issuedAt:now,state};
 const options={tenantId,epoch,publicKey,now};const accepted=acceptPublicMusic(signPublicMusic(e,privateKey),options);
 assert.equal(readPublicMusic(accepted,now).state.curiosity,'Text');assert.equal(readPublicMusic(accepted,now+500).state.curiosity,'');assert.equal(readPublicMusic(accepted,now+90001).available,false);
 assert.throws(()=>acceptPublicMusic(signPublicMusic({...e,cursor:'6'},privateKey),{...options,previous:accepted}),/rollback/);
 assert.throws(()=>acceptPublicMusic(signPublicMusic({...e,state:null},privateKey),{...options,previous:accepted}),/conflict/);
 assert.throws(()=>acceptPublicMusic(signPublicMusic({...e,epoch:'3'},privateKey),options),/signature/);
 assert.throws(()=>acceptPublicMusic(signPublicMusic(e,privateKey),{...options,now:now+90001}),/expired/);
 assert.throws(()=>acceptPublicMusic({...signPublicMusic(e,privateKey),envelope:{...e,cursor:'8'}},options),/signature/);
 assert.throws(()=>acceptPublicMusic(signPublicMusic({...e,tenantId:randomUUID()},privateKey),options),/signature/);
 const heartbeat=acceptPublicMusic(signPublicMusic({...e,issuedAt:now+1000},privateKey),{...options,now:now+1000,previous:accepted});assert.equal(heartbeat.issuedAt,now+1000);
 const next=acceptPublicMusic(signPublicMusic({...e,cursor:'8',state:null},privateKey),{...options,previous:accepted});assert.equal(readPublicMusic(next,now).state,null);
});
