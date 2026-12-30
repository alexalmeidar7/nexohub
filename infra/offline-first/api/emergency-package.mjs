// Emergency station package: one encrypted file per station, made from a Supabase backup on the
// operator's computer (never from the cloud, never in Git or in the installer). It carries the same
// snapshot the cloud reader returns and the Storage objects it references, so the activation that
// already copies and verifies a station runs unchanged, with no network at all.
//
// File: MAGIC | u32 header length | header JSON | identity (AES-256-GCM) | body (AES-256-GCM)
// Header (clear): format, KDF salt/params, IVs and lengths only. Station name, e-mail and data are encrypted.
// Body (clear, before encryption): u32 manifest length | manifest JSON | Storage objects, back to back.
import {createCipheriv,createDecipheriv,createHash,randomBytes,scrypt as scryptCb} from "node:crypto";
import {open,readFile,writeFile,rename} from "node:fs/promises";
import {promisify} from "node:util";

import {cloudReader} from "./activation-cloud.mjs";

const scrypt=promisify(scryptCb);
const MAGIC=Buffer.from("HMPKG1\n");
const KDF={N:32768,r:8,p:1,maxmem:64*1024*1024};
const ALPHABET="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const check=(v,code="package")=>{if(!v)throw Error(code)};
const sha256=b=>createHash("sha256").update(b).digest("hex");

// 25 characters from a 32-symbol alphabet without look-alikes (125 bits), shown as 5 groups of 5.
export function newPackageKey(){
  const bytes=randomBytes(25);
  const chars=[...bytes].map(b=>ALPHABET[b&31]).join("");
  return chars.match(/.{5}/g).join("-");
}
export const normalizePackageKey=key=>String(key??"").toUpperCase().replace(/[^A-Z0-9]/g,"");
const deriveKey=(key,salt)=>{
  const clean=normalizePackageKey(key);
  check(clean.length===25&&[...clean].every(c=>ALPHABET.includes(c)),"package-key");
  return scrypt(clean,salt,32,KDF);
};
function seal(key,iv,data){
  const cipher=createCipheriv("aes-256-gcm",key,iv);
  return Buffer.concat([cipher.update(data),cipher.final(),cipher.getAuthTag()]);
}
function unseal(key,iv,data,code){
  try{
    const decipher=createDecipheriv("aes-256-gcm",key,iv);
    decipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([decipher.update(data.subarray(0,-16)),decipher.final()]);
  }catch{throw Error(code)}
}

// identity: {owner, station, name, email, origin, backupAt, createdAt, counts}
// snapshot: what cloudReader(...).snapshot() returned. objects: [{url, bytes, type}].
export async function writePackage(file,{identity,snapshot,objects,skipped=[],key}){
  const media=[],blobs=[];
  let offset=0;
  for(const o of objects){
    media.push({url:o.url,sha:sha256(o.bytes),size:o.bytes.length,type:o.type||"application/octet-stream",offset});
    blobs.push(o.bytes);offset+=o.bytes.length;
  }
  const manifest=Buffer.from(JSON.stringify({format:1,identity,snapshot,media,skipped}));
  const length=Buffer.alloc(4);length.writeUInt32BE(manifest.length);
  const body=Buffer.concat([length,manifest,...blobs]);
  const salt=randomBytes(16),identityIv=randomBytes(12),bodyIv=randomBytes(12);
  const k=await deriveKey(key,salt);
  const clearIdentity=Buffer.from(JSON.stringify({...identity,bodySha256:sha256(body),bodyBytes:body.length}));
  const identityCipher=seal(k,identityIv,clearIdentity),bodyCipher=seal(k,bodyIv,body);
  const header=Buffer.from(JSON.stringify({format:1,kdf:{name:"scrypt",...KDF,salt:salt.toString("base64")},
    identity:{iv:identityIv.toString("base64"),bytes:identityCipher.length},body:{iv:bodyIv.toString("base64"),bytes:bodyCipher.length}}));
  const headerLength=Buffer.alloc(4);headerLength.writeUInt32BE(header.length);
  const tmp=file+"."+randomBytes(6).toString("hex")+".tmp";
  await writeFile(tmp,Buffer.concat([MAGIC,headerLength,header,identityCipher,bodyCipher]),{flag:"wx",mode:0o600,flush:true});
  await rename(tmp,file);
  return {bytes:MAGIC.length+4+header.length+identityCipher.length+bodyCipher.length,media:media.length,mediaBytes:offset};
}

async function readHeader(handle){
  const start=Buffer.alloc(MAGIC.length+4);
  await handle.read(start,0,start.length,0);
  check(start.subarray(0,MAGIC.length).equals(MAGIC),"package-format");
  const length=start.readUInt32BE(MAGIC.length);
  check(length>0&&length<65536,"package-format");
  const raw=Buffer.alloc(length);
  await handle.read(raw,0,length,start.length);
  let header;
  try{header=JSON.parse(raw)}catch{throw Error("package-format")}
  check(header?.format===1&&header.kdf?.name==="scrypt"&&Number.isSafeInteger(header.identity?.bytes)&&Number.isSafeInteger(header.body?.bytes),"package-format");
  return {header,identityAt:start.length+length,bodyAt:start.length+length+header.identity.bytes};
}
const kdfKey=(key,header)=>deriveKey(key,Buffer.from(header.kdf.salt,"base64"));

// Small and fast: who the package belongs to. A wrong key fails here ("package-key").
export async function readPackageIdentity(file,key){
  const handle=await open(file,"r");
  try{
    const {header,identityAt,bodyAt}=await readHeader(handle);
    const {size}=await handle.stat();
    check(size===bodyAt+header.body.bytes,"package-format");
    const data=Buffer.alloc(header.identity.bytes);
    await handle.read(data,0,data.length,identityAt);
    const k=await kdfKey(key,header);
    return JSON.parse(unseal(k,Buffer.from(header.identity.iv,"base64"),data,"package-key"));
  }finally{await handle.close()}
}

export async function openPackage(file,key){
  const all=await readFile(file);
  const handle=await open(file,"r");
  let parts;
  try{parts=await readHeader(handle)}finally{await handle.close()}
  const {header,identityAt,bodyAt}=parts;
  check(all.length===bodyAt+header.body.bytes,"package-format");
  const k=await kdfKey(key,header);
  const identity=JSON.parse(unseal(k,Buffer.from(header.identity.iv,"base64"),all.subarray(identityAt,bodyAt),"package-key"));
  const body=unseal(k,Buffer.from(header.body.iv,"base64"),all.subarray(bodyAt),"package");
  check(body.length===identity.bodyBytes&&sha256(body)===identity.bodySha256,"package");
  const length=body.readUInt32BE(0);
  const manifest=JSON.parse(body.subarray(4,4+length));
  check(manifest.format===1&&manifest.identity?.owner===identity.owner&&manifest.identity.station===identity.station,"package");
  const blobs=body.subarray(4+length);
  for(const m of manifest.media)check(m.offset+m.size<=blobs.length&&sha256(blobs.subarray(m.offset,m.offset+m.size))===m.sha,"package");
  return {identity,manifest,blobs};
}

// Same interface as cloudReader(): identify() and snapshot(). The device is this computer.
export function packageReader(pkg,{deviceId}){
  const {identity,manifest}=pkg;
  return {
    identify:async()=>({owner:identity.owner,deviceId,station:identity.station,name:identity.name,email:identity.email}),
    snapshot:async()=>structuredClone(manifest.snapshot),
  };
}
// Serves the Storage objects of the package where the activation would download them. Nothing else answers.
export function packageRequest(pkg){
  const byUrl=new Map(pkg.manifest.media.map(m=>[m.url,m]));
  return async url=>{
    const m=byUrl.get(String(url));
    if(!m)return new Response(null,{status:404});
    const bytes=pkg.blobs.subarray(m.offset,m.offset+m.size);
    return new Response(bytes,{status:200,headers:{"content-length":String(m.size),"content-type":m.type}});
  };
}

// First access of a new station (desktop/first-access.cjs): the same package, with nothing inside. It goes by the path that
// already prepares, copies and checks a station, so a new one and a recovered one are the same for the rest of the House Mix.
export async function writeEmptyPackage(file,{owner,station,name,email,key}){
  const origin="https://estacaonova.supabase.co",tables={empresa_config:[{id:station,user_id:owner,nome:name,ativo:true}],user_settings:[{user_id:owner,infomusic_excecoes:"",music_source_mode:"online",music_xml_url:""}]};
  const request=async url=>{const rows=tables[new URL(String(url)).pathname.split("/").pop()]??[];
    return Response.json(rows,{headers:{"content-range":(rows.length?"0-"+(rows.length-1):"*")+"/"+rows.length}});};
  const snapshot=await cloudReader({origin,apiKey:"sb_publishable_vazio",accessToken:"x",owner,deviceId:"00000000-0000-4000-8000-000000000001",request}).snapshot({station});
  return writePackage(file,{identity:{owner,station,name,email,origin,backupAt:new Date().toISOString(),createdAt:new Date().toISOString(),counts:{programs:0},empty:true},snapshot,objects:[],key});
}
