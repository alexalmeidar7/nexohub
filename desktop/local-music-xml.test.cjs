const {test}=require("node:test");
const assert=require("node:assert/strict");
const {mkdtemp,rm,readFile}=require("node:fs/promises");
const {join}=require("node:path");
const {tmpdir}=require("node:os");
const {renderLocalMusicXml,createLocalMusicXmlSink}=require("./local-music-xml.cjs");
const {validReplicaXml}=require("./xml-replica-policy.cjs");
test("local vMix XML matches reduced feed, escapes metadata and clears expired curiosity",()=>{
  const snapshot={cursor:"1",state:{playable:true,musica:"A & B",artista:"<Singer>",cover:"https://example.invalid/cover.png",curiosity:"Texto",curiosity_expires_ms:100}};
  const xml=renderLocalMusicXml(snapshot,99);
  assert.equal(validReplicaXml("musica.xml",xml),true);
  assert(xml.includes("<musica_atual>A &amp; B</musica_atual>"));
  assert(xml.includes("<artista_atual>&lt;Singer&gt;</artista_atual>"));
  assert(xml.includes("<info_music>Texto</info_music>"));
  assert(!xml.includes("https:"));
  assert(renderLocalMusicXml(snapshot,100).includes("<info_music></info_music>"));
  assert(renderLocalMusicXml({state:{playable:false,musica:"blocked",artista:"blocked"}}).includes("<musica_atual></musica_atual>"));
});
test("isolated XML sink is atomic, rejects old cursor and skips identical disk writes",async t=>{
  const directory=await mkdtemp(join(tmpdir(),"hm-local-music-xml-"));t.after(()=>rm(directory,{recursive:true,force:true}));
  const sink=createLocalMusicXmlSink(directory,"e".repeat(64));
  const a={cursor:"1",state:{playable:true,musica:"First",artista:"A"}};
  const b={cursor:"2",state:{playable:true,musica:"Second",artista:"B"}};
  assert.equal((await sink.publish(a)).changed,true);
  assert.equal((await sink.publish(b)).changed,true);
  assert.equal((await sink.publish(a)).changed,false);
  assert.equal((await sink.publish(b)).changed,false);
  assert((await readFile(sink.filename,"utf8")).includes("<musica_atual>Second</musica_atual>"));
});
