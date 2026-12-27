import {build, Platform, Arch} from "electron-builder";
import {createRequire} from "node:module";
import {readFileSync as read,writeFileSync as write,existsSync as exists,mkdirSync,cpSync,readdirSync} from "node:fs";
import {resolve,join} from "node:path";
import {extractFile,listPackage} from "@electron/asar";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const nsis=require("app-builder-lib/out/targets/nsis/nsisUtil.js");
const activation=process.argv.includes("--activation");
const candidate=process.argv.includes("--candidate105");
if(candidate)assert(activation);
// Optional overrides used by scripts/build-hmd-official.mjs (build from a clean commit).
const option=name=>{const i=process.argv.indexOf("--"+name);return i>0?process.argv[i+1]:undefined};
const runtimeSource=option("runtime")??(candidate?"tmp/central105":"tmp/hmd103");
const version=option("version")??(candidate?"1.0.105":activation?"1.0.104":"1.0.102");
assert(/^\d+\.\d+\.\d+$/.test(version),"version");
const root=option("root")?resolve(option("root")):resolve("tmp/hmd-official-"+version+(candidate?"-remote":""));
const dir=join(root,"nsis"),out=join(root,"release"),unpacked=join(root,"output","win-unpacked");
const json=p=>JSON.parse(read(p,"utf8"));
const pkg=json("package.json");
assert.equal(pkg.build.appId,"br.com.nexobrasil.housemix");
assert.equal(pkg.build.productName,"House Mix Desktop");
assert.equal(pkg.build.publish.repo,"nexohub");
const replace=(s,a,b)=>{assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b)};
// An update never touches arquivos_locais: the vMix keeps its XML files and images open there, so the folder cannot
// be moved while it is on air (Windows refuses, and the installation stopped with no message). The program files are
// replaced in place instead of running the previous uninstaller. Only a computer without House Mix takes the usual path.
const inPlace=[
  'Var /GLOBAL hmInPlace',
  'StrCpy $hmInPlace "0"',
  '${If} ${FileExists} "$INSTDIR.housemix-preserved\\*.*"',
  '${AndIfNot} ${FileExists} "$INSTDIR\\arquivos_locais\\*.*"',
  '  ; An older installation stopped half way: its folder goes back to its place.',
  '  CreateDirectory "$INSTDIR"',
  '  Rename "$INSTDIR.housemix-preserved" "$INSTDIR\\arquivos_locais"',
  '  ClearErrors',
  '${EndIf}',
  '${If} ${FileExists} "$INSTDIR\\arquivos_locais\\*.*"',
  '${OrIf} ${FileExists} "$INSTDIR\\${APP_EXECUTABLE_FILENAME}"',
  '  StrCpy $hmInPlace "1"',
  '  RMDir /r "$INSTDIR\\resources"',
  '  RMDir /r "$INSTDIR\\locales"',
  '  ClearErrors',
  '${EndIf}',
  '${If} $hmInPlace == "0"',
].join("\n")+"\n";
// Use a private NSIS template copy. The previous NSIS uninstaller removes the
// entire installation tree, including station media. Move it outside on the
// same volume after app shutdown, then put it back before extracting binaries.
const protect=String.raw`
IfFileExists "$INSTDIR.housemix-preserved\*.*" 0 +2
  Abort "House Mix: restore previous arquivos_locais before retrying."
IfFileExists "$INSTDIR\arquivos_locais\*.*" 0 +5
  ClearErrors
  Rename "$INSTDIR\arquivos_locais" "$INSTDIR.housemix-preserved"
  IfErrors 0 +2
    Abort "House Mix: unable to protect arquivos_locais."
`;
const restore=String.raw`
IfFileExists "$INSTDIR.housemix-preserved\*.*" 0 +6
  CreateDirectory "$INSTDIR"
  ClearErrors
  Rename "$INSTDIR.housemix-preserved" "$INSTDIR\arquivos_locais"
  IfErrors 0 +2
    Abort "House Mix: restore $INSTDIR.housemix-preserved before starting."
`;
const config=join(root,"official.json");
if(!process.argv.includes("--resume")){
  mkdirSync(root);
  cpSync(nsis.nsisTemplatesDir,dir,{recursive:true});
  const patch=(file,edits)=>{
    let s=read(join(dir,file),"utf8");
    for(const [a,b] of edits)s=replace(s,a,b);
    write(join(dir,file),s);
  };
  const old="!insertmacro uninstallOldVersion SHELL_CONTEXT\n!insertmacro handleUninstallResult SHELL_CONTEXT\n";
  patch("installSection.nsh",[[old,inPlace+old+"${EndIf}\n"]]);
  const remove="RMDir /r $INSTDIR";
  patch("uninstaller.nsh",[["# delete the installed files",protect+"# delete the installed files"],[remove,remove+restore],
    ["        Call un.restoreFiles","        Call un.restoreFiles"+restore]]);
  const gateway=join(root,"nexo-backup.mjs");
  await (await import("esbuild")).build({entryPoints:["infra/offline-first/api/scripts/run-authority-gateway.mjs"],
    bundle:true,platform:"node",format:"esm",target:"node22",outfile:gateway,
    banner:{js:"import {createRequire} from 'node:module';const require=createRequire(import.meta.url);"}});
  const cfg={...pkg.build,extends:null,extraMetadata:{version},directories:{output:join(root,"output")},
    files:["dist/**/*","!dist/{xml,storage,functions,avatars,locutores,logos,programas,promocoes,selos}/**/*",
      "!dist/*.xml","!dist/*.txt","!dist/.htaccess","desktop/*.cjs","!desktop/*.test.cjs","desktop/assets/*.ico","package.json"],
    extraResources:[...pkg.build.extraResources,{from:gateway,to:"runtime/tools/nexo-backup.mjs"},
      {from:"scripts/housemix-acervo.mjs",to:"runtime/tools/housemix-acervo.mjs"},
      {from:"infra/offline-first/api/scripts/sync-reserves.mjs",to:"runtime/tools/scripts/sync-reserves.mjs"},
      {from:"infra/offline-first/api/program-backup.mjs",to:"runtime/tools/program-backup.mjs"}]};
  if(activation){
    const tools=resolve(runtimeSource,"tools");
    for(const name of ["cloud.json","activation-cloud.cjs","activate-station.mjs"])assert(exists(join(tools,name)));
    for(const resource of cfg.extraResources){
      if(["runtime/local-api-host","runtime/provisioner","runtime/api"].includes(resource.to))
        resource.from=resolve(runtimeSource,resource.to);
    }
    cfg.extraResources.push({from:tools,to:"runtime/tools"});
    cfg.npmRebuild=false;
  }
  write(config,JSON.stringify(cfg));
  await build({targets:Platform.WINDOWS.createTarget("dir",Arch.x64),config,publish:"never"});
}
// A reinstall can invoke this same uninstaller inside the outer update.
// Its staging path must never collide with the outer preserved directory.
const uninstallPath=join(dir,"uninstaller.nsh"),utilPath=join(dir,"include/installUtil.nsh");
const uninstaller=read(uninstallPath,"utf8");
if(uninstaller.includes(".housemix-preserved"))
  write(uninstallPath,uninstaller.replaceAll(".housemix-preserved",".housemix-uninstall-preserved"));
const util=read(utilPath,"utf8");
if(!util.includes(".housemix-preserved"))
  write(utilPath,replace(util,"    SetErrorLevel 2",restore+"    SetErrorLevel 2"));
nsis.nsisTemplatesDir=dir;
if(process.argv.includes("--templates-only"))process.exit(0);
const resources=join(unpacked,"resources"),archive=join(resources,"app.asar");
const metadata=JSON.parse(extractFile(archive,"package.json"));
assert.equal(metadata.version,version);
assert.equal(metadata.name,pkg.name);
assert(!metadata.offlinePilot);
if(candidate){
  const paths=join("dist","xml-paths.json");
  assert(read(paths).equals(extractFile(archive,paths)));
  assert(JSON.parse(read(paths)).every(key=>/^[a-f0-9]{64}$/.test(key)));
}
const files=listPackage(archive).map(s=>s.replaceAll("\\","/"));
for(const f of ["electron-updater","ws"])assert(files.includes("/node_modules/"+f+"/package.json"),f);
assert(!files.some(p=>/^\/dist\/(xml|storage|functions|avatars|locutores|logos|programas|promocoes|selos)\//i.test(p)));
for(const name of readdirSync("desktop").filter(n=>n.endsWith(".cjs")&&!n.endsWith(".test.cjs"))){
  const f=join("desktop",name);
  assert(read(f).equals(extractFile(archive,f)),f);
}
for(const f of ["api/server.mjs","node/node.exe","provisioner/HouseMix.OfflineFirst.Provisioner.exe","local-api-host/HouseMix.OfflineFirst.Host.exe"]){
  assert(read((activation&&!f.startsWith("node/")?runtimeSource+"/runtime/":"desktop/runtime/")+f).equals(read(join(resources,"runtime",f))),f);
}
if(activation)for(const name of ["cloud.json","activation-cloud.cjs","activate-station.mjs"]){
  assert(read(runtimeSource+"/tools/"+name).equals(read(join(resources,"runtime/tools",name))));
}
assert(read(join(root,"nexo-backup.mjs")).equals(read(join(resources,"runtime/tools/nexo-backup.mjs"))));
// --dir does not run the NSIS afterPack hook that normally emits the feed.
const yaml=require("js-yaml"),expected={...pkg.build.publish,updaterCacheDirName:pkg.name+"-updater"};
const feedPath=join(resources,"app-update.yml");
if(!exists(feedPath))write(feedPath,yaml.dump(expected),{flag:"wx"});
assert.deepEqual(yaml.load(read(feedPath,"utf8")),expected);
const installerConfig=join(root,"release.json");
if(!exists(installerConfig))write(installerConfig,JSON.stringify({...json(config),directories:{output:out}}),{flag:"wx"});
if(!exists(join(out,"latest.yml")))await build({targets:Platform.WINDOWS.createTarget("nsis",Arch.x64),config:installerConfig,prepackaged:unpacked,publish:"never"});
const feed=read(join(resources,"app-update.yml"),"utf8");
for(const s of ["provider: github","owner: alexalmeidar7","repo: nexohub"])assert(feed.includes(s),s);
console.log("Official ASAR, runtime, feed checked");
const y=require("js-yaml").load(read(join(out,"latest.yml"),"utf8"));
assert.equal(y.version,version);
assert.equal(y.path,"House-Mix-Desktop-"+version+"-Setup.exe");
const binary=read(join(out,y.path));
assert.equal(y.files[0].size,binary.length);
assert.equal(createHash("sha512").update(binary).digest("base64"),y.sha512);
assert.equal(y.sha512,y.files[0].sha512);
console.log("Validated",version,binary.length,createHash("sha256").update(binary).digest("hex"));
