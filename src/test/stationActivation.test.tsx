import {afterEach,describe,it,expect,vi} from "vitest";
import {render,fireEvent,screen,waitFor,cleanup} from "@testing-library/react";
import StationActivation from "@/components/StationActivation";
vi.mock("@/integrations/supabase/client",()=>({supabase:{auth:{getSession:async()=>({data:{session:{user:{id:"owner"},access_token:"session"}}})}}}));
const original=window.houseMixDesktop;
afterEach(()=>{cleanup();localStorage.clear();Object.defineProperty(window,"houseMixDesktop",{configurable:true,value:original})});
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
 it("mostra o painel de progresso com a etapa atual e não oferece ativação prematura",async()=>{
   const now=Date.now();
   setup("prepared",true,{operation:"import",phase:"source",step:12,steps:40,done:10,total:27,table:"roteiros",rows:340,startedAt:now,updatedAt:now});
   expect(await screen.findByText("Copiando tabelas 12 de 40: roteiros")).toBeTruthy();
   expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toMatch(/^\d+$/);
   expect(screen.getByText(/340 registros lidos/)).toBeTruthy();
   expect(screen.queryByText(/Aguardando resposta/)).toBeNull();
   expect(screen.queryByText(/Revisar e ativar/)).toBeNull();
 });
 it("sem avanço por 60 s mostra 'Aguardando resposta…' e permite cancelar com segurança",async()=>{
   const old=Date.now()-61000;
   const call=vi.fn(async (_a:string,_i?:unknown)=>({state:"prepared",api:true,database:"D:/data",media:"E:/media",busy:true,cancellable:true,
     progress:{operation:"import",phase:"media",done:3,total:10,startedAt:old-5000,updatedAt:old}}));
   Object.defineProperty(window,"houseMixDesktop",{configurable:true,value:{stationActivation:call}});
   render(<StationActivation owner="owner" allowed principal="PRINCIPAL"/>);
   expect(await screen.findByText(/Aguardando resposta/)).toBeTruthy();
   expect(screen.getByText(/nada é apagado ou alterado no Supabase/i)).toBeTruthy();
   fireEvent.click(screen.getByRole("button",{name:"Cancelar"}));
   await waitFor(()=>expect(call).toHaveBeenCalledWith("cancel",{owner:"owner"}));
 });
 it("mostra o espaço livre dos discos e só oferece mover o banco enquanto o Plano A não está ativo",async()=>{
   const disks=[{drive:"C:",free:20e9,size:240e9,label:"Sistema"},{drive:"D:",free:800e9,size:1000e9,label:""}];
   const call=vi.fn(async (_a:string,_i?:unknown)=>({state:"prepared",api:true,canMove:true,database:"C:/Users/x/AppData/Local/HouseMix/OfflineFirst",media:"D:/m",disks}));
   Object.defineProperty(window,"houseMixDesktop",{configurable:true,value:{stationActivation:call}});
   render(<StationActivation owner="owner" allowed principal="PRINCIPAL"/>);
   expect((await screen.findAllByText(/livres de/)).length).toBeGreaterThanOrEqual(2);
   fireEvent.click(await screen.findByText("Mover banco local…"));
   await waitFor(()=>expect(call).toHaveBeenCalledWith("move",{owner:"owner"}));
   cleanup();
   const active=vi.fn(async (_a:string,_i?:unknown)=>({state:"prepared",api:true,active:true,canMove:false,database:"D:/data",media:"D:/m",disks}));
   Object.defineProperty(window,"houseMixDesktop",{configurable:true,value:{stationActivation:active}});
   render(<StationActivation owner="owner" allowed principal="PRINCIPAL"/>);
   await screen.findByText(/Plano A autorizado/);
   expect(screen.queryByText("Mover banco local…")).toBeNull();
 });
 it("no fim mostra o resumo: total, tempo gasto e onde foi salvo",async()=>{
   setup("prepared",true,{operation:"move",phase:"moved",rows:12345,tables:40,bytes:52428800,files:900,startedAt:1000,finishedAt:126000,
     database:"D:\\HouseMix-Dados",previous:"C:\\Users\\x\\AppData\\Local\\HouseMix\\OfflineFirst"});
   expect(await screen.findByText(/12\.345 registros/)).toBeTruthy();
   expect(screen.getByText(/tempo gasto 2 min 05 s/)).toBeTruthy();
   expect(screen.getByText(/Salvo em: D:\\HouseMix-Dados/)).toBeTruthy();
 });
 it("aceite final exige senha local confirmada",async()=>{
   const call=setup("prepared",true,{phase:"verified"});
   const button=await screen.findByText("Revisar e ativar Plano A");
   expect((button as HTMLButtonElement).disabled).toBe(true);
   for(const input of screen.getAllByPlaceholderText("Mínimo de 10 caracteres"))
     fireEvent.change(input,{target:{value:"senha-de-laboratorio"}});
   fireEvent.click(button);
   await waitFor(()=>expect(call).toHaveBeenCalledWith("activate",expect.objectContaining({owner:"owner"})));
 });
 it("mantém a confirmação do backup após recarregar a tela",async()=>{
   setup("new");
   fireEvent.click(await screen.findByRole("checkbox"));
   cleanup();
   setup("new");
   expect(((await screen.findByRole("checkbox")) as HTMLInputElement).checked).toBe(true);
   expect((screen.getByText("Preparar PostgreSQL") as HTMLButtonElement).disabled).toBe(false);
 });
 it("com o banco preparado, avança um passo por vez e mantém as senhas habilitadas",async()=>{
   const call=setup("prepared");
   expect(await screen.findByText("2. Criar senha")).toBeTruthy();
   const inputs=screen.getAllByPlaceholderText("Mínimo de 10 caracteres") as HTMLInputElement[];
   expect(inputs.every(input=>!input.disabled)).toBe(true);
   const next=screen.getByText("Continuar") as HTMLButtonElement;
   expect(next.disabled).toBe(true);
   for(const input of inputs)fireEvent.change(input,{target:{value:"senha-de-laboratorio"}});
   fireEvent.click(next);
   fireEvent.click(await screen.findByText("Importar dados da emissora"));
   await waitFor(()=>expect(call).toHaveBeenCalledWith("import",expect.objectContaining({owner:"owner",password:"senha-de-laboratorio"})));
   // The password is cleared after each step (unchanged logic), so the wizard returns to it.
   expect(await screen.findByText("2. Criar senha")).toBeTruthy();
   fireEvent.click(screen.getByText("Voltar"));
   expect(await screen.findByText("1. Preparar computador")).toBeTruthy();
 });
});
