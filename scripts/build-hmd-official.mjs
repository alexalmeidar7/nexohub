// Official House Mix Desktop build from a clean git commit.
//
//   node scripts/build-hmd-official.mjs --version 1.0.107 --out D:/hmd-build --third-party D:/hmd-third-party
//
// --third-party holds the binaries that are not in git (node/, ndi-bridge/, postgres/).
// Every file is checked against scripts/hmd-third-party.sha256 before use.
// Nothing is published: the output is a local folder with the installer and a payload manifest.
import {execFileSync} from "node:child_process";
import {readFileSync as read,writeFileSync as write,existsSync as exists,mkdirSync,cpSync,rmSync,readdirSync,lstatSync} from "node:fs";
import {resolve,join,relative,dirname} from "node:path";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";

const option=name=>{const i=process.argv.indexOf("--"+name);return i>0?process.argv[i+1]:undefined};
const version=option("version"),outOption=option("out"),thirdParty=option("third-party");
assert(/^\d+\.\d+\.\d+$/.test(version??""),"--version X.Y.Z");
assert(outOption&&thirdParty,"--out DIR --third-party DIR");
const out=resolve(outOption),vendor=resolve(thirdParty);
assert(!exists(out),"--out must not exist: "+out);

const run=(cmd,args)=>execFileSync(cmd,args,{stdio:"inherit"});
const git=(...args)=>execFileSync("git",args,{encoding:"utf8"}).trim();
const sha256=buf=>createHash("sha256").update(buf).digest("hex");
const walk=d=>readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(d,e.name)):[join(d,e.name)]);
const rel=(base,f)=>relative(base,f).replaceAll("\\","/");

// 1. A clean tree: the installer must be traceable to exactly one commit.
assert.equal(git("status","--porcelain"),"","working tree must be clean");
const commit=git("rev-parse","HEAD");
// core.autocrlf=true rewrites LF files as CRLF on checkout; raw-copied files (desktop/*.cjs, schema, API) would then
// differ from the commit. Refuse any file stored as LF in git but present with CRLF in this checkout.
const crlf=git("ls-files","--eol").split("\n").filter(l=>/^i\/lf\s+w\/(crlf|mixed)/.test(l)).map(l=>l.split("\t").pop());
assert.equal(crlf.length,0,"checkout with CRLF in LF files (use git -c core.autocrlf=false): "+crlf.slice(0,5).join(", "));
// electron-builder resolves the app's dependencies from node_modules: a link to another checkout
// silently drops transitive modules (for example builder-util-runtime for electron-updater).
assert(exists("node_modules")&&!lstatSync("node_modules").isSymbolicLink(),"run npm ci in this checkout first (node_modules must not be a link)");

// 2. Third-party binaries, pinned by hash.
const pins=read("scripts/hmd-third-party.sha256","utf8").trim().split("\n").map(l=>[l.slice(0,64),l.slice(66).trim()]);
for(const [hash,path] of pins)assert.equal(sha256(read(join(vendor,path))),hash,"third-party mismatch: "+path);
const runtime=resolve("desktop/runtime");
for(const top of ["node","ndi-bridge","postgres"])rmSync(join(runtime,top),{recursive:true,force:true});
for(const [,path] of pins){
  mkdirSync(dirname(join(runtime,path)),{recursive:true});
  cpSync(join(vendor,path),join(runtime,path));
}
// The packager copies these folders whole (postgres is filtered); nothing outside the pin list may ride along.
const pinned=new Set(pins.map(([,p])=>p));
for(const top of ["node","ndi-bridge"])for(const f of walk(join(runtime,top)))assert(pinned.has(rel(runtime,f)),"unpinned file: "+f);

// 2b. The official Cloudflare program (House Mix Online), checked against the fingerprint GitHub publishes for that file.
const tunnel=join(runtime,"tunnel"),tunnelExe=join(tunnel,"housemix-tunel.exe");
rmSync(tunnel,{recursive:true,force:true});mkdirSync(tunnel,{recursive:true});
{
  let last;
  for(let turn=1;turn<=4&&!exists(tunnelExe);turn++)try{
    const ask=async(url,ms)=>{const r=await fetch(url,{headers:{"user-agent":"housemix-build"},signal:AbortSignal.timeout(ms)});assert(r.ok,"HTTP "+r.status);return r;};
    const release=await (await ask("https://api.github.com/repos/cloudflare/cloudflared/releases/latest",30_000)).json();
    const asset=release.assets.find(a=>a.name==="cloudflared-windows-amd64.exe");
    assert(/^sha256:[0-9a-f]{64}$/.test(asset?.digest??"")&&asset.browser_download_url.startsWith("https://github.com/cloudflare/cloudflared/"),"cloudflared release");
    const bytes=Buffer.from(await (await ask(asset.browser_download_url,600_000)).arrayBuffer());
    assert.equal(sha256(bytes),asset.digest.slice(7),"cloudflared fingerprint");
    write(tunnelExe,bytes);console.log("Cloudflare tunnel",release.tag_name,bytes.length);
  }catch(error){last=error;console.log("Tunnel program, try "+turn+": "+error.message);await new Promise(done=>setTimeout(done,5000*turn));}
  assert(exists(tunnelExe),"could not download the Cloudflare program: "+last?.message);
}

// 2c. The programs of the video editor: yt-dlp (reads the YouTube) and FFmpeg (cuts and converts), from their official
// releases on GitHub, checked against the fingerprint GitHub publishes for each file.
const video=join(runtime,"video");
rmSync(video,{recursive:true,force:true});mkdirSync(video,{recursive:true});
{
  const ask=async(url,ms)=>{const r=await fetch(url,{headers:{"user-agent":"housemix-build"},signal:AbortSignal.timeout(ms)});assert(r.ok,"HTTP "+r.status);return r;};
  const official=async(repo,name)=>{let last;
    for(let turn=1;turn<=4;turn++)try{
      const release=await (await ask(`https://api.github.com/repos/${repo}/releases/latest`,30_000)).json(),asset=release.assets.find(a=>name.test(a.name));
      assert(/^sha256:[0-9a-f]{64}$/.test(asset?.digest??"")&&asset.browser_download_url.startsWith(`https://github.com/${repo}/`),repo+" release");
      const bytes=Buffer.from(await (await ask(asset.browser_download_url,1_200_000)).arrayBuffer());
      assert.equal(sha256(bytes),asset.digest.slice(7),repo+" fingerprint");
      console.log("Video program",asset.name,release.tag_name,bytes.length);return bytes;
    }catch(error){last=error;console.log(repo+", try "+turn+": "+error.message);await new Promise(done=>setTimeout(done,5000*turn));}
    throw new Error("could not download "+repo+": "+last?.message);};
  write(join(video,"yt-dlp.exe"),await official("yt-dlp/yt-dlp",/^yt-dlp\.exe$/));
  const zip=join(video,"ffmpeg.zip"),open=join(video,"ffmpeg");
  // The version with shared libraries: the two programs use the same files, half the size of the other one.
  const shared=/^ffmpeg-n[\d.]+-latest-win64-gpl-shared-[\d.]+\.zip$/,single=/^ffmpeg-(?:n[\d.]+|master)-latest-win64-gpl(?:-[\d.]+)?\.zip$/;
  write(zip,await official("BtbN/FFmpeg-Builds",shared).catch(error=>{console.log(error.message);return official("BtbN/FFmpeg-Builds",single);}));mkdirSync(open);
  run("powershell",["-NoProfile","-Command",`$ProgressPreference='SilentlyContinue';Expand-Archive -LiteralPath '${zip}' -DestinationPath '${open}' -Force`]);
  const files=walk(open);
  for(const f of files)if(/bin[\\/](?:ffmpeg\.exe|ffprobe\.exe|[\w.-]+\.dll)$/.test(f))cpSync(f,join(video,f.split(/[\\/]/).pop()));
  for(const name of ["ffmpeg.exe","ffprobe.exe"])assert(exists(join(video,name)),"missing in the FFmpeg package: "+name);
  const license=files.find(f=>/LICENSE(?:\.txt)?$/.test(f));if(license)cpSync(license,join(video,"FFMPEG-LICENSE.txt"));
  rmSync(open,{recursive:true,force:true});rmSync(zip);
  // Both really run in this Windows before going into the installer.
  assert(/^\d{4}\.\d{2}\.\d{2}/.test(execFileSync(join(video,"yt-dlp.exe"),["--version"],{encoding:"utf8",timeout:120_000})),"yt-dlp does not run");
  assert(/libx264/.test(execFileSync(join(video,"ffmpeg.exe"),["-hide_banner","-encoders"],{encoding:"utf8",timeout:120_000})),"FFmpeg without H.264");
}

// 3. Web bundle in the official mode (catalogue removed, privacy check in vite-plugins/privateStationData.ts).
rmSync("dist",{recursive:true,force:true});
run(process.execPath,["node_modules/vite/bin/vite.js","build","--mode","hmd-r5","--base=/"]);
write("dist/build-info.json",JSON.stringify({product:"House Mix Desktop",version,commit},null,2)+"\n");

// 4. Local runtime: Node API, activation tools and .NET services, all from this commit.
mkdirSync(out,{recursive:true});
const rt=join(out,"runtime-src");
run(process.execPath,["scripts/build-hmd-activation.mjs","--root",rt]);
for(const [project,to] of [["HouseMix.OfflineFirst.Host","local-api-host"],["HouseMix.OfflineFirst.Provisioner","provisioner"]]){
  run("dotnet",["publish",`infra/offline-first/desktop-client/${project}/${project}.csproj`,"--configuration","Release",
    "--runtime","win-x64","--self-contained","true","-p:PublishSingleFile=true","-p:Deterministic=true",
    "-p:ContinuousIntegrationBuild=true","-o",join(rt,"runtime",to)]);
}

// 5. Package (dir + NSIS with the templates that protect arquivos_locais).
const pkgRoot=join(out,"package");
run(process.execPath,["scripts/package-hmd-official-r5.mjs","--activation","--version",version,"--root",pkgRoot,"--runtime",rt]);
const unpacked=join(pkgRoot,"output","win-unpacked"),release=join(pkgRoot,"release");

// 6a. Every production dependency (and its own dependencies) must be inside the app.asar.
const {listPackage}=await import("@electron/asar");
const asarFiles=new Set(listPackage(join(unpacked,"resources","app.asar")).map(p=>p.replaceAll("\\","/")));
const unpackedDir=join(unpacked,"resources","app.asar.unpacked");
const packaged=[...asarFiles,...(exists(unpackedDir)?walk(unpackedDir).map(f=>"/"+rel(unpackedDir,f)):[])];
const hasModule=name=>packaged.some(p=>p.endsWith("/node_modules/"+name+"/package.json"));
const seen=new Set(),queue=Object.keys(JSON.parse(read("package.json","utf8")).dependencies??{});
while(queue.length){
  const name=queue.shift();
  if(seen.has(name)||!exists(join("node_modules",name,"package.json")))continue;
  seen.add(name);
  assert(hasModule(name),"dependency missing from app.asar: "+name);
  const meta=JSON.parse(read(join("node_modules",name,"package.json"),"utf8"));
  queue.push(...Object.keys(meta.dependencies??{}),...Object.keys(meta.optionalDependencies??{}));
}

// 6. No client list in the installer: scan the unpacked web bundle for catalogue e-mails and UUIDs.
const {extractAll}=await import("@electron/asar");
const asarDir=join(out,"asar-check");
extractAll(join(unpacked,"resources","app.asar"),asarDir);
const catalogue=read("src/lib/clientAuthAccounts.ts","utf8").toLowerCase();
const privateValues=[...new Set([
  ...catalogue.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g)??[],
  ...catalogue.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g)??[],
])];
assert(privateValues.length>0,"catalogue values not found");
for(const f of walk(join(asarDir,"dist"))){
  const text=read(f,"latin1").toLowerCase();
  for(const v of privateValues)assert(!text.includes(v),"catalogue value in "+rel(asarDir,f));
}
rmSync(asarDir,{recursive:true,force:true});

// 7. Payload manifest: compare two builds of the same commit with it (the NSIS exe itself carries timestamps).
const manifest=walk(unpacked).map(f=>sha256(read(f))+"  "+rel(unpacked,f)).sort((a,b)=>a.slice(66)<b.slice(66)?-1:1);
write(join(out,"payload.sha256"),manifest.join("\n")+"\n");
const setup=`House-Mix-Desktop-${version}-Setup.exe`;
const info={product:"House Mix Desktop",version,commit,installer:join(release,setup),
  installerSha256:sha256(read(join(release,setup))),payloadFiles:manifest.length,
  payloadSha256:sha256(manifest.join("\n")),catalogueValuesChecked:privateValues.length};
write(join(out,"build-info.json"),JSON.stringify(info,null,2)+"\n");
console.log(JSON.stringify({...info,installer:rel(out,info.installer)},null,2));
