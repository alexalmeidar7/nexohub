const assert=require("node:assert/strict");
const {test}=require("node:test");
const path=require("node:path");
const fs=require("node:fs/promises");
const os=require("node:os");
const {publishStudioFeed,startStudioFeeds,feeds,BLANK_LOGO_URL}=require("./studio-feed-publisher.cjs");
const {writeXmlIfChanged}=require("./local-xml-write.cjs");

test("every studio feed materializes images on disk before replacing the vMix files",async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"housemix-studio-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const hash="d".repeat(64);
  const asset=path.join(dir,"Imagem do estúdio & logo.png");
  let writes=0,reads=0;
  for(const feed of feeds){
    const reference="/v1/programs/media/"+hash+(feed.kind==="studio-images"?".png":"");
    const source=timestamp=>"<"+feed.root+"><atualizado_em>"+timestamp+"</atualizado_em>"+
      "<url>"+reference+"</url><background_url>"+reference+"</background_url></"+feed.root+">";
    const options={
      active:()=>true,
      fetchXml:async()=>source("1"),
      materialize:async requested=>{
        assert.equal(requested,hash);
        reads++;
        await fs.writeFile(asset,"test asset");
        return asset;
      },
      persist:async(filename,xml)=>{
        await fs.access(asset);
        writes++;
        return writeXmlIfChanged(path.join(dir,filename),xml);
      },
    };
    const previous=await publishStudioFeed(feed,options);
    assert.match(previous,/<url>file:\/\/.+Imagem%20do%20est%C3%BAdio%20&amp;%20logo\.png<\/url>/);
    assert.equal(await fs.readFile(path.join(dir,feed.filename),"utf8"),previous);
    const before=writes;
    await publishStudioFeed(feed,{...options,previous,fetchXml:async()=>source("2")});
    // The session ended: nothing is written. A photo that cannot be read empties only its field.
    await assert.rejects(publishStudioFeed(feed,{...options,materialize:async()=>{throw Error("invalid_local_session");}}),/session/);
    let broken="";await publishStudioFeed(feed,{...options,persist:async(_name,xml)=>{broken=xml;},materialize:async()=>{throw Error("invalid_local_studio_artwork");}});
    assert.match(broken,/<url><\/url>/);
    await publishStudioFeed(feed,{...options,active:()=>false});
    assert.equal(writes,before);
    assert.equal(await fs.readFile(path.join(dir,feed.filename),"utf8"),previous);
  }
  assert.equal(feeds.length,9);
  assert.equal(writes,feeds.length);
  assert.equal(reads,2*feeds.length);
});

test("the blank sponsor image becomes a local transparent PNG instead of a cloud address",async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"housemix-blank-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const feed=feeds.find(item=>item.kind==="logos");
  assert.deepEqual({filename:feed.filename,root:feed.root},{filename:"logos.xml",root:"estudio"});
  const blankFile=path.join(dir,"transparente.png");
  let blanks=0,written="";
  const xml=await publishStudioFeed(feed,{
    active:()=>true,
    fetchXml:async()=>"<estudio><logo><nome></nome><logo_url>"+BLANK_LOGO_URL+"</logo_url></logo></estudio>",
    materialize:async()=>{throw Error("no media expected");},
    blank:async()=>{blanks++;await fs.writeFile(blankFile,"png");return blankFile;},
    persist:async(_filename,value)=>{written=value;return true;},
  });
  assert.equal(blanks,1);
  assert.ok(!xml.includes(BLANK_LOGO_URL));
  assert.match(xml,/<logo_url>file:\/\/.+transparente\.png<\/logo_url>/);
  assert.equal(written,xml);
});

test("refresh(true) writes every feed again, even unchanged, so new station folders get the files",async()=>{
  const persisted=[];
  const xmlFor=kind=>{const feed=feeds.find(f=>f.kind===kind);return "<"+feed.root+"><a>1</a></"+feed.root+">";};
  let active=true;
  const publisher=startStudioFeeds({active:()=>active,fetchXml:async kind=>xmlFor(kind),materialize:async()=>{throw Error("none");},
    exists:async()=>true,persist:async filename=>{persisted.push(filename);}});
  const settle=()=>new Promise(r=>setTimeout(r,50));
  await settle();
  assert.equal(persisted.length,feeds.length);
  publisher.refresh();await settle();
  assert.equal(persisted.length,feeds.length);
  publisher.refresh(true);await settle();
  assert.equal(persisted.length,2*feeds.length);
  active=false;publisher.stop();
});
