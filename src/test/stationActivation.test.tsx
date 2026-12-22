import {afterEach,describe,it,expect,vi} from "vitest";
import {render,fireEvent,screen,waitFor,cleanup,within} from "@testing-library/react";
import StationActivation,{type ActivationStatus} from "@/components/StationActivation";
vi.mock("@/integrations/supabase/client",()=>({supabase:{auth:{getSession:async()=>({data:{session:{user:{id:"owner"},access_token:"session"}}})}}}));
const original=window.houseMixDesktop;
afterEach(()=>{cleanup();localStorage.clear();Object.defineProperty(window,"houseMixDesktop",{configurable:true,value:original})});

const disks=[{drive:"C:",free:60e9,size:240e9,label:"Sistema"},{drive:"D:",free:800e9,size:1000e9,label:"Dados"}];
const base:ActivationStatus={state:"new",certificate:false,api:false,lan:false,busy:false,active:false,database:"D:\\HouseMix\\HouseMix-Dados",
  media:"D:\\HouseMix\\HouseMix-Midias",locked:false,activationAllowed:true,disks,recommended:"D:",chosenDrive:"D:",suggested:true,minFree:5*1024**3};
function setup(status:Partial<ActivationStatus>,{allowed=true,server}:{allowed?:boolean;server?:Partial<HouseMixLocalServerDetail>}={}){
  let current={...base,...status};
  const call=vi.fn(async (action:string,_input?:unknown)=>{
    if(action==="status")return current;
    if(action==="start")current={...current,state:"prepared",api:true,progress:{operation:"start",phase:"verified",rows:120,files:8,startedAt:1000,finishedAt:61000}};
    if(action==="activate")current={...current,active:true};
    return undefined;
  });
  const detail={phase:"ready",message:null,code:null,stages:null,actions:[],at:0,...server} as HouseMixLocalServerDetail;
  const repairLocalServer=vi.fn(async()=>({...detail,phase:"ready" as const}));
  Object.defineProperty(window,"houseMixDesktop",{configurable:true,value:{stationActivation:call,
    getLocalServerDetail:async()=>detail,onLocalServerDetail:()=>()=>{},repairLocalServer,saveLocalServerDiagnostic:vi.fn(async()=>({saved:true,file:"x"})),
    restartDesktop:vi.fn(async()=>true),onPlanADue:()=>()=>{}}});
  render(<StationActivation owner="owner" allowed={allowed} principal="PRINCIPAL" email="titular@example.invalid"/>);
  return {call,repairLocalServer,set:(s:Partial<ActivationStatus>)=>{current={...current,...s}}};
}
const fillPassword=(value="senha-de-laboratorio")=>{for(const input of document.querySelectorAll("input[type=password]"))fireEvent.change(input,{target:{value}})};
const visibleText=()=>{const clone=document.body.cloneNode(true) as HTMLElement;clone.querySelectorAll("details").forEach(d=>d.remove());return clone.textContent??""};

describe("Usar o House Mix sem internet",()=>{
  it("rádio não liberada: mostra só o aviso, sem o assistente",async()=>{
    setup({activationAllowed:false});
    expect(await screen.findByText("Ainda não disponível para esta rádio")).toBeTruthy();
    expect(screen.queryByText("Onde salvar os dados")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("Detalhes técnicos")).toBeNull();
  });
  it("banco pronto sem senha: pede para criar a senha com dois campos",async()=>{
    localStorage.setItem("hmd-plan-a-backup-confirmed:owner","1");
    const {call}=setup({state:"prepared",api:true,password:false});
    expect(await screen.findByText("Crie a senha local")).toBeTruthy();
    expect(document.querySelectorAll("input[type=password]").length).toBe(2);
    const inputs=document.querySelectorAll("input[type=password]");
    fireEvent.change(inputs[0],{target:{value:"senha-nova-local"}});
    fireEvent.change(inputs[1],{target:{value:"senha-diferente"}});
    expect(screen.getByTestId("blocked-reason").textContent).toMatch(/mesma senha nos dois campos/);
    fireEvent.change(inputs[1],{target:{value:"senha-nova-local"}});
    fireEvent.click(screen.getByRole("button",{name:"Começar"}));
    await waitFor(()=>expect(call).toHaveBeenCalledWith("start",expect.objectContaining({password:"senha-nova-local"})));
  });
  it("senha ainda não conferida: dois campos e a explicação",async()=>{
    localStorage.setItem("hmd-plan-a-backup-confirmed:owner","1");
    setup({state:"prepared",api:true,password:null});
    expect(await screen.findByText("Senha local",{selector:"h3"})).toBeTruthy();
    expect(screen.getByText(/digite a mesma nos dois campos/)).toBeTruthy();
    expect(document.querySelectorAll("input[type=password]").length).toBe(2);
  });
  it("senha errada: diz que não confere e que nada mudou",async()=>{
    setup({state:"prepared",api:true,password:true,progress:{operation:"start",phase:"failed",reason:"password",startedAt:1,finishedAt:2}});
    expect(await screen.findByText("A senha local não confere")).toBeTruthy();
    expect(screen.getByText(/Nada foi copiado nem alterado/)).toBeTruthy();
    expect(screen.queryByText(/O que já foi copiado/)).toBeNull();
    expect(screen.getByRole("button",{name:"Tentar de novo"})).toBeTruthy();
  });
  it("fica fora do estilo em maiúsculas da página: tela e botões marcados, sem <label>",async()=>{
    setup({});
    expect(await screen.findByText("Onde salvar os dados")).toBeTruthy();
    const root=document.querySelector("section[data-hm-offline]")!;
    expect(root.hasAttribute("data-nexo-skip")).toBe(true);
    for(const button of root.querySelectorAll("button"))expect(button.hasAttribute("data-nexo-skip")).toBe(true);
    expect(root.querySelectorAll("label").length).toBe(0);
  });
  it("fora do computador principal não oferece o assistente",async()=>{
    setup({},{allowed:false});
    expect(await screen.findByText("Use o computador principal")).toBeTruthy();
    expect(screen.queryByText("Onde salvar os dados")).toBeNull();
  });
  it("banco novo: discos em cartões com o melhor marcado, sem Voltar, e escolha por clique",async()=>{
    const {call}=setup({});
    expect(await screen.findByText("Onde salvar os dados")).toBeTruthy();
    const cards=screen.getAllByRole("radio");
    expect(cards).toHaveLength(2);
    expect(cards[1].getAttribute("aria-checked")).toBe("true");
    expect(within(cards[1]).getByText("Recomendado")).toBeTruthy();
    expect(within(cards[0]).getByText(/livres/)).toBeTruthy();
    expect(screen.queryByRole("button",{name:"Voltar"})).toBeNull();
    expect(screen.getByRole("button",{name:"Escolher outra pasta"})).toBeTruthy();
    fireEvent.click(cards[0]);
    await waitFor(()=>expect(call).toHaveBeenCalledWith("choose",{owner:"owner",drive:"C:"}));
    fireEvent.click(screen.getByRole("button",{name:"Escolher outra pasta"}));
    await waitFor(()=>expect(call).toHaveBeenCalledWith("database",{owner:"owner"}));
  });
  it("banco novo: backup, senha explicada e Começar faz tudo sozinho com uma chamada",async()=>{
    const {call}=setup({});
    fireEvent.click(await screen.findByRole("button",{name:"Continuar"}));
    expect(await screen.findByText("Você tem uma cópia de segurança recente da rádio?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Sim, tenho uma cópia"}));
    expect(await screen.findByText("Crie a senha local")).toBeTruthy();
    expect(screen.getByText(/Não é a senha do seu login na internet/)).toBeTruthy();
    const start=screen.getByRole("button",{name:"Começar"}) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    expect(screen.getByTestId("blocked-reason").textContent).toMatch(/pelo menos 10 caracteres/);
    fillPassword();
    expect(start.disabled).toBe(false);
    fireEvent.click(start);
    await waitFor(()=>expect(call).toHaveBeenCalledWith("start",{owner:"owner",token:"session",password:"senha-de-laboratorio"}));
    expect(await screen.findByText("Tudo copiado e conferido")).toBeTruthy();
    expect(call.mock.calls.some(c=>["prepare","import","activate"].includes(c[0]))).toBe(false);
  });
  it("durante a cópia mostra porcentagem e as 4 etapas em português simples",async()=>{
    const now=Date.now();
    setup({state:"prepared",api:true,busy:true,cancellable:true,progress:{operation:"start",phase:"media",done:30,total:100,startedAt:now-5000,updatedAt:now}});
    expect(await screen.findByText("Copiando os dados da rádio")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toMatch(/^\d+$/);
    for(const step of ["Preparar o banco","Ligar o banco","Copiar os dados da rádio","Conferir a cópia"])expect(screen.getByText(step)).toBeTruthy();
    expect(screen.getByText("Copiando músicas e imagens (30 de 100)")).toBeTruthy();
    expect(screen.getByText(/Parar é seguro/)).toBeTruthy();
  });
  it("banco já criado: pula a escolha do disco e pede a senha local",async()=>{
    localStorage.setItem("hmd-plan-a-backup-confirmed:owner","1");
    setup({state:"prepared",api:true,canMove:true,password:true,database:"D:\\HouseMix\\HouseMix-Dados",chosenDrive:"D:"});
    expect(await screen.findByText("Digite a senha local")).toBeTruthy();
    expect(screen.getByText(/O banco já existe neste computador, no disco D\./)).toBeTruthy();
    expect(screen.queryByText("Repita a senha")).toBeNull();
    expect(document.querySelectorAll("input[type=password]").length).toBe(1);
    expect(screen.queryByText("Onde salvar os dados")).toBeNull();
    expect(screen.queryByRole("button",{name:"Voltar"})).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Mudar o banco de disco"}));
    expect(await screen.findByText("Mudar o banco de disco",{selector:"h3"})).toBeTruthy();
    expect(screen.getByText("O banco está aqui")).toBeTruthy();
    expect(screen.getByTestId("blocked-reason").textContent).toMatch(/Escolha um dos discos/);
  });
  it("banco já criado com o servidor parado: mostra o motivo, Corrigir agora e trava o Começar com o motivo",async()=>{
    localStorage.setItem("hmd-plan-a-backup-confirmed:owner","1");
    const {repairLocalServer}=setup({state:"prepared",api:false},{server:{phase:"failed",code:"postgres_start_failed",message:"O banco deste computador não ligou.",cause:"O banco de dados deste computador não iniciou."}});
    expect(await screen.findByText("O banco deste computador não ligou.")).toBeTruthy();
    expect(screen.getByText(/O banco de dados deste computador não iniciou/)).toBeTruthy();
    expect(screen.getByText(/tenta de novo sozinho/)).toBeTruthy();
    fillPassword();
    expect((screen.getByRole("button",{name:"Começar"}) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("blocked-reason").textContent).toMatch(/Corrigir agora/);
    fireEvent.click(screen.getByRole("button",{name:"Corrigir agora"}));
    await waitFor(()=>expect(repairLocalServer).toHaveBeenCalled());
  });
  it("depois de 2 s sem ligar mostra 'Ligando o banco…'",async()=>{
    localStorage.setItem("hmd-plan-a-backup-confirmed:owner","1");
    setup({state:"prepared",api:false},{server:{phase:"slow",message:"Ligando o banco…"}});
    expect(await screen.findByText("Ligando o banco…")).toBeTruthy();
  });
  it("queda no meio da importação: explica, guarda o que foi copiado e oferece tentar de novo",async()=>{
    // The first copy never committed, so there is no local password yet: it is created again with two fields.
    setup({state:"prepared",api:true,password:false,progress:{operation:"start",phase:"failed",reason:"runtime",startedAt:1,finishedAt:2}});
    expect(await screen.findByText("A cópia não terminou")).toBeTruthy();
    expect(screen.getByText(/fica guardado e é conferido de novo/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Tentar de novo"}));
    expect(await screen.findByText("Crie a senha local")).toBeTruthy();
    expect(document.querySelectorAll("input[type=password]").length).toBe(2);
  });
  it("final: Agendar mudança grava o horário; Deixar para depois não muda nada",async()=>{
    const {call}=setup({state:"prepared",api:true,progress:{operation:"start",phase:"verified",rows:10,files:2,startedAt:1,finishedAt:2}});
    expect(await screen.findByRole("button",{name:"Deixar para depois"})).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Agendar mudança"}));
    expect(await screen.findByText("Quando mudar?")).toBeTruthy();
    const target=new Date(Date.now()+2*864e5);target.setHours(3,0,0,0);
    const value=new Date(target.getTime()-target.getTimezoneOffset()*60000).toISOString().slice(0,16);
    fireEvent.change(document.querySelector("input[type=datetime-local]")!,{target:{value}});
    fireEvent.click(screen.getByRole("button",{name:"Confirmar horário"}));
    await waitFor(()=>expect(call).toHaveBeenCalledWith("schedule",{owner:"owner",at:target.getTime()}));
    expect(await screen.findByText(/Mudança agendada para|Tudo bem/)).toBeTruthy();
    cleanup();
    const later=setup({state:"prepared",api:true,progress:{operation:"start",phase:"verified",startedAt:1,finishedAt:2}});
    fireEvent.click(await screen.findByRole("button",{name:"Deixar para depois"}));
    expect(await screen.findByText("Tudo bem, fica para depois")).toBeTruthy();
    expect(later.call.mock.calls.every(c=>c[0]==="status")).toBe(true);
  });
  it("na hora agendada pede a senha e só então ativa, com a confirmação do sistema",async()=>{
    const {call}=setup({state:"prepared",api:true,schedule:{owner:"owner",at:Date.now()-1000},progress:{operation:"start",phase:"verified",startedAt:1,finishedAt:2}});
    expect(await screen.findByText("Mudar para o modo sem internet")).toBeTruthy();
    const go=screen.getByRole("button",{name:"Mudar agora"}) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fillPassword();
    fireEvent.click(go);
    await waitFor(()=>expect(call).toHaveBeenCalledWith("activate",{owner:"owner",token:"session",password:"senha-de-laboratorio"}));
    expect(await screen.findByRole("button",{name:"Reiniciar agora"})).toBeTruthy();
    await waitFor(()=>expect(call).toHaveBeenCalledWith("unschedule",{owner:"owner"}));
  });
  it("instalação parcial não é recriada",async()=>{
    setup({state:"partial"});
    expect(await screen.findByText("Este computador precisa de revisão")).toBeTruthy();
    expect(screen.queryByRole("button",{name:"Começar"})).toBeNull();
  });
  it("termos técnicos só aparecem em Detalhes técnicos, recolhido",async()=>{
    setup({state:"prepared",api:true});
    await screen.findByText("Detalhes técnicos");
    const details=document.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.textContent).toMatch(/PostgreSQL/);
    expect(visibleText()).not.toMatch(/PostgreSQL|API|LAN|\\HouseMix/);
  });
  it("nenhum botão apagado sem o motivo ao lado",async()=>{
    setup({disks:[]});
    expect(await screen.findByText(/Nenhum disco deste computador tem/)).toBeTruthy();
    const disabled=[...document.querySelectorAll("button:disabled")].filter(b=>!b.closest("details"));
    expect(disabled.length).toBeGreaterThan(0);
    for(const button of disabled)expect(button.parentElement?.querySelector("[data-testid=blocked-reason]")?.textContent).toBeTruthy();
  });
  it("1.0.116: cópia liberada, mudança final travada: o fim mostra só o aviso, sem Agendar nem Mudar agora",async()=>{
    const {call}=setup({state:"prepared",api:true,switchAllowed:false,progress:{operation:"start",phase:"verified",rows:10,files:2,startedAt:1,finishedAt:2}});
    expect(await screen.findByText("Tudo copiado e conferido")).toBeTruthy();
    expect(screen.getByText("Mudança final: em breve. Sua internet está normal e não há nada para fazer aqui.")).toBeTruthy();
    expect(screen.queryByRole("button",{name:"Agendar mudança"})).toBeNull();
    expect(screen.queryByRole("button",{name:"Deixar para depois"})).toBeNull();
    expect(screen.queryByRole("button",{name:"Mudar agora"})).toBeNull();
    expect(call).not.toHaveBeenCalledWith("schedule",expect.anything());
    expect(call).not.toHaveBeenCalledWith("activate",expect.anything());
  });
  it("1.0.116: um agendamento antigo vencido não abre a mudança enquanto ela está travada",async()=>{
    const {call}=setup({state:"prepared",api:true,switchAllowed:false,schedule:{owner:"owner",at:Date.now()-1000},progress:{operation:"start",phase:"verified",startedAt:1,finishedAt:2}});
    expect(await screen.findByText("Mudança final: em breve. Sua internet está normal e não há nada para fazer aqui.")).toBeTruthy();
    expect(screen.queryByText("Mudar para o modo sem internet")).toBeNull();
    expect(screen.queryByRole("button",{name:"Mudar agora"})).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Cancelar o agendamento anterior"}));
    await waitFor(()=>expect(call).toHaveBeenCalledWith("unschedule",expect.anything()));
  });
  it("1.0.116: com a mudança travada, criar a senha e copiar continuam disponíveis",async()=>{
    localStorage.setItem("hmd-plan-a-backup-confirmed:owner","1");
    const {call}=setup({state:"prepared",api:true,password:false,switchAllowed:false});
    expect(await screen.findByText("Crie a senha local")).toBeTruthy();
    fillPassword("senha-nova-local");
    fireEvent.click(screen.getByRole("button",{name:"Começar"}));
    await waitFor(()=>expect(call).toHaveBeenCalledWith("start",expect.objectContaining({password:"senha-nova-local"})));
    expect(await screen.findByText("Mudança final: em breve. Sua internet está normal e não há nada para fazer aqui.")).toBeTruthy();
  });
  it("banco se recuperando de um desligamento: explica e não oferece corrigir",async()=>{
    localStorage.setItem("hmd-plan-a-backup-confirmed:owner","1");
    setup({state:"prepared",api:false},{server:{phase:"recovering",message:"O banco está se recuperando de um desligamento. Isso pode levar alguns minutos."}});
    expect(await screen.findByText("O banco está se recuperando de um desligamento. Isso pode levar alguns minutos.")).toBeTruthy();
    expect(screen.queryByRole("button",{name:"Corrigir agora"})).toBeNull();
    expect(screen.queryByText("O banco deste computador não ligou.")).toBeNull();
  });
});
