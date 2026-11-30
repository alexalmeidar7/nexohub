import { describe, expect, it } from "vitest";
import { readPairBrand, pairFallbackLogo } from "./pairBrand";
const pos="452ebd1e-61a0-42dd-bf80-231a3f426c83", inter="9cab6c46-c32a-4c19-94db-773dcfaf7632";
describe("mobile pairing brand",()=>{
  it("accepts legacy homeAccent",()=>expect(readPairBrand({userId:pos,empresa:{nome:"Positiva",logo:"/logo.png"},playerColors:{homeAccent:"#123456"}},"positivafm")?.color).toBe("#123456"));
  it("recovers known branding only after matching owner",()=>expect(readPairBrand({userId:inter,empresa:null},"interativafm")).toEqual({name:"Interativa FM 94.9",logo:"/logos/interativa.svg",color:"#242428"}));
  it("rejects mismatched radio and company",()=>{expect(readPairBrand({userId:pos,empresa:{nome:"Positiva"}},"interativafm")).toBeNull();expect(readPairBrand({userId:pos,empresa:{user_id:inter}},"positivafm")).toBeNull();expect(pairFallbackLogo("interativafm",pos)).toBe("");});
  it("never invents an owner or accepts failed API",()=>{expect(readPairBrand({error:"fail",userId:pos},"positivafm")).toBeNull();expect(readPairBrand({},"positivafm")).toBeNull();});
  it("allows valid identity with absent image",()=>expect(readPairBrand({userId:pos,empresa:{nome:"Radio",logo:"javascript:alert(1)"}},"other")?.logo).toBe(""));
});
