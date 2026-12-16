/** Accept only active channels owned by the resolved public station. */
export function stationChannels<T>(rows:readonly T[],owner?:string|null):T[]{
 if(!owner?.trim()||!Array.isArray(rows))return [];
 return rows.filter(row=>{
  const channel=row as {user_id?:string;active?:boolean};
  return channel?.user_id===owner&&channel.active===true;
 });
}

/** Match identical sources without collapsing different stream URLs or signed query strings. */
export function videoSourceKey(value:string):string {
 const raw=value.trim();
 try {
  const u=new URL(raw),host=u.hostname.toLowerCase().replace(/^www\./, "");
  let id="";
  if(host==="youtu.be")id=u.pathname.split("/")[1]||"";
  else if(host==="youtube.com"||host==="m.youtube.com")id=u.searchParams.get("v")||(/^\/(?:embed|live)\//.test(u.pathname)?u.pathname.split("/")[2]:"")||"";
  if(/^[A-Za-z0-9_-]{11}$/.test(id))return "youtube:"+id;
  u.hash="";return u.href;
 }catch{return raw;}
}
export function uniqueVideoChannels<T extends {id:string;url:string}>(rows:readonly T[],selected?:string):T[] {
 const result:T[]=[];
 for(const row of rows){
  const key=videoSourceKey(row.url);
  const index=result.findIndex(c=>c.id===row.id||!!key&&videoSourceKey(c.url)===key);
  if(index<0)result.push(row);
  else if(row.id===selected&&result[index].id!==selected)result[index]=row;
 }
 return result;
}
export function isRegisteredPositivaCast(name:string):boolean {
 return /^(?:positiva(?:fm)?(?:cast|podcast)|posicast)$/.test(name.toLowerCase().replace(/[^a-z0-9]/g,""));
}
