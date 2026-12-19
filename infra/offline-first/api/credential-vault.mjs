import {createCipheriv,createDecipheriv,randomBytes,scrypt} from "node:crypto";
import {promisify} from "node:util";
import {writeFile,readFile} from "node:fs/promises";
const derive=async(secret,salt)=>{
  if(typeof secret!=="string"||secret.length<16||secret.length>512)throw Error("invalid_vault_secret");
  return promisify(scrypt)(secret,salt,32,{N:65536,r:8,p:1,maxmem:128*1024*1024});
};
export async function createVault(file,secret,data,context){
  const iv=randomBytes(12),salt=randomBytes(16),key=await derive(secret,salt);
  try{
    const cipher=createCipheriv("aes-256-gcm",key,iv);
    cipher.setAAD(Buffer.from(context));
    const body=Buffer.concat([cipher.update(JSON.stringify(data)),cipher.final()]);
    await writeFile(file,Buffer.concat([salt,iv,cipher.getAuthTag(),body]),{flag:"wx",mode:0o600,flush:true});
  }finally{key.fill(0)}
}
export async function unlock(file,secret,context){
  const buf=await readFile(file);
  if(buf.length<45||buf.length>16384)throw Error("invalid_vault");
  const key=await derive(secret,buf.subarray(0,16));
  try{
    const cipher=createDecipheriv("aes-256-gcm",key,buf.subarray(16,28));
    cipher.setAAD(Buffer.from(context));cipher.setAuthTag(buf.subarray(28,44));
    return JSON.parse(Buffer.concat([cipher.update(buf.subarray(44)),cipher.final()]));
  }finally{key.fill(0)}
}
