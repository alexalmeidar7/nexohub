import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {CLIENT_ACCOUNTS} from "@/lib/clientAuthAccounts";
import {desktopStationSlug} from "@/lib/desktopStationSlug";
import {resolveStationAccounts} from "@/lib/sessionStationAccount";
import {xmlPathHashes} from "../../vite-plugins/privateStationData";

// The official build ships no catalogue: the XML folder must come out the same from the
// 1.0.104 path (owner id + empresa_config name or cached folder) and from the session account.
const suffixes:Record<string,string>={};
const hashes=xmlPathHashes(readFileSync("src/lib/clientAuthAccounts.ts","utf8"),suffixes);
const main=CLIENT_ACCOUNTS.find(c=>c.slug==="positivafm"&&!c.parentUserId)!;
const subs=CLIENT_ACCOUNTS.filter(c=>c.parentUserId===main.id);
const slug=(owner:string,name:string)=>desktopStationSlug(owner,name,hashes);

describe("pasta do XML da Positiva no build oficial",()=>{
  it("1.0.104 (nome ou pasta em cache) e conta da sessão chegam a positivafm",async()=>{
    expect(await slug(main.id,main.nome)).toBe("positivafm");
    expect(await slug(main.id,"positivafm")).toBe("positivafm");
    const session=await resolveStationAccounts({id:main.id,email:main.email},
      {subUser:async()=>null,stationName:async()=>main.nome,slug});
    expect(session?.[0].slug).toBe("positivafm");
  });
  it("o espelho continua positivafm991",()=>{
    const hash=createHash("sha256").update(main.id.toLowerCase()+"/positivafm").digest("hex");
    expect(hashes).toContain(hash);
    expect("positivafm"+suffixes[hash]).toBe("positivafm991");
  });
  it("a Interativa grava uma única pasta, sem espelho",async()=>{
    const interativa=CLIENT_ACCOUNTS.find(c=>c.slug==="interativafm"&&!c.parentUserId)!;
    const hash=createHash("sha256").update(interativa.id.toLowerCase()+"/interativafm").digest("hex");
    expect(hashes).toContain(hash);
    expect(suffixes[hash]).toBeUndefined();
    expect(Object.keys(suffixes)).toEqual([createHash("sha256").update(main.id.toLowerCase()+"/positivafm").digest("hex")]);
    expect(await slug(interativa.id,interativa.nome)).toBe("interativafm");
  });
  it("subcontas (OPEC) usam a pasta da conta principal",async()=>{
    expect(subs.length).toBeGreaterThan(0);
    for(const sub of subs){
      const session=await resolveStationAccounts({id:sub.id,email:sub.email},
        {subUser:async()=>({parent_user_id:main.id,ativo:true,allowed_modules:null}),stationName:async()=>main.nome,slug});
      expect(session?.map(r=>r.slug)).toEqual(["positivafm","positivafm"]);
    }
  });
});
