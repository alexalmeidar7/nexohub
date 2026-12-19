import {build} from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import {readFileSync} from "node:fs";
import ts from "typescript";

const locutor = process.argv[2] === "locutor";
const privateIds = new Set(readFileSync("src/lib/clientAuthAccounts.ts","utf8")
  .match(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/gi).map(id=>id.toLowerCase()));
if (!locutor && process.argv[2] !== "desktop") throw Error("Specify desktop or locutor");
const emptyCatalogues = {
  supabaseDatabaseSnapshot: `export const getLocalDatabaseSnapshot=()=>({tables:{},stations:[],storage:{}}),
    getSnapshotEmpresa=()=>null, getSnapshotTable=()=>[], getSnapshotProgramas=()=>[], getSnapshotLogos=()=>[],
    getSnapshotApresentadores=()=>[], getSnapshotStreamingChannels=()=>[], getSnapshotPrerolls=()=>[],
    getSnapshotShopProducts=()=>[],getSnapshotStorageObjects=()=>[], getSnapshotTestemunhais=()=>[], getSnapshotPromocoes=()=>[];`,
  clientAuthAccounts: `export const CLIENT_ACCOUNTS=[], POSITIVA_USER_ID=null, POSITIVA_TESTEMUNHAIS_IDS=new Set();
    export const findClientAccountByEmail=()=>null,findClientAccountById=()=>null,isPositivaStationAccount=()=>false;`,
  stationParticipantesData: "export const DEFAULT_STATION_PARTICIPANTES={};",
  onAirPresenterResolver: `export const CANONICAL_PRESENTERS={}, getPresentersForStation=()=>[], resolvePresenterForProgram=()=>null,
    resolveSafePresenterPhoto=()=>null, POSITIVA_LOCUTOR_PHOTOS=new Set(), INTERATIVA_LOCUTOR_PHOTOS=new Set(), CULTURA_LOCUTOR_PHOTOS=new Set();`,
};
// Exclude the legacy initializers at build time, leaving source files intact.
const exclusions = {
  "Promocoes.tsx": { DEFAULT_POSITIVA_CONFIG:"{}",DEFAULT_POSITIVA_APRESENTADORES:"[]",
    DEFAULT_POSITIVA_PROGRAMAS:"[]", PROGRAMAS_VISIVEIS:"[]", POSITIVA_USER_ID:'""',LEGACY_POSITIVA_USER_IDS:"new Set()" },
  "ClientesPage.tsx": { DEFAULT_AGENCY_CLIENTS:"{}",isSuperAdmin:"false" },
};
function removeCatalogues(code,id,overrides){
  const source=ts.createSourceFile(id,code,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const changes=[];
  function visit(node){
    if(ts.isVariableDeclaration(node)&&node.initializer&&Object.hasOwn(overrides,node.name.getText(source))){
      changes.push([node.initializer.getStart(source),node.initializer.end,overrides[node.name.getText(source)]]);
    }else ts.forEachChild(node,visit);
  }
  visit(source);
  if(changes.length!==Object.keys(overrides).length) throw Error("Review offline exclusions in "+id);
  for(const [start,end,value] of changes.reverse())code=code.slice(0,start)+value+code.slice(end);
  return code;
}
await build({
  configFile:false,mode:"offline-pilot",envFile:false,publicDir:false,
  resolve:{alias:{"@":path.resolve("src")}},
  plugins:[{
    name:"offline-renderer",enforce:"pre",
    transformIndexHtml:{order:"pre",handler(html){
      return locutor ? html : '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>House Mix Desktop</title><body><div id="root"></div><script type="module" src="/src/offline-pilot.tsx"></script></body></html>';
    }},
    load(id) {
      const overrides=exclusions[path.basename(id)];
      if(overrides&&id.includes("/src/"))return removeCatalogues(readFileSync(id,"utf8"),id,overrides);
      const name = id.match(/\/src\/lib\/(\w+)\.ts$/)?.[1];
      if(name==="houseMixProgramasService"){
        const code=readFileSync(id,"utf8");
        const start=code.indexOf("export function normalizeClientKey(");
        const end=code.indexOf("export function getStoredCustomPrograms(");
        if(start<0||end<=start)throw Error("Review station program catalogue boundaries");
        return code.slice(0,start)+`export const DEFAULT_STATION_DATA={};
          export function normalizeClientKey(value){return String(typeof value==="string"?value:value?.id??"").trim().toUpperCase()}`+code.slice(end);
      }
      if (Object.hasOwn(emptyCatalogues,name)) return emptyCatalogues[name];
      if (/\/src\/data\/.*\.json$/.test(id)) {
        if (id.endsWith("/sponsor_logo_assets.json")) return '{"nameToFilename":{},"urlMapping":{}}';
        if (id.endsWith("/supabase_local_db.json")) return '{"tables":{},"stations":[],"storage":{}}';
        return "{}";
      }
    },
    transform(code,id){
      if(!id.includes("/src/")||!/[.]tsx?$/.test(id))return;
      return code.replace(/https:\/\/[a-z0-9]+\.supabase\.co/gi,"https://offline.invalid")
        .replace(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/gi,value=>privateIds.has(value.toLowerCase())?"unbound-"+[...privateIds].indexOf(value.toLowerCase()):value)
        .replace(/alex@nexobrasil\.net/gi,"unbound@offline.invalid")
        .replace(/"(?:positivafm@positivafm\.com\.br|interativafmgynaovivo@gmail\.com|452ebd1e-61a0-42dd-bf80-231a3f426c83|d17e65af-e407-466f-9b60-b55c43399513)"/gi,'""');
    },
    generateBundle(_,bundle){
      for(const file of Object.values(bundle)){
        if(file.type!=="chunk") continue;
        if([...privateIds].some(id=>file.code.toLowerCase().includes(id))||
          /[a-z0-9]+\.supabase\.co|alex@nexobrasil|positivafm@|interativafmgynaovivo@|data:image\/\w+;base64,[A-Za-z0-9+/]{100000}/i.test(file.code))
          throw Error("Review embedded data in "+file.fileName);
      }
    },
  },react()],
  build:{target:"chrome86",outDir:"dist",rollupOptions:{input:path.resolve(locutor?"locutor.html":"index.html")}},
});
