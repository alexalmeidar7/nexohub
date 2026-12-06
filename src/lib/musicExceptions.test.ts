import { afterEach, beforeEach, expect, it, vi } from "vitest";

const upsert = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ upsert, select:()=>({eq:()=>({in:(_column:string,terms:string[])=>Promise.resolve({data:terms.map(termo=>({id:"db:"+termo,termo,capa_url:null,artista_url:null,background_url:null})),error:null})})}) }) },
}));

import { formatMusicExceptionTerms, readCachedMusicExceptions, combineMusicExceptionSources, getMusicExceptions, matchesMusicException, queueMusicExceptionTerms, syncQueuedMusicExceptionTerms } from "./musicExceptions";

beforeEach(() => {
  localStorage.clear();
  upsert.mockReset();
});
afterEach(() => vi.restoreAllMocks());

it("applies queued words offline and retries them as a single write on reconnect", async () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  queueMusicExceptionTerms("station-a", ["vinheta", "vinheta", "comercial"]);
  await syncQueuedMusicExceptionTerms("station-a");
  expect(upsert).not.toHaveBeenCalled();
  expect(matchesMusicException(await getMusicExceptions("station-a"), null, "Vinheta da rádio")?.termo).toBe("vinheta");
  expect(await getMusicExceptions("station-b")).toEqual([]);

  online.mockReturnValue(true);
  upsert.mockResolvedValueOnce({ error: new Error("backend down") }).mockResolvedValueOnce({ error: null });
  await expect(syncQueuedMusicExceptionTerms("station-a")).rejects.toThrow("backend down");
  await Promise.all([syncQueuedMusicExceptionTerms("station-a"), syncQueuedMusicExceptionTerms("station-a")]);
  expect(upsert).toHaveBeenCalledTimes(2);
  expect(upsert).toHaveBeenLastCalledWith(
    [{ user_id: "station-a", termo: "vinheta" }, { user_id: "station-a", termo: "comercial" }],
    { onConflict: "user_id,termo", ignoreDuplicates: true },
  );
});

it("combines table, legacy and offline terms without losing metadata or duplicating case variants",()=>{
 const row={id:"db",termo:"REAL",capa_url:"cover",artista_url:null,background_url:null};
 const result=combineMusicExceptionSources([row],"real, EBS, ",["ebs","vinheta"]);
 expect(result.map(r=>r.termo)).toEqual(["REAL","ebs","vinheta"]);
 expect(result[0]).toEqual(row);
});


it("reabre com os mesmos termos, inclusive depois de confirmar o armazenamento", async()=>{
  vi.spyOn(navigator,"onLine","get").mockReturnValue(true);
  upsert.mockResolvedValue({error:null});
  queueMusicExceptionTerms("station-a",["BOM DIA", "bom dia", "EBS"]);
  expect(formatMusicExceptionTerms(readCachedMusicExceptions("station-a"))).toBe("BOM DIA, EBS");
  await syncQueuedMusicExceptionTerms("station-a");
  const reopened=readCachedMusicExceptions("station-a");
  expect(formatMusicExceptionTerms(reopened)).toBe("BOM DIA, EBS");
  expect(reopened.every(row=>row.id.startsWith("db:"))).toBe(true);
  expect(formatMusicExceptionTerms(readCachedMusicExceptions("station-b"))).toBe("");
});
