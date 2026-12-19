import {sign,verify,createHash,createPublicKey} from 'node:crypto';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const epoch=x=>typeof x==='string'&&/^[1-9]\d{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
function nextEpoch(current){
 const next=(BigInt(current)+1n).toString();
 if(!epoch(next))throw Error('authority_epoch_exhausted');
 return next;
}
const plan=x=>['A','B','C'].includes(x);
const keys=['tenantId','from','to','epoch','digest'];
function valid(t){return t&&Object.keys(t).length===keys.length&&keys.every(k=>Object.hasOwn(t,k))&&uuid.test(t.tenantId)&&plan(t.from)&&plan(t.to)&&t.from!==t.to&&epoch(t.epoch)&&hex.test(t.digest);}
export function nodeFingerprint(key){return createHash('sha256').update((key.type==='public'?key:createPublicKey(key)).export({type:'spki',format:'der'})).digest('hex');}
const message=(kind,t,targetKeyId)=>Buffer.from(JSON.stringify(['housemix-authority-v1',kind,...keys.map(k=>t[k]),targetKeyId??null]));
export function signAuthority(kind,transfer,key,targetKeyId=null){
 if(!['frozen','ready','grant','emergency-ready','emergency-grant'].includes(kind)||!valid(transfer)||key.asymmetricKeyType!=='ed25519')throw Error('invalid_authority_transfer');
 if(kind.endsWith('grant')?!hex.test(targetKeyId??''):targetKeyId!==null)throw Error('invalid_authority_target');
 return {transfer,...(kind==='emergency-grant'?{emergency:true}:{}),...(targetKeyId?{targetKeyId}:{}),signature:sign(null,message(kind,transfer,targetKeyId),key).toString('base64url')};
}
export function verifyAuthority(kind,proof,key){
 const t=proof?.transfer,s=proof?.signature;
 if(!valid(t)||key?.asymmetricKeyType!=='ed25519'||typeof s!=='string'||! /^[A-Za-z0-9_-]{86}$/.test(s)||(kind.endsWith('grant')?!hex.test(proof.targetKeyId??''):proof.targetKeyId!==undefined)||!verify(null,message(kind,t,proof.targetKeyId),key,Buffer.from(s,'base64url')))throw Error('invalid_authority_proof');
 return Object.fromEntries(keys.map(k=>[k,t[k]]));
}
export function planAuthorityTransfer({current,freeze,ready,sourceKey,targetKey,adminKey}){
 const a=verifyAuthority('frozen',freeze,sourceKey),b=verifyAuthority('ready',ready,targetKey);
 if(JSON.stringify(a)!==JSON.stringify(b)||a.tenantId!==current.tenantId||a.from!==current.plan||a.epoch!==current.epoch||nodeFingerprint(sourceKey)===nodeFingerprint(targetKey))throw Error('authority_transfer_conflict');
 return {next:{tenantId:a.tenantId,plan:a.to,epoch:nextEpoch(a.epoch)},grant:signAuthority('grant',a,adminKey,nodeFingerprint(targetKey))};
}

// A valid signature alone is insufficient. Each grant must extend the last
// accepted generation of the same station and address the provisioned node.
export function verifyAuthorityHistory(stored,tenantId,nodes,adminKey){
 let current={tenantId,plan:"A",epoch:"1"};
 const summary=[];
 for(const record of stored.history){
  const emergency=record.emergency===true;
  const transfer=verifyAuthority(emergency?"emergency-grant":"grant",record.grant,adminKey);
  const target=nodes[transfer.to];
  if(transfer.tenantId!==tenantId||transfer.epoch!==current.epoch||transfer.from!==current.plan||
    !target||nodeFingerprint(target)!==record.grant.targetKeyId||!!record.grant.emergency!==emergency)
    throw Error("authority_history_conflict");
  const ready=verifyAuthority(emergency?"emergency-ready":"ready",record.ready,target);
  if(JSON.stringify(transfer)!==JSON.stringify(ready))throw Error("authority_ready_mismatch");
  if(emergency){
    if(record.freeze||record.acceptDataLoss!==true||typeof record.isolationReference!=="string"||
       record.isolationReference.trim().length<20)throw Error("emergency_isolation_required");
  }else{
    const frozen=verifyAuthority("frozen",record.freeze,nodes[transfer.from]);
    if(JSON.stringify(transfer)!==JSON.stringify(frozen))throw Error("authority_freeze_mismatch");
  }
  current={tenantId,plan:transfer.to,epoch:nextEpoch(current.epoch)};
  summary.push({from:transfer.from,to:transfer.to,epoch:current.epoch,emergency});
 }
 if(stored.current.tenantId!==tenantId||current.epoch!==stored.current.epoch||current.plan!==stored.current.plan)
   throw Error("authority_history_incomplete");
 return summary;
}

export function planEmergencyTransfer({current,ready,targetKey,sourceKey,adminKey,isolationReference,acceptDataLoss}){
 const t=verifyAuthority('emergency-ready',ready,targetKey);
 if(t.tenantId!==current.tenantId||t.from!==current.plan||t.epoch!==current.epoch||nodeFingerprint(sourceKey)===nodeFingerprint(targetKey)||
   acceptDataLoss!==true||typeof isolationReference!=='string'||isolationReference.trim().length<20||isolationReference.length>1000)throw Error('emergency_isolation_required');
 // This is an audited HUMAN attestation of physical fencing, not proof from
 // the unavailable node. Never infer isolation from timeout/network failure.
 return {next:{tenantId:t.tenantId,plan:t.to,epoch:nextEpoch(t.epoch)},grant:signAuthority('emergency-grant',t,adminKey,nodeFingerprint(targetKey))};
}
