import {it,expect,vi} from "vitest";
import {renderHook,waitFor} from "@testing-library/react";
import {useUserSlug} from "./useUserSlug";
const read=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/clientAuthAccounts",()=>({findClientAccountById:()=>null,findClientAccountByEmail:()=>null}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>({select:()=>({eq:()=>({maybeSingle:read})})})}}));
it("mantém XML sem internet, isola contas e descarta resposta atrasada", async()=>{
  vi.stubGlobal("houseMixDesktop",{});
  const key="housemix:local-xml-slug:second";
  localStorage.setItem(key,"studiofm");
  let finish!:(value:unknown)=>void;
  read.mockReturnValueOnce(new Promise(resolve=>{finish=resolve})).mockResolvedValue({error:{message:"offline"}});
  const hook=renderHook((owner:string)=>useUserSlug(owner),{initialProps:"first"});
  try {
    hook.rerender("second");
    await waitFor(()=>expect(hook.result.current).toBe("studiofm"));
    finish({data:{nome:"First"}});
    await new Promise(resolve=>setTimeout(resolve,0));
    expect(hook.result.current).toBe("studiofm");
    expect(read).toHaveBeenCalledTimes(1);
    hook.rerender("third");
    await waitFor(()=>expect(read).toHaveBeenCalledTimes(2));
    expect(hook.result.current).toBeNull();
  } finally {hook.unmount();localStorage.removeItem(key);vi.unstubAllGlobals();}
});
