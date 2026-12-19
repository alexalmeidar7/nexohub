import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes,randomUUID} from "node:crypto";
import {deliver,distribute} from "../../admin/deliver.mjs";
import {localAdmin} from "../access-vault.mjs";
import {genesis} from "../central-access.mjs";

test("recupera o destino desconectado sem bloquear outros clientes nem sobrescrever divergências",async()=>{
  const directory=await mkdtemp(join(tmpdir(),"delivery-")),destination=join(directory,"reserve");
  const admin={account:"alex@nexobrasil.net",secret:randomBytes(32).toString("hex"),file:join(directory,"admin.enc"),directory};
  await localAdmin({...admin,action:"initialize"});
  const tenants=[randomUUID(),randomUUID()];
  const stations=tenants.map(tenant=>({tenant,directory,destination}));
  const license={kind:"license",modules:["music"],enabled:true,until:null};
  const issue=(tenant,revision,previous)=>localAdmin({...admin,tenant,action:"issue",revision,previous,change:license});
  const first=await issue(tenants[0],1,genesis);
  await issue(tenants[1],1,genesis);
  await assert.rejects(deliver(stations[0]));
  await mkdir(destination);
  const cursor=await deliver(stations[0]);
  assert.equal(cursor.digest,first.digest);
  assert.equal((await deliver(stations[0],cursor)).copied,0);
  await issue(tenants[0],2,first.digest);
  assert.equal((await deliver(stations[0],cursor)).copied,1);
  const target=join(destination,tenants[1]);
  await mkdir(target);
  await writeFile(join(target,"1.json"),"conflict",{flag:"wx"});
  await assert.rejects(deliver(stations[1]),/conflict/);
  assert.equal(await readFile(join(target,"1.json"),"utf8"),"conflict");
  const observations=new Map();
  const stop=distribute(stations,(id,state)=>observations.set(id,state));
  try{
    for(let n=0;n<100&&observations.size<2;n++)await new Promise(r=>setTimeout(r,50));
    assert.equal(observations.get(tenants[0]).cursor,2);
    assert.equal(observations.get(tenants[1]).state,"pending");
  }finally{stop()}
});
