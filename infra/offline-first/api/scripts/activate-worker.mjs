import postgres from "postgres";
import {activate} from "../activate-station.mjs";
const send=msg=>process.stdout.write(JSON.stringify(msg)+"\n");
let db;
try{
  let text="";
  for await(const chunk of process.stdin){text+=chunk;if(text.length>65536)throw Error("identity")}
  const input=JSON.parse(text);
  const url=new URL(process.env.HMD_LOCAL_DATABASE);
  if(url.hostname!=="127.0.0.1"||url.port!=="55433"||url.pathname!=="/housemix_local")throw Error("database");
  db=postgres(url.href,{max:1,connect_timeout:6,onnotice:()=>{}});
  const result=await activate(db,input,progress=>send({progress}));
  send({result});
}catch(e){
  const safe=["identity","database","station","settings","existing","authority","principal","capacity","media","source","changed","count","quota","password","integrity","archive"];
  send({error:safe.includes(e.message)?e.message:"review"});process.exitCode=1;
}finally{await db?.end({timeout:3})}
