import {describe,expect,it} from "vitest";
import {stripStationCatalogues} from "../../vite-plugins/privateStationData";

describe("legacy build without embedded station records",()=>{
  it("excludes account defaults only from the isolated web build",()=>{
    const id="D:/project/src/lib/clientAuthAccounts.ts";
    const source='const CLIENT_ACCOUNTS=["private"], POSITIVA_USER_ID="private", POSITIVA_TESTEMUNHAIS_IDS=new Set(["private"]);';
    expect(stripStationCatalogues(source,id,true)).not.toContain("private");
    expect(stripStationCatalogues(source,id)).toBeUndefined();
  });
  it("removes the fallback and preserves the live resolver",()=>{
    const code='export const DEFAULT_STATION_DATA: Record<string,unknown> = {old:"private"}; export const read = () => server.list()';
    expect(stripStationCatalogues(code,"D:/project/src/lib/houseMixProgramasService.ts"))
      .toBe('export const DEFAULT_STATION_DATA: Record<string,unknown> = {}; export const read = () => server.list()');
  });
  it("rejects renamed collections and leaves unrelated files alone",()=>{
    expect(()=>stripStationCatalogues("export const OTHER = []","D:/project/src/lib/stationParticipantesData.ts")).toThrow();
    expect(stripStationCatalogues("export const OTHER = []","D:/project/src/lib/another.ts")).toBeUndefined();
  });
});
