import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes,generateKeyPairSync} from "node:crypto";
import {mkdtemp,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {offerBackupKeys} from "../../../../desktop/backup-key-channel.cjs";
import {consumeBackupKeys} from "../nexo-host-keys.mjs";
import {evidencePublisher,verifyEvidence} from "../nexo-evidence.mjs";
test("one-time handoff signs only the activated station and distinguishes actual service",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"nexo-"));
  const {publicKey,privateKey}=generateKeyPairSync("ed25519");
  const data={privateKey:privateKey.export({type:"pkcs8",format:"pem"}),streamKey:randomBytes(32).toString("hex"),
    tenant:randomUUID(),owner:randomUUID(),slug:"radio-test"};
  const env={NEXO_BACKUP_TENANT_ID:data.tenant,NEXO_BACKUP_SLUG:data.slug,NEXO_BACKUP_EVIDENCE_DIR:dir,HOUSEMIX_AUTHORITY_PLAN:"A"};
  const offer=await offerBackupKeys(data,dir);
  try{
    assert.ok(!JSON.stringify(offer.env).includes(data.streamKey));
    const once={...env,...offer.env};
    const keys=await consumeBackupKeys(once);
    assert.equal(once.HOUSEMIX_NEXO_NONCE,undefined);
    await assert.rejects(consumeBackupKeys({...env,...offer.env}));
    const row={id:data.tenant,source_owner_id:data.owner,slug:data.slug,epoch:"1",plan:"A",owners:[],frozen:false};
    const pub=evidencePublisher(async()=>[row],env,keys);
    await pub.publish();
    const read=async()=>verifyEvidence(JSON.parse(await readFile(join(dir,"A.json"),"utf8")),publicKey,"A");
    assert.equal((await read()).servedAt,null);
    pub.observe({operatorVerified:true,path:"/v1/programs",device:{tenant_id:data.tenant,device_role:"primary_server"}},
      {once:(name,fn)=>fn(),statusCode:200});
    await pub.publish();
    assert.ok((await read()).servedAt>0);
    row.source_owner_id=randomUUID();
    await assert.rejects(pub.publish(),/invalid_station/);
  }finally{offer.close();}
});
