// Emergency package, end to end with a real PostgreSQL (disposable test database) and fake data only:
// a fake cloud gives the snapshot once (as the generator does from a backup), the package is written,
// a wrong key is refused, then the copy and the switch run from the file with no request at all.
// Afterwards a local change lands in the journal (038); the copy itself does not.
import {cloudReader} from "../activation-cloud.mjs";
import {collectObjects,storageLinks} from "../activate-station.mjs";
import {writePackage,newPackageKey,readPackageIdentity} from "../emergency-package.mjs";
import {activateFromPackage} from "../emergency-activate.mjs";
import {randomUUID,randomBytes} from "node:crypto";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import postgres from "postgres";
import assert from "node:assert/strict";
const url=new URL(process.env.DATABASE_URL);
assert.equal(url.hostname,"127.0.0.1");assert.equal(url.pathname,"/housemix_test");
const db=postgres(url.href,{max:1,onnotice:()=>{}});
const realFetch=globalThis.fetch;const network=[];
globalThis.fetch=async u=>{network.push(String(u));throw Error("network")};
try{
  const owner=randomUUID(),station=randomUUID(),name="Radio Pacote Teste",origin="https://lab.supabase.co";
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==","base64");
  const selo=origin+"/storage/v1/object/public/empresa-assets/teste/selo.png",gone=origin+"/storage/v1/object/public/empresa-assets/teste/apagado.png";
  const program=(n,start,image)=>({id:randomUUID(),user_id:owner,nome:"Programa "+n,ativo:true,variavel:false,dias_semana:["Segunda"],selo:image,
    estudio:"FM",horario_inicio:start,horario_fim:start.replace(/^(\d\d)/,h=>String(+h+1).padStart(2,"0")),apresentadores_ids:[],created_at:"2026-01-01T00:00:00Z"});
  const data={housemix_station_primary:[{device_id:"00000000-0000-4000-8000-000000000001"}],empresa_config:[{id:station,user_id:owner,nome:name,ativo:true}],
    user_settings:[{user_id:owner,infomusic_excecoes:"",music_source_mode:"online",music_xml_url:""}],programas:[program(1,"08:00",selo),program(2,"10:00",gone)]};
  // As found at a real station: images written inside the records, a long text, 60 sponsors and a repeated play time.
  const heavy=Buffer.concat([png,randomBytes(120*1024)]),inline="data:image/png;base64,"+heavy.toString("base64"),longText="x".repeat(200*1024);
  const own=row=>({id:randomUUID(),user_id:owner,created_at:"2026-01-01T00:00:00Z",...row});
  data.logos_patrocinadores=Array.from({length:60},(_,i)=>own({nome:"Cliente "+i,ativo:true,excluido:false,logo_url:i?"":inline}));
  data.testemunhais=[own({citacao:"Oi",autor:"Autor",extra:{fundo:inline,html:`<img src="${inline}">`}})];
  const bia=own({nome:"Bia",ativo:true}),deleted=randomUUID();
  data.apresentadores=[bia];data.programas[0].apresentador_id=deleted;data.programas[0].apresentadores_ids=[deleted,bia.id];
  data.programas[1].apresentador_id=deleted;data.programas[1].apresentadores_ids=[deleted];
  data.teleprompters=[own({titulo:"TP",conteudo:longText})];
  data.musicas_tocadas=[1,1,2].map((n,i)=>own({artista:"Ana",musica:"Som "+i,playback_start_ms:Date.parse("2026-12-01T10:00:00Z")+n*1000}));
  // 1. The generator side: read once, collect the objects that exist, leave out the one that does not.
  const request=async u=>{
    u=new URL(String(u));
    if(u.pathname==="/auth/v1/user")return Response.json({id:owner,email:"titular@example.invalid",email_confirmed_at:"ok"});
    if(u.href===selo)return new Response(png,{headers:{"content-type":"image/png","content-length":String(png.length)}});
    if(u.pathname.startsWith("/storage/"))return new Response(null,{status:404});
    const rows=data[u.pathname.split("/").pop()]??[];
    return Response.json(rows,{headers:{"content-range":(rows.length?"0-"+(rows.length-1):"*")+"/"+rows.length}});
  };
  const reader=cloudReader({origin,apiKey:"sb_publishable_example",accessToken:"x",owner,deviceId:"00000000-0000-4000-8000-000000000001",request});
  const identity=await reader.identify(),snapshot=await reader.snapshot(identity);
  assert.deepEqual([...storageLinks(snapshot,{origin}).keys()].sort(),[gone,selo].sort());
  const skipped=[{url:gone,reason:"absent"}];
  const objects=await collectObjects(snapshot,{origin},()=>{},async()=>"x",request,new Set([gone]));
  const files=[{url:selo,bytes:png,type:"image/png"}];
  assert.equal(objects.manifest.length,1);
  const dir=await mkdtemp(join(tmpdir(),"hmd-pkg-")),file=join(dir,"radio.hmpkg"),key=newPackageKey();
  await writePackage(file,{key,snapshot,objects:files,skipped,identity:{owner,station,name,email:identity.email,origin,backupAt:"2026-12-21T19:11:21.000Z",counts:{programs:2}}});
  await assert.rejects(readPackageIdentity(file,newPackageKey()),/package-key/);
  assert.equal((await readPackageIdentity(file,key)).name,name);
  console.log("PASS package written; wrong key refused; identity readable with the right key");
  // 2. This computer: a fresh station database (as prepared by the Provisioner), no cloud at all.
  const [tenant]=await db`INSERT INTO tenants(slug,display_name,status) VALUES('radio-pacote',${name},'active') RETURNING id`;
  const deviceId=randomUUID();
  const input={owner,station,deviceId,label:"lab",deviceKey:randomBytes(32).toString("base64url"),action:"import",
    password:"senha-local-pacote",media:await mkdtemp(join(tmpdir(),"hmd-media-")),package:{path:file,key}};
  const journalBefore=(await db`SELECT count(*)::int AS n FROM housemix_local_change_journal`)[0].n;
  const copied=await activateFromPackage(db,input,()=>{});
  assert.equal(copied.deferredMedia,1,"the absent image keeps its link");
  assert.equal(copied.files,2,"the program image and the one written inside the records");
  await assert.rejects(activateFromPackage(db,{...input,package:{path:file,key:newPackageKey()}},()=>{}),/package-key/);
  const t=tenant.id;
  const journalAfterCopy=(await db`SELECT count(*)::int AS n FROM housemix_local_change_journal`)[0].n;
  assert.equal(journalAfterCopy,journalBefore,"the copy is not a local change");
  await activateFromPackage(db,{...input,action:"activate",fingerprint:copied.fingerprint},()=>{});
  const [counts]=await db`SELECT (SELECT count(*) FROM housemix_imported_program_sources WHERE tenant_id=${t})::int AS programs,
    (SELECT count(*) FROM housemix_local_authority WHERE tenant_id=${t} AND plan='A')::int AS authority,
    (SELECT count(*) FROM local_operator_accounts WHERE tenant_id=${t} AND email='titular@example.invalid')::int AS account`;
  assert.deepEqual(counts,{programs:2,authority:1,account:1});
  console.log("PASS copy and local mode from the package: 2 programs, 1 image, 1 absent kept as link, account created");
  const records=await db`SELECT domain,data FROM housemix_commercial_records WHERE tenant_id=${t}`,of=d=>records.filter(r=>r.domain===d).map(r=>r.data);
  const [{sha256}]=await db`SELECT sha256 FROM housemix_station_media WHERE tenant_id=${t} AND content=${heavy}`,ref="/__housemix_program_media/"+sha256;
  assert.equal(of("clients").length,60);assert.equal(of("clients").find(c=>c.nome==="Cliente 0").logo_url,ref);
  assert.deepEqual(of("citations")[0].extra,{fundo:ref,html:`<img src="${ref}">`});
  assert.equal(of("teleprompters")[0].conteudo.length,longText.length,"a long text is kept whole");
  assert.ok(!JSON.stringify(records).includes("data:image/"));
  const links=await db`SELECT data FROM housemix_local_programs WHERE tenant_id=${t} ORDER BY data->>'nome'`;
  assert.deepEqual(links.map(r=>[r.data.apresentador_id,r.data.apresentadores_ids]),[[deleted,[deleted,bia.id]],[deleted,[deleted]]],"a deleted presenter does not stop the copy");
  const [music]=await db`SELECT (SELECT count(*) FROM housemix_local_music_plays WHERE tenant_id=${t})::int AS plays,
    (SELECT count(*) FROM housemix_music_source_rows WHERE tenant_id=${t} AND kind='history')::int AS archived`;
  assert.deepEqual(music,{plays:2,archived:3},"the repeated play stays only in the archive");
  console.log("PASS heavy records: images moved to the local media, long text kept, repeated play did not stop the copy");
  // 3. A change made in local mode is journaled, without secrets or media bytes.
  const [row]=await db`SELECT id FROM housemix_local_programs WHERE tenant_id=${t} LIMIT 1`;
  assert.ok(row,"local program row");
  await db`UPDATE housemix_local_programs SET version=version+1,data=data||'{"nome":"Programa editado no modo local"}'::jsonb WHERE tenant_id=${t} AND id=${row.id}`;
  const entries=await db`SELECT table_name,operation,local_mode,tenant_id,new_row FROM housemix_local_change_journal ORDER BY id`;
  assert.ok(entries.some(e=>e.table_name==="housemix_local_programs"&&e.operation==="UPDATE"&&e.local_mode===true&&e.tenant_id===t));
  assert.ok(entries.length>=1);
  const all=JSON.stringify(entries);
  assert.ok(!all.includes("password_verifier")&&!all.includes("device_key_hash"));
  console.log(`PASS local change journaled (${entries.length} entries, local_mode=true, no secrets)`);
  assert.deepEqual(network,[],"no network request");
  console.log("PASS no network request during the whole run");
}finally{globalThis.fetch=realFetch;await db.end()}
