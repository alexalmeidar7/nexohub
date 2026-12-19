const ts=require("typescript"),fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {writeXmlIfChanged}=require("../desktop/local-xml-write.cjs");
function load(file,transform=s=>s,mocks={}){
  const js=ts.transpileModule(transform(fs.readFileSync(file,"utf8")),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
  const exports={};
  new Function("exports","require",js)(exports,key=>mocks[key]||require(key));
  return exports;
}
(async()=>{
  const {privateStationData}=load("vite-plugins/privateStationData.ts");
  const plugin=privateStationData(false,true);
  const slug=load("src/lib/desktopStationSlug.ts",s=>plugin.transform(s,"/src/lib/desktopStationSlug.ts"));
  const {CLIENT_ACCOUNTS}=load("src/lib/clientAuthAccounts.ts");
  const station=CLIENT_ACCOUNTS.find(x=>x.slug==="positivafm"&&!x.parentUserId);
  const {saveDesktopXml}=load("src/lib/desktopPromotionBanners.ts",undefined,{"./desktopStationSlug":slug,"./desktopLocalOnAir":load("src/lib/desktopLocalOnAir.ts")});
  assert.equal(await slug.desktopStationSlug("different",station.nome),"positivafm991");
  assert.equal(slug.xmlMirror(station.slug),undefined);
  for(const name of [station.slug,station.nome,"positivafm991"]){
    assert.equal(await slug.desktopStationSlug(station.id,name),"positivafm");
    assert.equal(slug.xmlMirror(station.slug),"positivafm991");
  }
  const root=fs.mkdtempSync(path.resolve("tmp/xml104-"));
  const target=(s,f)=>path.join(root,s,"xmls",f);
  const desktop={saveXml:async(s,f,xml)=>{
    const p=target(s,f);fs.mkdirSync(path.dirname(p),{recursive:true});
    return (await writeXmlIfChanged(p,xml)).path;
  }};
  for(const file of ["roteiro.xml","geral.xml","broadcast.xml"]){
    for(const edition of [1,2]){
      const xml='<feed><atualizado_em>2026-12-18T10:0'+edition+':00Z</atualizado_em><programa_logo>file:///D:/selos/'+edition+'.png</programa_logo></feed>';
      await saveDesktopXml(desktop,station.slug,file,xml);
      for(const s of ["positivafm","positivafm991"])assert.equal(fs.readFileSync(target(s,file),"utf8"),xml);
    }
  }
  console.log("PASS dual XML paths, two editions, unrelated owner isolated");
})().catch(e=>{console.error(e.message);process.exitCode=1});
