import {openReceivedPoint} from "./nexo-stream.mjs";
import {stagingRestoreConnection} from "./station-database-restore.mjs";
import {createHash,randomUUID} from "node:crypto";
import {isAbsolute,join,relative} from "node:path";
import {mkdir,realpath,open,lstat} from "node:fs/promises";
import {createReadStream} from "node:fs";
import postgres from "postgres";

const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const digest=b=>createHash("sha256").update(b).digest("hex");

async function materialize(root,files,get){
  const names=new Set();
  let bytes=0;
  for(const [name,size,hashes] of files){
    const parts=name.split("/");
    check(parts.every(p=>p&&!/[<>:"\\|?*\x00-\x1f]|[. ]$/.test(p)&&
      !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(p))&&!names.has(name.toLowerCase()),"invalid_media_name");
    names.add(name.toLowerCase());
    const file=join(root,...parts),parent=join(root,...parts.slice(0,-1));
    await mkdir(parent,{recursive:true,mode:0o700});
    check(relative(await realpath(parent),parent)==="","redirected_storage");
    const out=await open(file,"wx",0o600),written=createHash("sha256");
    try{
      for(const hash of hashes){
        const data=await get(hash);
        await out.writeFile(data);written.update(data);
      }
      await out.sync();
    }finally{await out.close()}
    check((await lstat(file)).size===size,"media_size");
    const read=createHash("sha256");
    for await(const block of createReadStream(file))read.update(block);
    check(read.digest("hex")===written.digest("hex"),"media_digest");
    bytes+=size;
  }
  return bytes;
}

// Only a new staging database with the matching versioned schema is eligible.
// A failed attempt never changes the live paths or grants authority.
export async function restoreReceivedPoint(options){
  const {tenant,staging,mediaParent,target}=options;
  const url=stagingRestoreConnection(staging);
  check(["B","C"].includes(target)&&isAbsolute(mediaParent)&&relative(await realpath(mediaParent),mediaParent)==="","invalid_target");
  const {head,model,get}=await openReceivedPoint(options);
  const tables=new Map(model.tables.records);
  check(tables.size===model.tables.records.length&&tables.get("tenants")?.length===1&&
    tables.get("housemix_local_authority")?.length===1,"invalid_source");
  const db=postgres(url.href,{max:1,connect_timeout:5});
  const media=join(mediaParent,"staging-"+randomUUID());
  try{
    return await db.begin("isolation level serializable",async tx=>{
      // Restored rows are the source station's history, already in its own journal.
      await tx`SELECT set_config('housemix.journal_suppress','on',true)`;
      const installed=await tx`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`;
      check(installed.length===tables.size&&installed.every(r=>tables.has(r.tablename)),"schema_mismatch");
      for(const {tablename:name} of installed){
        const table=tx("public."+name);
        await tx`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE NOWAIT`;
        check(!(await tx`SELECT 1 FROM ${table} LIMIT 1`).length,"staging_not_empty");
      }
      const edges=await tx`SELECT c.relname child,p.relname parent FROM pg_constraint k
        JOIN pg_class c ON c.oid=k.conrelid JOIN pg_class p ON p.oid=k.confrelid
        WHERE k.contype='f' AND c.relnamespace='public'::regnamespace AND c.oid<>p.oid`;
      const pending=new Set(tables.keys());
      let rows=0;
      while(pending.size){
        const name=[...pending].find(t=>!edges.some(e=>e.child===t&&pending.has(e.parent)));
        check(name,"cyclic_dependencies");
        const table=tx("public."+name),hashes=tables.get(name);
        for(const hash of hashes){
          const data=(await get(hash)).toString("utf8");
          const [row]=await tx`INSERT INTO ${table} AS restored OVERRIDING SYSTEM VALUE
            SELECT * FROM jsonb_populate_record(NULL::${table},${data}::text::jsonb)
            RETURNING to_jsonb(restored)::text AS payload`;
          check(digest(row.payload)===hash,"row_mismatch");
          rows++;
        }
        const [count]=await tx`SELECT count(*)::text AS n FROM ${table}`;
        check(Number(count.n)===hashes.length,"count_mismatch");
        pending.delete(name);
      }
      const [source]=await tx`SELECT a.epoch::text epoch FROM housemix_local_authority a JOIN tenants t ON t.id=a.tenant_id
        WHERE a.tenant_id=${tenant} AND a.plan='A' AND NOT a.frozen AND t.status='active'`;
      check(source&&source.epoch===model.tables.epoch,"invalid_authority");
      const [seq]=await tx`SELECT (coalesce(max(id),0)+1)::text AS next FROM local_audit_events`;
      check(/^[1-9][0-9]*$/.test(seq.next),"invalid_sequence");
      await tx.unsafe("ALTER TABLE public.local_audit_events ALTER COLUMN id RESTART WITH "+seq.next);
      await tx`UPDATE housemix_local_authority SET frozen=true,target_plan=${target} WHERE tenant_id=${tenant}`;
      await mkdir(media,{mode:0o700});
      const bytes=await materialize(media,model.files,get);
      await openReceivedPoint(options);
      return {tenant,cursor:head.cursor,digest:head.digest,rows,files:model.files.length,bytes,media,frozen:true,target};
    });
  }finally{await db.end()}
}
