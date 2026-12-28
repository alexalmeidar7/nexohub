const test=require("node:test"),assert=require("node:assert/strict");
const {createOpening,downloadState,notesLine,shortCode}=require("./splash.cjs");
function make(options){const seen=[],timers=[];let done=0;
  const opening=createOpening({version:"1.0.131",show:s=>seen.push(s),done:()=>done++,setTimer:(f,ms)=>{timers.push({f,ms});return timers.length},clearTimer(){},...options});
  return {opening,seen,timers,last:()=>seen.at(-1),done:()=>done};}
test("the opening says each real step and opens once",()=>{
  const o=make({runtime:true,music:true});assert.match(o.last().t,/iniciando o House Mix/);
  o.opening.refresh();assert.match(o.last().t,/banco de dados \(PostgreSQL\)/);
  o.opening.server({phase:"recovering"});assert.match(o.last().t,/recuperando/);
  o.opening.server({phase:"ready"});assert.match(o.last().t,/informações da rádio/);
  o.opening.windowReady();assert.match(o.last().t,/música no ar/);assert.equal(o.done(),0);
  o.opening.song();o.opening.song();assert.equal(o.done(),1);
});
test("a failure stays on the screen with the reason, and a later success opens by itself",()=>{
  const o=make({runtime:true});o.opening.windowReady();
  o.opening.server({phase:"failed",code:"x",cause:"Outro programa usa a porta."});
  assert.equal(o.last().erro,true);assert.match(o.last().t,/porta\. Código BD-01/);
  o.opening.server({phase:"starting"});assert.equal(o.last().erro,true,"the reason stays while it tries again");
  o.opening.retrying();assert.equal(o.last().erro,false);
  o.opening.server({phase:"ready"});assert.equal(o.done(),1);
});
test("a secondary looks for the principal; the song never holds the opening",()=>{
  const o=make({secondary:true,music:true});o.opening.refresh();assert.match(o.last().t,/computador principal/);
  o.timers.find(t=>t.ms===25000).f();assert.match(o.last().t,/PC-01/);
  o.opening.principal();o.opening.windowReady();o.timers.find(t=>t.ms===6000).f();assert.equal(o.done(),1);
});
test("the update shows real megabytes and what it contains",()=>{
  const s=downloadState("1.0.132","<h2>x</h2><ul><li>Link Bio no ar.</li><li>Curiosidades</li></ul>",{transferred:199.5e6,total:350e6,percent:57.4});
  assert.equal(s.d,"baixando 200 de 350 MB / 57%");assert.equal(s.t,"Link Bio no ar, Curiosidades");
  assert.equal(notesLine("- A\n- B."),"A, B");assert.equal(notesLine(null),"melhorias e correções");assert.equal(shortCode("port_in_use"),"BD-02");
});
