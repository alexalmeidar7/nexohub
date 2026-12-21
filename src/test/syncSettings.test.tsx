import {afterEach,describe,it,expect,vi} from "vitest";
import {render,fireEvent,screen,waitFor,cleanup} from "@testing-library/react";
import SyncDashboard from "@/components/sync/SyncDashboard";
import SyncErrors from "@/components/sync/SyncErrors";
import {reportCsv,formatBytes} from "@/components/sync/syncTelemetry";

vi.mock("@/integrations/supabase/client",()=>({supabase:new Proxy({},{get(){throw new Error("Supabase must not be used by the sync panel")}})}));
const original=window.houseMixDesktop;
afterEach(()=>{cleanup();vi.useRealTimers();Object.defineProperty(window,"houseMixDesktop",{configurable:true,value:original})});
const error={id:"00000000-0000-4000-8000-000000000001",occurredAt:"2026-12-20T13:00:00.000Z",name:"XML atrasado",module:"vmix",device:"vmix",
  status:"open",resolvedAt:null,delivery:"pending",deliveredAt:null};
const dashboard={generatedAt:"2026-12-21T12:00:00.000Z",month:"2026-12",health:{state:"ok",latencyMs:3},databaseBytes:52428800,
  today:{reads:1234,bytes:2048},errors:{open:1,pendingDelivery:1,latest:[error]},
  devices:[{id:"d1",kind:"principal",label:"Estúdio",reading:"/v1/music/state",lastSeenAt:"2026-12-21T12:00:00.000Z",state:"online",reads:1200,bytes:2000}],
  destinations:[{kind:"vmix",devices:1,lastSeenAt:"2026-12-21T12:00:00.000Z",state:"em_dia"},{kind:"app_tv",devices:0,lastSeenAt:null,state:"sem_uso"},
    {kind:"player",devices:0,lastSeenAt:null,state:"sem_uso"},{kind:"plano_b",devices:1,lastSeenAt:"2026-12-21T11:00:00.000Z",state:"atrasado"}],
  daily:[{day:"2026-12-20",reads:10,bytes:4096,errors:1,errorDay:true},{day:"2026-12-21",reads:1234,bytes:2048,errors:0,errorDay:false}],
  errorDays:["2026-12-20"]};
function mock(handler:(value:any)=>unknown){
  const call=vi.fn(async(operation:string,value:any)=>{if(operation!=="telemetry")throw Error("unexpected");return handler(value)});
  Object.defineProperty(window,"houseMixDesktop",{configurable:true,value:{localPrograms:call}});
  return call;
}
describe("Sincronização · Painel",()=>{
  it("mostra indicadores, quem usa o banco, destinos e erros lidos da API local",async()=>{
    mock(()=>dashboard);
    render(<SyncDashboard onConfigure={()=>{}}/>);
    expect(await screen.findByText("Saudável")).toBeTruthy();
    expect(screen.getAllByText("1.234").length).toBeGreaterThan(0);
    expect(screen.getByText("Estúdio")).toBeTruthy();
    expect(screen.getByText("Quem está usando o banco agora")).toBeTruthy();
    expect(screen.getByText("Atualiza a cada 5 s")).toBeTruthy();
    expect(screen.getAllByText("Em dia").length).toBe(1);
    expect(screen.getAllByText("Atrasado").length).toBe(1);
    expect(screen.getByText("Pendente de envio")).toBeTruthy();
    expect(screen.getByLabelText(/Dia 20: .*dia com erro/)).toBeTruthy();
  });
  it("relê a cada 5 s sem sobrepor leituras",async()=>{
    vi.useFakeTimers();
    const call=mock(()=>dashboard);
    render(<SyncDashboard onConfigure={()=>{}}/>);
    await vi.advanceTimersByTimeAsync(0);
    expect(call).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4900);
    expect(call).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(call).toHaveBeenCalledTimes(2);
  });
  it("sem banco local orienta para Configurar modo local",async()=>{
    mock(()=>{throw Error("local_programs_disabled")});
    const configure=vi.fn();
    render(<SyncDashboard onConfigure={configure}/>);
    fireEvent.click(await screen.findByText("Configurar modo local"));
    expect(configure).toHaveBeenCalled();
  });
});
describe("Sincronização · Erros",()=>{
  it("filtra por mês e marca como resolvido",async()=>{
    let rows=[error];
    const call=mock(value=>{
      if(value.op==="errors")return {errors:value.month==="2026-11"?[]:rows};
      if(value.op==="resolve"){rows=[{...error,status:"resolved",resolvedAt:"2026-12-21T12:00:00.000Z"}];return {resolved:true}}
    });
    render(<SyncErrors/>);
    fireEvent.click(await screen.findByText("Marcar resolvido"));
    expect(await screen.findByText("Resolvido")).toBeTruthy();
    expect(call).toHaveBeenCalledWith("telemetry",{op:"resolve",id:error.id});
    fireEvent.change(screen.getByLabelText("Mês"),{target:{value:"2026-11"}});
    await waitFor(()=>expect(call).toHaveBeenCalledWith("telemetry",{op:"errors",month:"2026-11"}));
    expect(await screen.findByText("Nenhum erro registrado.")).toBeTruthy();
  });
});
describe("Relatório do mês",()=>{
  it("gera CSV com uso diário e erros",()=>{
    const csv=reportCsv({month:"2026-12",usage:[{day:"2026-12-20",device:"d1",destination:"vmix",reads:3,bytes:10,errors:0}],errors:[error as any]});
    expect(csv.startsWith("\ufeffDia;Dispositivo;Destino")).toBe(true);
    expect(csv).toContain("2026-12-20;d1;vMix;3;10;0");
    expect(csv).toContain("XML atrasado;vmix;vmix;Pendente;Aberto");
    expect(formatBytes(52428800)).toBe("50 MB");
  });
});
