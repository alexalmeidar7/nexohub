// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { prepareDesktopLogosXml } from "./desktopLogosXml";
const source = "https://example.supabase.co/storage/v1/object/public/xml-files/honda.png";
const local = "file:///C:/Program%20Files/House%20Mix%20Desktop/arquivos_locais/interativafm/imagens/logos/honda.png";
const xml = (url = source, name = "HONDA") => '<?xml version="1.0" encoding="UTF-8"?><estudio><programa_no_ar><nome>Super Play</nome><estudio>Estudio FM</estudio><patrocinador><nome>'+name+'</nome><logo_url>'+url+'</logo_url></patrocinador><atualizado_em>2026-12-04T17:27:44.129Z</atualizado_em></programa_no_ar></estudio>';
const bridge = () => ({getCachedImageFileUrl:vi.fn(async () => null as string | null),cacheImageFileUrl:vi.fn(async () => local as string | null)});
describe("HMD logos.xml", () => {
  it("materializes a missing sponsor image before returning XML", async () => {
    const desktop = bridge();
    const result = await prepareDesktopLogosXml(xml(), "interativafm", desktop);
    expect(result).toContain("<logo_url>"+local+"</logo_url>");
    expect(result).toContain("<nome>HONDA</nome>");
    expect(result).toContain("<nome>Super Play</nome>");
    expect(desktop.cacheImageFileUrl).toHaveBeenCalledWith(source,"logos","interativafm");
  });
  it("reuses a cached PNG without downloading it again", async () => {
    const desktop=bridge(); desktop.getCachedImageFileUrl.mockResolvedValue(local);
    expect(await prepareDesktopLogosXml(xml(),"interativafm",desktop)).toContain(local);
    expect(desktop.cacheImageFileUrl).not.toHaveBeenCalled();
  });
  it("rejects empty URL, malformed XML and failed or invalid cache instead of publishing blank sponsor", async () => {
    const desktop=bridge();
    await expect(prepareDesktopLogosXml(xml(""),"interativafm",desktop)).rejects.toThrow();
    await expect(prepareDesktopLogosXml("<invalid>","interativafm",desktop)).rejects.toThrow();
    desktop.cacheImageFileUrl.mockResolvedValue(null);
    await expect(prepareDesktopLogosXml(xml(),"interativafm",desktop)).rejects.toThrow();
    desktop.cacheImageFileUrl.mockResolvedValue(source);
    await expect(prepareDesktopLogosXml(xml(),"interativafm",desktop)).rejects.toThrow();
  });
  it("downloads the intentional blank placeholder when no sponsor is scheduled", async () => {
    const desktop=bridge();
    const blank=source.replace("honda.png","imgblanck.png");
    expect(await prepareDesktopLogosXml(xml(blank,""),"interativafm",desktop)).toContain(local);
    expect(desktop.cacheImageFileUrl).toHaveBeenCalledWith(blank,"logos","interativafm");
  });
});
