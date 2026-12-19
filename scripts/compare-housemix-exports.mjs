import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";

// Read-only cross-check. Never infer ownership from record order or station names.
const [source,target]=process.argv.slice(2).map(file=>JSON.parse(readFileSync(file,"utf8").replace(/^\uFEFF/,"")));
if(!source?.tables||!target?.tables)throw Error("Two local exports required");
function canonical(value){
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
  return value;
}
const hash=value=>createHash("sha256").update(JSON.stringify(canonical(value))??"undefined").digest("hex");
const counts=rows=>{
  const ids=new Set();
  const result={rows:rows.length,noId:0,duplicates:0,noUserId:0};
  for(const row of rows){
    if(!row.id)result.noId++;
    else if(ids.has(row.id))result.duplicates++;
    else ids.add(row.id);
    if(!row.user_id)result.noUserId++;
  }
  return result;
};
const tables={};
for(const name of new Set([...Object.keys(source.tables),...Object.keys(target.tables)])){
  const a=source.tables[name],b=target.tables[name];
  if(!Array.isArray(a??[])||!Array.isArray(b??[]))throw Error("Invalid table shape");
  const delta=new Map();
  for(const [rows,sign] of [[a??[],1],[b??[],-1]])for(const row of rows){
    const key=hash(row);
    delta.set(key,(delta.get(key)??0)+sign);
  }
  const differences=[...delta.values()];
  tables[name]={source:counts(a??[]),target:counts(b??[]),bothPresent:!!a&&!!b,
    onlySource:differences.reduce((n,x)=>n+Math.max(0,x),0),onlyTarget:differences.reduce((n,x)=>n-Math.min(0,x),0)};
}
function links(db){
  const presenters=new Map((db.tables.apresentadores??[]).map(row=>[row.id,row]));
  const result={references:0,missing:0,crossOwner:0,unknownOwner:0};
  for(const row of db.tables.programas??[]){
    const ids=new Set([row.apresentador_id,...(row.apresentadores_ids??[])].filter(Boolean));
    for(const id of ids){
      result.references++;
      const target=presenters.get(id);
      if(!target)result.missing++;
      else if(!target.user_id||!row.user_id)result.unknownOwner++;
      else if(target.user_id!==row.user_id)result.crossOwner++;
    }
  }
  return result;
}
const identities=db=>db.stations.map(({userId,name,slug})=>hash([userId,name,slug])).sort();
const nested=db=>db.stations.flatMap(station=>Object.entries(station.tables??{}).map(([table,rows])=>{
  const known=new Set((db.tables[table]??[]).filter(row=>row.user_id===station.userId).map(hash));
  return {table,rows:rows.length,unconfirmed:rows.filter(row=>!known.has(hash(row))).length};
}));
console.log(JSON.stringify({dates:[source.exportedAt,target.exportedAt],sameExportTime:source.exportedAt===target.exportedAt,
  tableCount:Object.keys(tables).length,rows:Object.values(tables).reduce((n,t)=>n+t.source.rows,0),
  differentTables:Object.values(tables).filter(t=>!t.bothPresent||t.onlySource||t.onlyTarget).length,
  stationIdentitiesMatch:hash(identities(source))===hash(identities(target)),stationDetails:[nested(source),nested(target)],
  stationsMatch:hash(source.stations)===hash(target.stations),storageMetadataMatch:hash(source.storage)===hash(target.storage),
  presenterLinks:[links(source),links(target)],tables},null,2));
