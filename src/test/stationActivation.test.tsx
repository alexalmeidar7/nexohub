import {afterEach,describe,it,expect,vi} from "vitest";
import {render,fireEvent,screen,waitFor,cleanup} from "@testing-library/react";
import StationActivation from "@/components/StationActivation";
vi.mock("@/integrations/supabase/client",()=>({supabase:{auth:{getSession:async()=>({data:{session:{user:{id:"owner"},access_token:"session"}}})}}}));
const original=window.houseMixDesktop;
afterEach(()=>{cleanup();Object.defineProperty(window,"houseMixDesktop",{configurable:true,value:original})});
function setup(state:string,allowed=true,progress?:object){
 const call=vi.fn(async (_action:string,_input:unknown)=>({state,api:state==="prepared",database:"D:/data",media:"E:/media",progress}));
 Object.defineProperty(window,"houseMixDesktop",{configurable:true,value:{stationActivation:call}});
 render(<StationActivation owner="owner" allowed={allowed} principal="LIVE2"/>);
 return call;
}
describe("Ativação da emissora",()=>{
 it("exige novo aceite para recuperar um perfil interrompido sem propor outra ativação",async()=>{
   const call=setup("prepared",true,{phase:"verified",recovered:true});
   const button=await screen.findByText("Recuperar perfil");
   expect((button as HTMLButtonElement).disabled).toBe(true);
   expect(screen.queryByText("Revisar e ativar Plano A")).toBeNull();
   expect(call.mock.calls.every(c=>c[0]==="status")).toBe(true);
 });
 it("não oferece provisionamento no secundário",async()=>{
   setup("new",false);
   expect(await screen.findByText(/Use a conta titular/)).toBeTruthy();
   expect(screen.queryByText("Preparar PostgreSQL")).toBeNull();
 });
 it("exige backup e gesto explícito",async()=>{
   const call=setup("new");
   const button=await screen.findByText("Preparar PostgreSQL");
   expect((button as HTMLButtonElement).disabled).toBe(true);
   fireEvent.click(screen.getByRole("checkbox"));
   fireEvent.click(button);
   await waitFor(()=>expect(call).toHaveBeenCalledWith("prepare",expect.objectContaining({owner:"owner",token:"session"})));
   expect(call.mock.calls.some(c=>c[0]==="activate")).toBe(false);
 });
 it("bloqueia recriação de uma instalação incompleta",async()=>{
   setup("partial");
   expect(await screen.findByText(/instalação parcial/)).toBeTruthy();
   expect(screen.queryByText("Preparar PostgreSQL")).toBeNull();
 });
 it("mostra a contagem da origem e não oferece ativação prematura",async()=>{
   setup("prepared",true,{phase:"source",done:10,total:27,table:"programas"});
   expect(await screen.findByText("10 de 27 nesta etapa")).toBeTruthy();
   expect(screen.getByText("37% nesta etapa")).toBeTruthy();
   expect(screen.queryByText(/Revisar e ativar/)).toBeNull();
 });
 it("aceite final exige senha local confirmada",async()=>{
   const call=setup("prepared",true,{phase:"verified"});
   const button=await screen.findByText("Revisar e ativar Plano A");
   fireEvent.click(screen.getByRole("checkbox"));
   for(const input of screen.getAllByPlaceholderText("Mínimo de 10 caracteres"))
     fireEvent.change(input,{target:{value:"senha-de-laboratorio"}});
   fireEvent.click(button);
   await waitFor(()=>expect(call).toHaveBeenCalledWith("activate",expect.objectContaining({owner:"owner"})));
 });
});
