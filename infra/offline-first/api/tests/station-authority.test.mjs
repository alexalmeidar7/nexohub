import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {freezeStation,readyStation,activateStation} from '../station-authority.mjs';
import {planAuthorityTransfer} from '../authority-control.mjs';
const url=new URL(process.env.DATABASE_URL);
if(url.pathname!=='/housemix_test'||!['localhost','127.0.0.1'].includes(url.hostname))throw Error('disposable_database_required');
const db=postgres(url.href,{max:3}),tenantId=randomUUID(),id=randomUUID();
const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519'),admin=generateKeyPairSync('ed25519');
try{
 await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenantId},${'fence-'+tenantId},'Synthetic fence')`;
 await db`INSERT INTO housemix_local_authority(tenant_id,plan,epoch) VALUES(${tenantId},'A',1)`;
 await db`INSERT INTO housemix_local_programs(tenant_id,id,version,data) VALUES(${tenantId},${id},1,'{"nome":"Synthetic"}'::jsonb)`;
 const freeze=await freezeStation(db,{tenantId,plan:'A',target:'B',nodeKey:a.privateKey});
 await assert.rejects(db`UPDATE housemix_local_programs SET version=2 WHERE tenant_id=${tenantId}`,/station_authority_frozen/);
 const ready=await readyStation(db,{tenantId,plan:'B',freeze,sourceKey:a.publicKey,nodeKey:b.privateKey});
 const {grant}=planAuthorityTransfer({current:{tenantId,plan:'A',epoch:'1'},freeze,ready,sourceKey:a.publicKey,targetKey:b.publicKey,adminKey:admin.privateKey});
 await assert.rejects(activateStation(db,{tenantId,plan:'A',grant,ready,adminKey:admin.publicKey,nodePublicKey:a.publicKey}),/proof|conflict/);
 // Same disposable database simulates target after a verified restore. Actual
 // independent-cluster restore is a separate required physical acceptance test.
 await activateStation(db,{tenantId,plan:'B',grant,ready,adminKey:admin.publicKey,nodePublicKey:b.publicKey});
 await db`UPDATE housemix_local_programs SET version=2 WHERE tenant_id=${tenantId}`;
 await assert.rejects(activateStation(db,{tenantId,plan:'B',grant,ready,adminKey:admin.publicKey,nodePublicKey:b.publicKey}),/mismatch/);
 console.log('PASS: transactional freeze, matching digest, signed transfer and replay rejection');
}finally{await db.end({timeout:5});}
