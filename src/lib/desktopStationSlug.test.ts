import {it,expect,vi} from "vitest";
import {webcrypto} from "node:crypto";
import {xmlPathHashes} from "../../vite-plugins/privateStationData";
import {desktopStationSlug} from "./desktopStationSlug";
it("recupera a pasta histórica apenas para a emissora correspondente",async()=>{
  vi.stubGlobal("crypto",webcrypto);
  try {
  const hashes=xmlPathHashes('const CLIENT_ACCOUNTS=[{id:"owner",slug:"radiofm"}]');
  expect(await desktopStationSlug("owner","Rádio FM 99.1",hashes)).toBe("radiofm");
  expect(await desktopStationSlug("owner","radiofm991",hashes)).toBe("radiofm");
  expect(await desktopStationSlug("another","radiofm991",hashes)).toBe("radiofm991");
  expect(await desktopStationSlug("owner","segunda FM 91.1",hashes)).toBe("segundafm911");
  } finally { vi.unstubAllGlobals(); }
});
