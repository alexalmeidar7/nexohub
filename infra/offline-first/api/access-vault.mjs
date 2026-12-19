import {validateRemote} from "./access-remote.mjs";
import {randomBytes,createPublicKey,generateKeyPairSync,createHmac} from "node:crypto";
import {createVault,unlock} from "./credential-vault.mjs";
export {unlock};
import {isAbsolute} from "node:path";
import {issue,prepareChange,journalStatus} from "./central-access.mjs";
export async function localAdmin(input){
  const {file,secret,account,action,tenant,directory}=input;
  if(account!=="alex@nexobrasil.net"||!isAbsolute(file))throw Error("admin_denied");
  const context="hm-admin-1/"+account;
  if(action==="initialize"){
    const pair=generateKeyPairSync("ed25519");
    await createVault(file,secret,{seed:randomBytes(32).toString("hex"),
      privateKey:pair.privateKey.export({type:"pkcs8",format:"pem"})},context);
    return {initialized:true};
  }
  const vault=await unlock(file,secret,context);
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(tenant)||!isAbsolute(directory))throw Error("invalid_scope");
  const config={tenant,directory,publicKey:createPublicKey(vault.privateKey).export({type:"spki",format:"pem"}),
    key:createHmac("sha256",Buffer.from(vault.seed,"hex")).update("tenant/"+tenant).digest("hex")};
  if(action==="enroll"){
    if(!isAbsolute(input.destination)||!isAbsolute(input.stationDirectory)||input.stationSecret===secret)throw Error("invalid_scope");
    if(input.remote)config.remote=validateRemote(input.remote);
    await createVault(input.destination,input.stationSecret,{...config,directory:input.stationDirectory},"hm-station-1");
    return {tenant,enrolled:true};
  }
  if(action==="directory")return journalStatus(config,true);
  if(action==="status")return journalStatus(config);
  if(action!=="issue")throw Error("invalid_action");
  return issue(config,vault.privateKey,await prepareChange(input.change),input.revision,input.previous);
}
