import assert from "node:assert/strict";import {test} from "node:test";
import {renderGeralXml,renderVmixLiveXml,selectPoll} from "../vmix-xml.mjs";import {renderLogosXml} from "../logos-xml.mjs";import {renderBroadcastXml} from "../broadcast-routes.mjs";
import {studioImagesXml} from "../studio-images-routes.mjs";import {programOnAir,stationClock} from "../tv-public.mjs";import {programAt} from "../audience.mjs";
const id=n=>`00000000-0000-4000-8000-00000000000${n}`,row=(n,nome,a,b)=>({id:id(n),nome,estudio:"Estúdio FM",dias_semana:["Terça"],horario_inicio:a,horario_fim:b,ativo:true});
const programs=[row(1,"Super Play","14:00","17:00"),row(2,"Fim de Tarde","17:00","19:00"),row(3,"Madrugada","23:00","05:00")];
// 17:30 in Brasília, 16:30 in Chapadão do Sul.
const now=new Date("2026-12-29T20:30:00Z"),ms="America/Campo_Grande";
test("every XML follows the hours of the station",()=>{
  for(const [zone,name,other] of [[ms,"Super Play","Fim de Tarde"],[undefined,"Fim de Tarde","Super Play"]]){
    const state={programs,timezone:zone};
    for(const xml of [renderVmixLiveXml(state,now),renderLogosXml(state,now),renderBroadcastXml({config:{},presenters:[],logos:[],...state},now)]){assert.match(xml,new RegExp(name));assert.doesNotMatch(xml,new RegExp(other));}
    assert.match(renderGeralXml(state,now),new RegExp(`<programa_atual>[\\s\\S]*?${name}|<programa_atual_nome>${name}`));
    assert.match(studioImagesXml(programs,[{rows:2,cols:2,programa_ids:[id(1)],hash:"h1"},{rows:2,cols:2,programa_ids:[id(2)],hash:"h2"}],now,zone),zone?/h1/:/h2/);
  }
  assert.equal(selectPoll([{id:"1",data_enquete:"2026-12-29",horario_inicio:"16:00",horario_fim:"17:00"}],now,ms)?.id,"1");
});
test("one ends when the other starts, in the XML, in the TV and in the audience",()=>{
  const at=time=>new Date(`2026-12-29T${time}-03:00`);
  assert.match(renderVmixLiveXml({programs},at("16:59:59")),/Super Play/);assert.match(renderVmixLiveXml({programs},at("17:00:00")),/Fim de Tarde/);
  assert.equal(programOnAir(programs,stationClock(at("17:00:00"))).nome,"Fim de Tarde");
  assert.equal(programOnAir(programs,stationClock(new Date("2026-12-30T04:59:00-03:00"))).nome,"Madrugada");assert.equal(programOnAir(programs,stationClock(at("04:59:00"))),null);
  const heard=programAt(programs,at("17:00:00"));assert.match(JSON.stringify(heard),/Fim de Tarde/);
});
