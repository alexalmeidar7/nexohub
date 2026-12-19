import {build,Platform,Arch} from "electron-builder";
import {cpSync,existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
import {resolve,join,relative} from "node:path";
import {createHash} from "node:crypto";
import {listPackage,extractFile,statFile} from "@electron/asar";
import {execFileSync} from "node:child_process";

const root=resolve(process.argv[2]);
if(!/^tmp[\\/]housemix-bloco2-[a-f0-9]{32}$/.test(relative(process.cwd(),root)))throw Error("Unexpected package path");
const pkg=JSON.parse(readFileSync("package.json"));
pkg.version="1.0.3-r5";
const gateway=join(root,"nexo-backup.mjs");
await (await import("esbuild")).build({entryPoints:["infra/offline-first/api/scripts/run-authority-gateway.mjs"],
  bundle:true,platform:"node",format:"esm",target:"node22",outfile:gateway,
  banner:{js:"import {createRequire} from 'node:module';const require=createRequire(import.meta.url);"}});
execFileSync(process.execPath,["--check",gateway]);
const electronVersion=JSON.parse(readFileSync("node_modules/electron/package.json")).version;
const locutorFiles=new Set(["locutor-main","locutor-preload","locutor-local-session","runtime","workstation-pairing",
  "local-program-api","local-program-tls","local-journal-replica","lan-discovery"].map(name=>name+".cjs"));
const digest=data=>createHash("sha256").update(data).digest("hex");
for(const target of ["desktop","locutor"]){
  const locutor=target==="locutor";
  // Freeze the installer inputs. The live working tree and frontend dependencies
  // must not be traversed during native archive creation.
  const app=join(root,target+"-payload");
  const output=join(root,target);
  const config=join(root,target+".json");
  const unpacked=join(output,"win-unpacked");
  const archive=join(unpacked,"resources","app.asar");
  if(existsSync(archive)||existsSync(app))throw Error("R5 requires a fresh build directory");
  {
  execFileSync(process.execPath,["scripts/build-housemix-pilot.mjs",target],{stdio:"inherit"});
  mkdirSync(app);
  const native=join(app,"desktop");
  mkdirSync(native);
  cpSync("dist",join(app,"dist"),{recursive:true});
  for(const name of readdirSync("desktop")){
    if(!name.endsWith(".cjs")||name.endsWith(".test.cjs")||locutor&&!locutorFiles.has(name))continue;
    cpSync(join("desktop",name),join(native,name));
  }
  cpSync("node_modules/ws",join(app,"node_modules/ws"),{recursive:true,dereference:true});
  const icon=locutor?"desktop/assets/locutor.ico":"desktop/assets/house-mix.ico";
  cpSync(icon,join(app,icon));
  const productName=locutor?"House Mix Locutor Homologacao":"House Mix Desktop Homologacao";
  const metadata={name:locutor?"housemix-locutor-homologacao":"housemix-desktop-homologacao",productName,
    offlinePilot:true,version:pkg.version,main:locutor?"desktop/locutor-main.cjs":"desktop/main.cjs",
    description:productName,author:"Nexo",private:true,
    dependencies:{ws:JSON.parse(readFileSync("node_modules/ws/package.json")).version}};
  writeFileSync(join(app,"package.json"),JSON.stringify(metadata));
  writeFileSync(config,JSON.stringify({extends:null,electronVersion,appId:"br.com.nexobrasil.housemix."+(locutor?"locutor.":"")+"homologacao",
    productName,directories:{app,output},npmRebuild:false,files:["dist/**/*","desktop/**/*","package.json"],
    extraResources:locutor?[]:[...pkg.build.extraResources,
      {from:gateway,to:"runtime/tools/nexo-backup.mjs"},
      {from:"scripts/housemix-acervo.mjs",to:"runtime/tools/housemix-acervo.mjs"},
      {from:"infra/offline-first/api/scripts/sync-reserves.mjs",to:"runtime/tools/scripts/sync-reserves.mjs"},
      {from:"infra/offline-first/api/program-backup.mjs",to:"runtime/tools/program-backup.mjs"}],
    win:{icon,artifactName:"House-Mix-"+(locutor?"Locutor":"Desktop")+"-Homologacao-"+pkg.version+"-Setup.${ext}"},
    nsis:{oneClick:false,perMachine:false,createDesktopShortcut:false,createStartMenuShortcut:false,
      include:locutor?"desktop/locutor-installer.nsh":"desktop/homologation-installer.nsh"},
    compression:"store",publish:null}),{flag:"wx"});
  await build({targets:Platform.WINDOWS.createTarget("dir",Arch.x64),config,publish:"never"});
  }
  const metadata=JSON.parse(readFileSync(join(app,"package.json")));
  for(const raw of listPackage(archive)){
    const name=raw.replace(/^[/\\]/,"");
    const entry=statFile(archive,name);
    if(entry.files)continue;
    const actual=digest(extractFile(archive,name));
    if(actual!==entry.integrity?.hash||!name.endsWith("package.json")&&actual!==digest(readFileSync(join(app,name))))
      throw Error("Invalid archive member "+name);
  }
  const stored=JSON.parse(extractFile(archive,"package.json"));
  if(stored.version!==pkg.version||stored.offlinePilot!==true||stored.name!==metadata.name||stored.main!==metadata.main)throw Error("Invalid pilot identity");
  if(!locutor)for(const [source,rel] of [[gateway,"nexo-backup.mjs"],["scripts/housemix-acervo.mjs","housemix-acervo.mjs"],
    ["infra/offline-first/api/scripts/sync-reserves.mjs","scripts/sync-reserves.mjs"],
    ["infra/offline-first/api/program-backup.mjs","program-backup.mjs"]]){
    if(digest(readFileSync(source))!==digest(readFileSync(join(unpacked,"resources/runtime/tools",rel))))throw Error("R5 runtime mismatch");
  }
  if(!locutor&&digest(readFileSync("desktop/runtime/api/server.mjs"))!==digest(readFileSync(join(unpacked,"resources/runtime/api/server.mjs"))))
    throw Error("Local API mismatch");
  execFileSync(process.execPath,[locutor?"scripts/verify-locutor-package.cjs":"scripts/verify-housemix-homologation.mjs",archive],{stdio:"inherit"});
  await build({targets:Platform.WINDOWS.createTarget("nsis",Arch.x64),config,prepackaged:unpacked,publish:"never"});
}
