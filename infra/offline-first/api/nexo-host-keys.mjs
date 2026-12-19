import crypto from "node:crypto";
import net from "node:net";
export async function consumeBackupKeys(env){
  const endpoint=env.HOUSEMIX_NEXO_PIPE,value=env.HOUSEMIX_NEXO_NONCE;
  delete env.HOUSEMIX_NEXO_PIPE;
  delete env.HOUSEMIX_NEXO_NONCE;
  if(!endpoint&&!value)return null;
  if(!endpoint||!/^[a-f0-9]{64}$/.test(value))throw Error("invalid_key_channel");
  const nonce=Buffer.from(value,"hex");
  try{
    const socket=net.connect(endpoint);
    socket.setTimeout(5000,()=>socket.destroy(Error("key_timeout")));
    socket.write(crypto.createHmac("sha256",nonce).update(endpoint).digest());
    let body=Buffer.alloc(0);
    for await(const chunk of socket){
      if(body.length+chunk.length>8192)throw Error("key_limit");
      body=Buffer.concat([body,chunk]);
    }
    const decipher=crypto.createDecipheriv("aes-256-gcm",nonce,body.subarray(0,12));
    decipher.setAuthTag(body.subarray(-16));
    const data=JSON.parse(Buffer.concat([decipher.update(body.subarray(12,-16)),decipher.final()]));
    if(data.tenant!==env.NEXO_BACKUP_TENANT_ID||data.slug!==env.NEXO_BACKUP_SLUG||
      !/^[0-9a-f]{64}$/.test(data.streamKey)||crypto.createPrivateKey(data.privateKey).asymmetricKeyType!=="ed25519")
      throw Error("invalid_key_scope");
    return data;
  }finally{nonce.fill(0);}
}
