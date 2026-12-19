import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {privateStationData} from "../../vite-plugins/privateStationData";

// The value comes from the catalogue itself; the test does not repeat it.
const catalogueEmail=readFileSync("src/lib/clientAuthAccounts.ts","utf8").match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i)![0];

function generate(chunks:Record<string,string>){
  const plugin=privateStationData(false,true) as unknown as {generateBundle:(this:unknown,o:unknown,b:unknown)=>void};
  const bundle=Object.fromEntries(Object.entries(chunks).map(([fileName,code])=>[fileName,{type:"chunk",fileName,code}]));
  plugin.generateBundle.call({emitFile(){}},{},bundle);
}

describe("build oficial do HMD sem lista de clientes",()=>{
  it("recusa o bundle quando sobra e-mail ou ID de cliente",()=>{
    expect(()=>generate({"assets/app.js":`const c=${JSON.stringify(catalogueEmail.toUpperCase())};`})).toThrow(/Station identity in assets\/app\.js/);
  });
  it("aceita o bundle sem dados de clientes",()=>{
    expect(()=>generate({"assets/app.js":"const o=[];export{o as C};"})).not.toThrow();
  });
});
