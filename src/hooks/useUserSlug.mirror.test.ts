import {it,expect,vi} from "vitest";
import {renderHook} from "@testing-library/react";
import {useUserSlug} from "./useUserSlug";

const slugCall=vi.hoisted(()=>vi.fn(async(_owner:string,name:string)=>name));
const account=vi.hoisted(()=>({id:"0b9f6c3e-1111-4222-8333-944455556666",slug:"stationfm",nome:"Station FM 99,1"}));
vi.mock("@/lib/desktopStationSlug",()=>({desktopStationSlug:slugCall}));
vi.mock("@/lib/clientAuthAccounts",()=>({findClientAccountById:(id:string)=>id===account.id?account:null,findClientAccountByEmail:()=>null}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>{throw Error("no network read expected");}}}));

it("conta da sessão no Desktop mantém o slug e registra o espelho do XML sem nova consulta",()=>{
  vi.stubGlobal("houseMixDesktop",{});
  try {
    const hook=renderHook(()=>useUserSlug(account.id));
    expect(hook.result.current).toBe("stationfm");
    expect(slugCall).toHaveBeenCalledWith(account.id,"stationfm");
    hook.unmount();
  } finally {vi.unstubAllGlobals();}
});

it("fora do Desktop não chama desktopStationSlug",()=>{
  slugCall.mockClear();
  const hook=renderHook(()=>useUserSlug(account.id));
  expect(hook.result.current).toBe("stationfm");
  expect(slugCall).not.toHaveBeenCalled();
  hook.unmount();
});
