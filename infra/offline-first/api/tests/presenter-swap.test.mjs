import assert from "node:assert/strict";import {test} from "node:test";import {randomUUID as uuid} from "node:crypto";import postgres from "postgres";
import {editionEnd,registerPresenterSwap,swapPresenters} from "../presenter-swap.mjs";import {teamMayWrite,TEAM} from "../team-access.mjs";import {stationRoute} from "../snapshot-lan.mjs";
const row=(a,b,dias=["Terça"],more={})=>({nome:"X",horario_inicio:a,horario_fim:b,dias_semana:dias,ativo:true,...more}),br="America/Sao_Paulo",at=(time,day=29)=>new Date(`2026-12-${day}T${time}-03:00`);
const end=(program,now,zone=br)=>editionEnd(program,now,zone)?.toISOString()??null;
test("the change ends with the programme, also past midnight and in the hours of the station",()=>{
  assert.equal(end(row("14:00","17:00"),at("15:20:33")),"2026-12-29T20:00:00.000Z");
  assert.equal(end(row("14:00","17:00"),at("17:00:00")),null);assert.equal(end(row("14:00","17:00",["Quarta"]),at("15:00:00")),null);
  assert.equal(end(row("23:00","05:00"),at("23:30:00")),at("05:00:00",30).toISOString());assert.equal(end(row("23:00","05:00"),at("04:10:00",30)),at("05:00:00",30).toISOString());assert.equal(end(row("23:00","05:00"),at("04:10:00",29)),null);
  assert.equal(end(row("07:00","07:59:59"),at("07:59:10")),at("08:00:00").toISOString());
  assert.equal(end(row("22:00","00:00"),at("23:59:59")),at("00:00:00",30).toISOString());
  assert.equal(end(row("14:00","17:00"),at("17:30:00"),"America/Campo_Grande"),at("18:00:00").toISOString());
  assert.equal(end(row("14:00","17:00",[],{variavel:true,data_variavel:"2026-12-29"}),at("15:00:00")),at("17:00:00").toISOString());
  assert.equal(end(row("14:00","17:00",["Terça"],{ativo:false}),at("15:00:00")),null);
});
test("who may ask",()=>{
  const path="/v1/programs/presenter-swap";assert.equal(stationRoute("GET",path),true);assert.equal(stationRoute("POST",path),true);
  assert.equal(teamMayWrite(TEAM.locutor,"POST",path),true);assert.equal(teamMayWrite(TEAM.recepcao,"POST",path),false);
});
test("the station sees who is in the studio and the grid is not touched",{skip:!process.env.DATABASE_URL},async()=>{
  const db=postgres(process.env.DATABASE_URL,{onnotice(){}});
  try{
    const tenant=uuid(),program=uuid(),[ana,edu,bia]=[uuid(),uuid(),uuid()],owner={role:"owner",email:"a@b"};
    await db`INSERT INTO tenants(id,slug,display_name) VALUES(${tenant},${"s-"+tenant.slice(0,8)},'T')`;
    await db`INSERT INTO housemix_station_imports(tenant_id,source_station_id,source_owner_id,source_digest) VALUES(${tenant},${uuid()},${uuid()},repeat('c',64))`;
    // Always on air, whatever the hour of the test.
    const grid={nome:"Manhã",ativo:true,apresentador_id:ana,apresentadores_ids:[ana],dias_semana:["Domingo","Segunda","Terça","Quarta","Quinta","Sexta","Sábado"],horario_inicio:"00:00",horario_fim:"00:00"};
    await db`INSERT INTO housemix_local_programs(tenant_id,id,version,data) VALUES(${tenant},${program},1,${db.json(grid)})`;
    for(const [id,nome] of [[ana,"Ana"],[edu,"Edu"],[bia,"Bia"]])await db`INSERT INTO housemix_commercial_records(tenant_id,domain,id,version,data) VALUES(${tenant},'presenters',${id},1,${db.json({nome,foto:nome+".png"})})`;
    const routes={},app={get:(p,_a,run)=>{routes.GET=run;},post:(p,_a,run)=>{routes.POST=run;}};let account=owner;registerPresenterSwap(app,db,null,async()=>account);
    const call=async(name,body,device_role="workstation")=>{let out,status=200;const res={set(){},status(code){status=code;return res;},json(value){out=value;}};await routes[name]({device:{tenant_id:tenant,device_role},body},res);return {status,out};};
    const seen=async()=>(await swapPresenters(db,tenant,await db`SELECT id,data FROM housemix_local_programs WHERE tenant_id=${tenant}`))[0].data;
    assert.deepEqual((await call("GET")).out,{swaps:[]});assert.equal((await seen()).apresentador_id,ana);
    const done=await call("POST",{program,presenters:[edu]});assert.equal(done.status,200,JSON.stringify(done.out));assert.deepEqual(done.out.swaps[0].presenters,[{id:edu,nome:"Edu",foto:"Edu.png"}]);
    assert.deepEqual((await seen()).apresentadores_ids,[edu]);assert.equal((await seen()).nome,"Manhã");
    await call("POST",{program,presenters:[bia,edu]});assert.deepEqual((await seen()).apresentadores_ids,[bia,edu]);
    assert.deepEqual((await db`SELECT data,version FROM housemix_local_programs WHERE tenant_id=${tenant}`)[0].data,grid);
    assert.equal((await call("POST",{program,presenters:[uuid()]})).status,400);assert.equal((await call("POST",{program:uuid(),presenters:[edu]})).status,409);assert.equal((await call("POST",{program,presenters:[edu]},"cloud")).status,403);
    account={role:"viewer"};assert.equal((await call("POST",{program,presenters:[edu]})).status,403);account=owner;
    assert.deepEqual((await call("POST",{program,presenters:[ana]})).out,{swaps:[]});await call("POST",{program,presenters:[edu]});assert.deepEqual((await call("POST",{program,presenters:[]})).out,{swaps:[]});
    await call("POST",{program,presenters:[edu]});await db`UPDATE housemix_presenter_swaps SET created_at=now()-interval '3 hours',expires_at=now()-interval '1 second' WHERE tenant_id=${tenant}`;
    assert.equal((await seen()).apresentador_id,ana);assert.deepEqual((await call("GET")).out,{swaps:[]});
  }finally{await db.end();}
});
