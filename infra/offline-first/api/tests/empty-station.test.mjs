// First access of a new station: the empty package becomes a station that opens, with its team and no data.
import assert from "node:assert/strict";import {test} from "node:test";import {randomBytes,randomUUID} from "node:crypto";import {mkdtemp} from "node:fs/promises";import {tmpdir} from "node:os";import {join} from "node:path";import postgres from "postgres";
import {writeEmptyPackage,newPackageKey,readPackageIdentity} from "../emergency-package.mjs";import {activateFromPackage} from "../emergency-activate.mjs";import {applySchemaUpgrades} from "../schema-upgrades.mjs";import {operatorLogin} from "../operator-login.mjs";import {ensureTeam} from "../team-access.mjs";
test("a new station starts empty and opens with the password of the master",{skip:!process.env.DATABASE_URL,timeout:60_000},async t=>{
  const db=postgres(process.env.DATABASE_URL,{max:2,onnotice(){}});t.after(()=>db.end());await applySchemaUpgrades(db);
  const real=globalThis.fetch;globalThis.fetch=async()=>{throw Error("network")};t.after(()=>{globalThis.fetch=real;});
  const owner=randomUUID(),station=randomUUID(),deviceId=randomUUID(),name="Rádio Nova FM",email="contato@nova.com.br",password="Antena-Pandeiro-1673",dir=await mkdtemp(join(tmpdir(),"nova-")),file=join(dir,"n.hmpkg"),key=newPackageKey();
  await writeEmptyPackage(file,{owner,station,name,email,key});assert.equal((await readPackageIdentity(file,key)).empty,true);
  const [tenant]=await db`INSERT INTO tenants(slug,display_name,status) VALUES('radio-nova',${name},'active') RETURNING id`;
  const input={owner,station,deviceId,label:"PC",deviceKey:randomBytes(32).toString("base64url"),password,media:dir,package:{path:file,key}};
  const copied=await activateFromPackage(db,{...input,action:"import"},()=>{});assert.equal(copied.files,0);
  const opened=await activateFromPackage(db,{...input,action:"activate",fingerprint:copied.fingerprint},()=>{});assert.equal(opened.tenant,tenant.id);
  const login=await operatorLogin(db,{tenantId:tenant.id,deviceId,email,password,remember:true});assert.equal(login.ok,true);
  assert.equal((await db`SELECT data->>'nome' AS n FROM housemix_commercial_records WHERE tenant_id=${tenant.id} AND domain='station-profile'`)[0].n,name);
  await ensureTeam(db);assert.equal((await db`SELECT count(*)::int AS n FROM housemix_team_access WHERE tenant_id=${tenant.id}`)[0].n,7);
});
