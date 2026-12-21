import type {Plugin} from "vite";
import ts from "typescript";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {createRequire} from "node:module";

// Stations with a second XML folder; every other one (the Interativa included) writes one folder.
// Read from the project root, like clientAuthAccounts.ts below.
const {XML_MIRROR_SLUGS}=createRequire(process.cwd()+"/")("./desktop/xml-mirror.cjs") as {XML_MIRROR_SLUGS:readonly string[]};

export function xmlPathHashes(code:string,suffixes:Record<string,string>={}){
  const source=ts.createSourceFile("accounts.ts",code,ts.ScriptTarget.Latest,true);
  const hashes:string[]=[];
  for(const s of source.statements) if(ts.isVariableStatement(s)){
    for(const d of s.declarationList.declarations){
      if(d.name.getText(source)!=="CLIENT_ACCOUNTS"||!d.initializer||!ts.isArrayLiteralExpression(d.initializer))continue;
      for(const row of d.initializer.elements) if(ts.isObjectLiteralExpression(row)){
        const fields:Record<string,string>={};
        for(const p of row.properties) if(ts.isPropertyAssignment(p)&&ts.isStringLiteral(p.initializer))
          fields[p.name.getText(source)]=p.initializer.text;
        if(fields.id&&fields.slug&&!fields.parentUserId){
          const hash=createHash("sha256").update(fields.id.toLowerCase()+"/"+fields.slug).digest("hex");
          hashes.push(hash);
          const full=fields.nome?.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"");
          if(XML_MIRROR_SLUGS.includes(fields.slug)&&full?.startsWith(fields.slug)&&/(fm|am)$/.test(fields.slug)&&/^\d{2,4}$/.test(full.slice(fields.slug.length)))
            suffixes[hash]=full.slice(fields.slug.length);
        }
      }
    }
  }
  if(!hashes.length)throw Error("Missing desktop XML path fingerprints");
  return hashes;
}

// Only the legacy fallback data is excluded. Keep the registered program
// resolver, authorisation and user-scoped server queries intact.
const catalogues:Record<string,Record<string,string>>={
  "lib/houseMixProgramasService.ts":{DEFAULT_STATION_DATA:"{}"},
  "lib/stationParticipantesData.ts":{DEFAULT_STATION_PARTICIPANTES:"{}"},
  "components/ClientesPage.tsx":{DEFAULT_AGENCY_CLIENTS:"{}"},
  "pages/Promocoes.tsx":{DEFAULT_POSITIVA_CONFIG:"{}",DEFAULT_POSITIVA_APRESENTADORES:"[]",DEFAULT_POSITIVA_PROGRAMAS:"[]"},
};
export function stripStationCatalogues(code:string,id:string,isolated=false){
  const key=id.replace(/\\/g,"/").split("/src/").pop()??"";
  const fields:Record<string,string>=isolated&&key==="lib/clientAuthAccounts.ts"
    ? {CLIENT_ACCOUNTS:"[]",POSITIVA_USER_ID:'""',POSITIVA_TESTEMUNHAIS_IDS:"new Set<string>()"}
    : catalogues[key];
  if(!fields)return;
  const source=ts.createSourceFile(id,code,ts.ScriptTarget.Latest,true,id.endsWith("tsx")?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  const found=new Set<string>();
  const edits:Array<[number,number,string]>=[];
  for(const statement of source.statements){
    if(!ts.isVariableStatement(statement))continue;
    for(const declaration of statement.declarationList.declarations){
      const name=declaration.name.getText(source);
      if(!declaration.initializer||!Object.prototype.hasOwnProperty.call(fields,name))continue;
      if(found.has(name))throw Error("Duplicate station catalogue "+name);
      found.add(name);
      edits.push([declaration.initializer.getStart(source),declaration.initializer.end,fields[name]]);
    }
  }
  if(found.size!==Object.keys(fields).length)throw Error("Review private station catalogue in "+key);
  for(const [start,end,value] of edits.reverse())code=code.slice(0,start)+value+code.slice(end);
  return code;
}

export function privateStationData(isolated=false,official=false):Plugin{
  const privateValues=isolated||official?[...new Set(readFileSync("src/lib/clientAuthAccounts.ts","utf8")
    .match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/ig)?.map(v=>v.toLowerCase()))]:[];
  return {
    name:"exclude-station-exports",apply:"build",enforce:"pre",
    load(id){
      const file=id.replace(/\\/g,"/").split("?")[0];
      if(!file.includes("/src/data/")||!file.endsWith(".json"))return;
      if(id!==file)throw Error("Raw station export forbidden");
      if(file.endsWith("/supabase_local_db.json"))return '{"stations":[],"tables":{},"storage":{}}';
      if(file.endsWith("/sponsor_logo_assets.json"))return '{"nameToFilename":{},"urlMapping":{}}';
      if(/\/(empresa_config_sync|xml_enquetes_sync)\.json$/.test(file))return "{}";
      throw Error("Review station data import "+file);
    },
    transform(code,id){
      const clean=stripStationCatalogues(code,id,isolated||official);
      if(!(isolated||official)||!id.replace(/\\/g,"/").includes("/src/"))return clean;
      let output=clean??code;
      if(official&&id.endsWith("desktopStationSlug.ts")){
        const marker="/* HMD_XML_PATHS */ []";
        if(!output.includes(marker))throw Error("Missing desktop XML path marker");
        const suffixes:Record<string,string>={};
        output=output.replace(marker,JSON.stringify(xmlPathHashes(readFileSync("src/lib/clientAuthAccounts.ts","utf8"),suffixes)))
          .replace("/* HMD_XML_SUFFIXES */ {}",JSON.stringify(suffixes));
      }
      if(isolated)output=output.replace(/\b[a-z0-9-]+\.supabase\.co\b/ig,"offline.invalid");
      const lower=output.toLowerCase();
      for(const [i,value] of privateValues.entries()){
        if(lower.includes(value))output=output.replace(new RegExp(value.replace(/[.+]/g,"\\$&"),"ig"),"unbound-"+i);
      }
      // Keep third-party license notices untouched. Only application source
      // is transformed, before bundling and content hashing.
      if(isolated&&/\.[jt]sx?$/.test(id)){
        output=output.replace(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/ig,()=>"offline-contact-unavailable");
      }
      return output;
    },
    renderChunk:{order:"post",handler(code){
      if(!isolated)return;
      const masked=code.replace(/\b[a-z0-9-]+\.supabase\.co\b/ig,"offline.invalid");
      if(masked!==code)return {code:masked,map:null};
    }},
    generateBundle(_,bundle){
      // Official desktop builds must not carry any client e-mail or ID either:
      // the station is identified from the signed-in account's own data.
      if(official&&!isolated)for(const file of Object.values(bundle)){
        const text=file.type==="chunk"?file.code:typeof file.source==="string"?file.source:"";
        const lower=text.toLowerCase();
        if(privateValues.some(v=>lower.includes(v)))throw Error("Station identity in "+file.fileName);
      }
      if(!isolated)return;
      for(const fileName of ["images/player-bg.png","images/ott-program-seal-gradient.png",
        "fonts/Roboto.ttf","fonts/Roboto-OFL.txt","favicon.png","placeholder.svg"]){
        this.emitFile({type:"asset",fileName,source:readFileSync("public/"+fileName)});
      }
      for(const file of Object.values(bundle)){
        if(file.type!=="chunk")continue;
        const code=file.code.toLowerCase();
        if(privateValues.some(v=>code.includes(v))||/\b[a-z0-9-]+\.supabase\.co\b/i.test(code))
          throw Error("Station identity or cloud endpoint in "+file.fileName);
      }
    }
  };
}
