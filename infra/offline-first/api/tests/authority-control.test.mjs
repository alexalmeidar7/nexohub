import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {signAuthority,verifyAuthority,planAuthorityTransfer,planEmergencyTransfer} from '../authority-control.mjs';
test('only matching signed fence and restored-target proof can advance A/B/C epoch',()=>{
 const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519'),admin=generateKeyPairSync('ed25519');
 const t={tenantId:randomUUID(),from:'A',to:'B',epoch:'1',digest:'a'.repeat(64)};
 const current={tenantId:t.tenantId,plan:'A',epoch:'1'},freeze=signAuthority('frozen',t,a.privateKey),ready=signAuthority('ready',t,b.privateKey);
 const options={current,freeze,ready,sourceKey:a.publicKey,targetKey:b.publicKey,adminKey:admin.privateKey};
 const result=planAuthorityTransfer(options);assert.deepEqual(result.next,{tenantId:t.tenantId,plan:'B',epoch:'2'});
 assert.deepEqual(verifyAuthority('grant',result.grant,admin.publicKey),t);
 assert.throws(()=>planAuthorityTransfer({...options,ready:signAuthority('ready',{...t,digest:'b'.repeat(64)},b.privateKey)}),/conflict/);
 assert.throws(()=>planAuthorityTransfer({...options,ready:signAuthority('ready',t,a.privateKey)}),/proof/);
 assert.throws(()=>planAuthorityTransfer({...options,current:result.next}),/conflict/);
 assert.throws(()=>planAuthorityTransfer({...options,freeze:null}),/proof/);
});

test('emergency transfer requires human physical isolation attestation and accepts data loss window',()=>{
 const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519'),admin=generateKeyPairSync('ed25519');
 const t={tenantId:randomUUID(),from:'A',to:'C',epoch:'4',digest:'a'.repeat(64)};
 const current={tenantId:t.tenantId,plan:'A',epoch:'4'};
 const options={current,ready:signAuthority('emergency-ready',t,b.privateKey),sourceKey:a.publicKey,targetKey:b.publicKey,adminKey:admin.privateKey};
 assert.throws(()=>planEmergencyTransfer(options),/isolation/);
 const result=planEmergencyTransfer({...options,acceptDataLoss:true,isolationReference:'Synthetic: power disconnected and quarantined'});
 assert.equal(result.next.epoch,'5');assert.equal(result.grant.emergency,true);
 assert.deepEqual(verifyAuthority('emergency-grant',result.grant,admin.publicKey),t);
 assert.throws(()=>verifyAuthority('grant',result.grant,admin.publicKey),/proof/);
});
