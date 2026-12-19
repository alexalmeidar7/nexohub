import {createHash} from 'node:crypto';
import {opendir,readFile,lstat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {join} from 'node:path';

// ETag is only a compatibility hint for single-part objects. Never infer
// ownership or automatically remap a storage path from a content match.
const exportData=JSON.parse(await readFile('src/data/supabase_local_db.json','utf8'));
const local=new Map();
const stats={files:0,bytes:0,unreadLinks:0,empty:0,folders:0,objects:0,unverifiable:0,
  sizeAndTagMatches:0,missing:0,ambiguous:0,duplicateIds:0};
const ledger=[];
async function index(path){
  for await(const entry of await opendir(path)){
    const file=join(path,entry.name);
    if(entry.isDirectory())await index(file);
    else if(entry.isFile()){
      const before=await lstat(file);
      const tag=createHash('md5'),digest=createHash('sha256');
      for await(const block of createReadStream(file)){tag.update(block);digest.update(block);}
      const after=await lstat(file);
      if(before.mtimeMs!==after.mtimeMs||before.size!==after.size)throw Error('unstable_source');
      const key=before.size+'-'+tag.digest('hex'),sha=digest.digest('hex');
      if(!local.has(key))local.set(key,new Set());
      local.get(key).add(sha);
      ledger.push(sha);
      stats.files++;
      stats.bytes+=before.size;
      if(!before.size)stats.empty++;
    }else stats.unreadLinks++;
  }
}
await index('public');
await index('src/assets');
const seen=new Set();
for(const bucket of Object.values(exportData.storage))for(const rows of Object.values(bucket)){
  for(const row of rows){
    if(!row.id&&!row.metadata){stats.folders++;continue;}
    stats.objects++;
    if(row.id&&seen.has(row.id))stats.duplicateIds++;
    if(row.id)seen.add(row.id);
    const tag=String(row.metadata?.eTag).replace(/^"|"$/g,'').toLowerCase();
    const size=row.metadata?.size;
    if(!/^[a-f0-9]{32}$/.test(tag)||!Number.isSafeInteger(size)){stats.unverifiable++;continue;}
    const matches=local.get(size+'-'+tag);
    if(!matches)stats.missing++;
    else if(matches.size!==1)stats.ambiguous++;
    else stats.sizeAndTagMatches++;
  }
}
const counts=new Map();
for(const sha of ledger)counts.set(sha,(counts.get(sha)??0)+1);
console.log(JSON.stringify({...stats,distinctSha256:counts.size,duplicateFiles:ledger.length-counts.size,
  duplicateGroups:[...counts.values()].filter(n=>n>1).length,
  contentSetSha256:createHash('sha256').update(ledger.sort().join('\n')).digest('hex')}));
if(stats.unverifiable||stats.missing||stats.ambiguous||stats.duplicateIds||stats.unreadLinks||stats.folders)process.exitCode=2;
