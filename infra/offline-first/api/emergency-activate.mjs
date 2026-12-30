import {activate} from "./activate-station.mjs";
import {openPackage,packageReader,packageRequest} from "./emergency-package.mjs";
// Emergency package (no cloud): the activation reads the station from the encrypted file and its Storage
// objects from the same file. The session below only has the shape the media importer checks; it is never sent.
export async function activateFromPackage(db,input,report){
  const {path:file,key}=input.package??{};
  if(typeof file!=="string"||typeof key!=="string")throw Error("package");
  const pkg=await openPackage(file,key);
  if(pkg.identity.owner!==input.owner||pkg.identity.station!==input.station)throw Error("package");
  const origin=pkg.identity.origin,b64=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
  const accessToken=[b64({alg:"none",typ:"JWT"}),b64({sub:input.owner,role:"authenticated",iss:origin+"/auth/v1",exp:Math.floor(Date.now()/1000)+6*3600}),"pacote-local"].join(".");
  const {package:_omit,...rest}=input;
  return activate(db,{...rest,origin,apiKey:"sb_publishable_pacote_local",accessToken},report,packageReader(pkg,{deviceId:input.deviceId}),packageRequest(pkg),
    {skip:new Set((pkg.manifest.skipped??[]).map(x=>x.url)),allowDeferredMedia:true,allowEmpty:pkg.identity.empty===true});
}
