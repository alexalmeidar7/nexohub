import {holiday,planLive,addDays,dateInRadio} from './hm-social-rules.ts';
const p={id:'p1',nome:'Programa',ativo:true,dias_semana:['segunda','terça','quarta','quinta','sexta'],horario_inicio:'08:00',horario_fim:'10:00'};
function equal(a:unknown,b:unknown){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({actual:a,expected:b}));}
Deno.test('feriados e carnaval',()=>{equal(holiday('2026-12-25'),true);equal(holiday('2026-02-17'),true);equal(holiday('2026-12-04'),false);});
Deno.test('grade e exceções',()=>{equal(planLive(p,[],'2026-12-04'),{start:'2026-12-04T11:00:00.000Z',end:'2026-12-04T13:00:00.000Z'});equal(planLive(p,[],'2026-12-05'),null);equal(planLive(p,[],'2026-12-25'),null);equal(planLive(p,[{data:'2026-12-04',excecoes:[{data:'2026-12-04',acao:'skip'}]}],'2026-12-04'),null);equal(planLive({...p,ativo:false},[],'2026-12-04'),null);});
Deno.test('data local e virada do dia',()=>{equal(addDays('2026-12-31',1),'2027-01-01');equal(dateInRadio(new Date('2026-12-04T01:00:00Z')),'2026-12-03');});
