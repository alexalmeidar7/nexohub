import postgres from "postgres";
import {activate,relinkFromArchive} from "../activate-station.mjs";
import {verifyOperatorPassword,hashOperatorPassword} from "../local-operator-password.mjs";
import {operatorLogin} from "../operator-login.mjs";
import {activateFromPackage} from "../emergency-activate.mjs";
async function inventory(db){
  const counts={};
  await db.begin("isolation level repeatable read read only",async tx=>{
    const tables=await tx`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`;
    for(const {table_name} of tables)counts[table_name]=Number((await tx`SELECT count(*)::bigint AS n FROM public.${tx(table_name)}`)[0].n);
  });
  return counts;
}
// Read-only: does this computer already have the local password, and (when one is given) does it match?
// The wizard asks to create the password only when none exists, and checks a typed one before copying anything.
async function passwordState(db,{owner,password}){
  if(typeof owner!=="string"||!owner)throw Error("identity");
  const [account]=await db`SELECT password_verifier FROM local_operator_accounts
    WHERE user_subject=${owner} AND role='owner' AND status='active' LIMIT 1`;
  if(!account)return {exists:false};
  if(typeof password!=="string")return {exists:true};
  if(password.length<10||password.length>128)return {exists:true,matches:false};
  return {exists:true,matches:await verifyOperatorPassword(password,account.password_verifier)};
}
// The House Mix login screen with the local password: same check as the local API (operator-login.mjs).
// Returns only the remembered token (kept by the desktop, encrypted by Windows) or the reason it failed.
async function localLogin(db,{owner,email,password}){
  if(typeof owner!=="string"||!owner)throw Error("identity");
  const tenants=await db`SELECT id FROM tenants LIMIT 2`;
  if(tenants.length!==1)throw Error("identity");
  const [device]=await db`SELECT id FROM local_devices WHERE tenant_id=${tenants[0].id} AND status='active'
    AND device_role='primary_server' ORDER BY created_at,id LIMIT 1`;
  if(!device)throw Error("identity");
  const r=await operatorLogin(db,{tenantId:tenants[0].id,deviceId:device.id,email,password,remember:true,session:false});
  if(!r.ok)return {ok:false,reason:r.reason,locked:!!r.locked};
  if(r.user.subject!==owner)return {ok:false,reason:"other_account"};
  return {ok:true,resume:r.resume,email:r.user.email};
}
// "Esqueci a senha local" (after the package key was checked by the desktop): only the owner's local password
// changes; the lock is cleared and old sessions end. No station data is touched.
async function localEmail(db,{owner}){
  if(typeof owner!=="string"||!owner)throw Error("identity");
  const rows=await db`SELECT email FROM local_operator_accounts WHERE user_subject=${owner} AND role='owner' AND status='active' LIMIT 1`;
  return {email:rows[0]?.email??null};
}
async function resetPassword(db,{owner,password}){
  if(typeof owner!=="string"||!owner)throw Error("identity");
  if(typeof password!=="string"||password.length<10||password.length>128)throw Error("password");
  const verifier=await hashOperatorPassword(password);
  return db.begin(async tx=>{
    const rows=await tx`UPDATE local_operator_accounts SET password_verifier=${verifier},failed_attempts=0,locked_until=NULL
      WHERE user_subject=${owner} AND role='owner' AND status='active' RETURNING tenant_id`;
    if(rows.length!==1)throw Error("identity");
    await tx`UPDATE local_operator_sessions SET revoked_at=now()
      WHERE tenant_id=${rows[0].tenant_id} AND user_subject=${owner} AND revoked_at IS NULL`;
    return {ok:true};
  });
}
const send=msg=>process.stdout.write(JSON.stringify(msg)+"\n");
let db;
try{
  let text="";
  for await(const chunk of process.stdin){text+=chunk;if(text.length>65536)throw Error("identity")}
  const input=JSON.parse(text);
  const url=new URL(process.env.HMD_LOCAL_DATABASE);
  if(url.hostname!=="127.0.0.1"||url.port!=="55433"||url.pathname!=="/housemix_local")throw Error("database");
  db=postgres(url.href,{max:1,connect_timeout:6,onnotice:()=>{}});
  // Read-only row counts, compared before and after a database move.
  const result=input.action==="inventory"?{counts:await inventory(db)}:input.action==="password"?await passwordState(db,input):input.action==="local-login"?await localLogin(db,input):input.action==="reset-password"?await resetPassword(db,input):input.action==="relink-media"?await relinkFromArchive(db,input):input.action==="local-email"?await localEmail(db,input):input.package?await activateFromPackage(db,input,progress=>send({progress})):await activate(db,input,progress=>send({progress}));
  send({result});
}catch(e){
  const safe=["identity","database","station","settings","existing","authority","principal","capacity","media","source","changed","count","quota","password","integrity","incomplete","programs","archive","package","package-key","package-format"];
  // The local PostgreSQL refused or did not answer: say so, instead of a generic "review".
  const local=["ECONNREFUSED","ECONNRESET","ETIMEDOUT","CONNECT_TIMEOUT","CONNECTION_CLOSED","CONNECTION_ENDED","28P01","28000","3D000","57P03"].includes(e?.code);
  send({error:safe.includes(e?.message)?e.message:local?"database":"review"});process.exitCode=1;
  // The real cause, for the log and "Enviar diagnóstico" (the desktop removes secrets again before writing).
  if(e?.detail)process.stderr.write(`HOUSEMIX_WORKER_CAUSE:${e.message}: ${String(e.detail).slice(0,240)}\n`);
  if(!safe.includes(e?.message))process.stderr.write(`HOUSEMIX_WORKER_CAUSE:${e?.name??"Error"}:${e?.code??""}:${String(e?.message??e).replace(/[\r\n]+/g," ").slice(0,240)}\n`);
}finally{await db?.end({timeout:3})}
