"use strict";
const {createHash}=require("node:crypto");
const fs=require("node:fs/promises"),path=require("node:path");
const {writeXmlIfChanged}=require("./local-xml-write.cjs");

function stationFolders(owner,name,hashes){
  const full=name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"").slice(0,32);
  if(!full||/^(con|nul|aux|prn|com[0-9]|lpt[0-9])$/.test(full))throw Error("path");
  const aliases=[full];
  for(let i=full.length-1;i>0;i--){
    const slug=full.slice(0,i);
    const key=createHash("sha256").update(owner.toLowerCase()+"/"+slug).digest("hex");
    if(hashes.includes(key)){aliases.push(slug);break;}
  }
  return aliases;
}
function studioPaths(profile,slug,filename,resolve){
  const folders=new Set([slug]);
  if(profile&&profile.slug===slug){
    for(const name of profile.xmlFolders||[]){
      if(!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(name))throw Error("path");
      folders.add(name);
    }
  }
  return [...folders].map(folder=>resolve(folder,filename));
}
async function publishPaths(paths,xml,active,options){
  const outcomes=await Promise.allSettled(paths.map(async target=>{
    if(!active())throw Error("invalid_local_session");
    await fs.mkdir(path.dirname(target),{recursive:true});
    if(!active())throw Error("invalid_local_session");
    return writeXmlIfChanged(target,xml,options);
  }));
  for(const outcome of outcomes)if(outcome.status==="rejected")throw outcome.reason;
  return outcomes[0].value;
}
module.exports={stationFolders,studioPaths,publishPaths};
