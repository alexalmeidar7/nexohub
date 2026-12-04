// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { BLANK_LOGO_URL, eligibleLocalLogos, startDesktopLogoRotation, type LogoSnapshot } from "./desktopLogosXml";
const owner = "station";
const time = Date.parse("2026-12-04T17:27:44Z");
const source = (id:string) => "https://example.supabase.co/storage/v1/object/public/logos/"+id+".png";
const local = (id:string) => "file:///C:/House%20Mix/imagens/logos/"+id+".png";
const program = {id:"super",user_id:owner,nome:"Super Play",ativo:true,estudio:"Estudio FM",dias_semana:["Sexta"],horario_inicio:"12:00:00",horario_fim:"15:00:00"};
const logo = (id:string, patch:Partial<LogoSnapshot["logos"][number]>={}) => ({id,user_id:owner,nome:id,logo_url:source(id),programa_id:"super",data_final:"2026-12-04",created_at:"2026-01-01",ativo:true,excluido:false,...patch});
const snapshot:LogoSnapshot={programs:[program],logos:[logo("HONDA"),logo("B"),logo("expired",{data_final:"2026-12-03"}),logo("other",{programa_id:"other"}),logo("foreign",{user_id:"foreign"}),logo("removed",{excluido:true}),logo("inactive",{ativo:false})]};
const bridge = () => ({
  getCachedImageFileUrl:vi.fn(async (url:string) => url===BLANK_LOGO_URL?local("blank"):null as string|null),
  cacheImageFileUrl:vi.fn(async (url:string) => local(url.split("/").pop()!.replace(".png","")) as string|null),
  saveLocalImage:vi.fn(async()=> "housemix-local://asset/station/imagens/logos/blank.png"),
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();localStorage.clear();});
describe("HMD local sponsor rotation",()=>{
  it("uses only active, unexpired logos linked to the current FM program and station",()=>{
    expect(eligibleLocalLogos(snapshot,owner,time).logos.map(l=>l.id)).toEqual(["B","HONDA"]);
    expect(eligibleLocalLogos(snapshot,owner,time+3600000).logos).toEqual([]);
  });
  it("rotates every seven seconds without additional cloud reads and works offline",async()=>{
    vi.useFakeTimers();vi.setSystemTime(time);
    vi.spyOn(navigator,"onLine","get").mockReturnValue(true);
    const desktop=bridge(),load=vi.fn(async()=>snapshot),write=vi.fn(async(_xml:string)=>"logos.xml");
    const rotation=startDesktopLogoRotation({desktop:desktop as any,owner,slug:"station",load,write,warn:vi.fn()});
    await vi.advanceTimersByTimeAsync(0);
    const first=write.mock.calls.at(-1)![0];
    expect(first).toContain(local("B"));
    expect(first).toContain("Super Play");
    expect(load).toHaveBeenCalledTimes(1);
    vi.spyOn(navigator,"onLine","get").mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(6999);
    expect(write.mock.calls.at(-1)![0]).toBe(first);
    await vi.advanceTimersByTimeAsync(1);
    expect(write.mock.calls.at(-1)![0]).toContain(local("HONDA"));
    await vi.advanceTimersByTimeAsync(7000);
    expect(write.mock.calls.at(-1)![0]).toContain(local("B"));
    expect(load).toHaveBeenCalledTimes(1);
    rotation.stop();
  });
  it("writes the local transparent PNG with no sponsor, including a fresh offline installation",async()=>{
    vi.useFakeTimers();vi.setSystemTime(time);
    vi.spyOn(navigator,"onLine","get").mockReturnValue(false);
    const desktop=bridge();
    desktop.getCachedImageFileUrl.mockImplementation(async url=>url.startsWith("housemix-local:")?local("blank"):null);
    const load=vi.fn(async()=>snapshot),write=vi.fn(async(_xml:string)=>"logos.xml");
    const rotation=startDesktopLogoRotation({desktop:desktop as any,owner,slug:"station",load,write,warn:vi.fn()});
    await vi.advanceTimersByTimeAsync(0);
    expect(write.mock.calls.at(-1)![0]).toContain("<logo_url>"+local("blank")+"</logo_url>");
    expect(desktop.saveLocalImage).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();
    expect(desktop.cacheImageFileUrl).not.toHaveBeenCalled();
    rotation.stop();
  });
  it("never publishes a missing or remote logo, recovers only after the PNG is local",async()=>{
    vi.useFakeTimers();vi.setSystemTime(time);
    vi.spyOn(navigator,"onLine","get").mockReturnValue(true);
    const desktop=bridge();
    desktop.cacheImageFileUrl.mockResolvedValueOnce(null).mockResolvedValueOnce(local("HONDA"));
    const write=vi.fn(async(_xml:string)=>"logos.xml"),warn=vi.fn();
    const rotation=startDesktopLogoRotation({desktop:desktop as any,owner,slug:"station",load:async()=>snapshot,write,warn});
    await vi.advanceTimersByTimeAsync(0);
    expect(write.mock.calls.every(([xml])=>xml.includes("file:///")&&!xml.includes("https://")&&!xml.includes("<logo_url/>"))).toBe(true);
    expect(warn).toHaveBeenCalled();
    rotation.stop();
  });
});
