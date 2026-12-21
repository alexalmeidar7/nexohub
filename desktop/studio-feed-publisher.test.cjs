const assert=require("node:assert/strict");
const {test}=require("node:test");
const path=require("node:path");
const fs=require("node:fs/promises");
const os=require("node:os");
const {publishStudioFeed,feeds}=require("./studio-feed-publisher.cjs");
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
    await assert.rejects(publishStudioFeed(feed,{...options,materialize:async()=>{throw Error("media missing");}}),/media missing/);
    await publishStudioFeed(feed,{...options,active:()=>false});
    assert.equal(writes,before);
    assert.equal(await fs.readFile(path.join(dir,feed.filename),"utf8"),previous);
  }
  assert.equal(feeds.length,8);
  assert.equal(writes,feeds.length);
  assert.equal(reads,2*feeds.length);
});
