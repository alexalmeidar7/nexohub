// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({supabase:{}}));
import { applyLocalOnAirXml, selectLocalProgram, startLocalOnAir } from "./desktopLocalOnAir";
it("troca o PNG incorporado nos dois XMLs a partir da grade em cache", async()=>{
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-18T09:59:58Z"));
  const key="housemix:local-on-air:v1:station";
  const programs=[["a","04:00","06:59:59"],["b","07:00:02","08:00"]].map(([id,start,end])=>({
    ...program(id,start,end,["Sexta"]),selo:"data:image/png;base64,"+btoa(id)
  }));
  localStorage.setItem(key,JSON.stringify({programs,groups:[],tvs:[]}));
  const files:Record<string,string>={};
  const desktop={
    saveLocalImage:async(_:string,data:ArrayBuffer)=>"file:///selos/"+String.fromCharCode(new Uint8Array(data)[0])+".png",
    getCachedImageFileUrl:async(url:string)=>url
  };
  const live=startLocalOnAir(desktop as unknown as NonNullable<Window["houseMixDesktop"]>,"station","fm",async file=>{
    files[file]=applyLocalOnAirXml("<xml><programa_logo/><programa_atual_logo_url/></xml>","fm",file);
  });
  try {
    for (const [id,elapsed] of [["a",100],["b",4000]] as const){
      await vi.advanceTimersByTimeAsync(elapsed);
      expect(files["broadcast.xml"]).toContain("<programa_logo>file:///selos/"+id+".png</programa_logo>");
      expect(files["geral.xml"]).toContain("<programa_atual_logo_url>file:///selos/"+id+".png</programa_atual_logo_url>");
    }
  } finally {live.stop();vi.useRealTimers();localStorage.removeItem(key);}
});
it("atualiza roteiro e selo na transição local mesmo com intervalo sem programa", async()=>{
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-18T09:59:58Z"));
  const key="housemix:local-on-air:v1:station";
  localStorage.setItem(key,JSON.stringify({programs:[program("a","04:00","06:59:59",["Sexta"]),program("b","07:00:02","08:00",["Sexta"])],groups:[],tvs:[]}));
  const change=vi.fn(),write=vi.fn(async (_file:string)=>true);
  const live=startLocalOnAir({} as NonNullable<Window["houseMixDesktop"]>,"station","fm",write,change);
  try {
    await vi.advanceTimersByTimeAsync(3900);
    expect(change).not.toHaveBeenCalled();
    write.mockClear();
    await vi.advanceTimersByTimeAsync(2000);
    expect(change).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith("broadcast.xml");
    expect(write).toHaveBeenCalledWith("geral.xml");
  } finally {live.stop();vi.useRealTimers();localStorage.removeItem(key);}
});
const program = (id:string, inicio:string, fim:string, dias:string[]) => ({id,user_id:"station",nome:id,ativo:true,estudio:"Estúdio FM",horario_inicio:inicio,horario_fim:fim,dias_semana:dias});
describe("grade local no ar", () => {
  it("troca exatamente no segundo de início, sem um minuto de espera", () => {
    const rows = [program("antes","10:00","11:00",["Sexta"]),program("depois","11:00","12:00",["Sexta"])];
    expect(selectLocalProgram(rows,Date.parse("2026-11-27T13:59:59Z"))?.id).toBe("antes");
    expect(selectLocalProgram(rows,Date.parse("2026-11-27T14:00:00Z"))?.id).toBe("depois");
  });
  it("mantém o programa iniciado no dia anterior após meia-noite", () => {
    expect(selectLocalProgram([program("madrugada","23:00","02:00",["Quinta"])],Date.parse("2026-11-27T03:00:00Z"))?.id).toBe("madrugada");
  });
  it("não usa programa do Podcast no FM", () => {
    const p = {...program("podcast","10:00","12:00",["Sexta"]),estudio:"Podcast"};
    expect(selectLocalProgram([p],Date.parse("2026-11-27T14:00:00Z"))).toBeNull();
  });
});
