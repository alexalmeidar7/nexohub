import postgres from "postgres";
import {issueLocalListenerInvite} from "../listener-votes.mjs";
import {resolveLocalDatabase} from "../network-config.mjs";

const env=process.env;
if(env.HOUSEMIX_AUTHORITY_APPROVED!=="true"||env.HOUSEMIX_ENABLE_LISTENER_VOTES!=="true"||
  !/^[a-f0-9]{64}$/.test(env.HOUSEMIX_LISTENER_PAIRING_KEY??"")||!process.stdout.isTTY)
  throw Error("interactive_local_issuer_required");
const db=postgres(resolveLocalDatabase(env.DATABASE_URL),{max:1});
try{
  const [station]=await db`SELECT t.id,i.source_owner_id FROM tenants t JOIN housemix_station_imports i ON i.tenant_id=t.id
    JOIN housemix_local_authority a ON a.tenant_id=t.id WHERE t.status='active' AND NOT a.frozen
    AND t.id=${env.HOUSEMIX_AUTHORITY_TENANT_ID} AND a.plan=${env.HOUSEMIX_AUTHORITY_PLAN}`;
  if(!station)throw Error("active_station_required");
  console.log(issueLocalListenerInvite(Buffer.from(env.HOUSEMIX_LISTENER_PAIRING_KEY,"hex"),station.source_owner_id,station.id));
}finally{await db.end({timeout:5});}
