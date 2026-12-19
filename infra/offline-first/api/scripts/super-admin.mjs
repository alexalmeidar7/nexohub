// One command per private stdin pipe. No command-line or environment passwords.
import {localAdmin} from "../access-vault.mjs";
try{
  process.stdin.setEncoding("utf8");
  let input="";
  for await(const chunk of process.stdin){input+=chunk;if(input.length>32768)throw Error("invalid_request");}
  process.stdout.write(JSON.stringify(await localAdmin(JSON.parse(input)))+"\n");
}catch(error){
  const code=error.code==="EEXIST"?"revision_or_file_exists":
    ["access_conflict","invalid_access_event","license_required"].includes(error.message)?error.message:"admin_denied";
  process.stdout.write(JSON.stringify({error:code})+"\n");process.exitCode=1;
}
