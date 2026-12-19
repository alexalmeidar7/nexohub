import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import type { User } from "@supabase/supabase-js";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn(() => { throw new Error("rede não usada neste teste"); }) },
}));

import { useSessionStationAccount } from "@/hooks/useSessionStationAccount";
import { CLIENT_ACCOUNTS, findClientAccountByEmail, findClientAccountById } from "@/lib/clientAuthAccounts";
import { useUserSlug } from "@/hooks/useUserSlug";
import { setSessionStationAccounts, type StationAccountSources } from "@/lib/sessionStationAccount";

// Contas fictícias, fora do catálogo embutido (como numa build oficial sem lista).
const OWNER = "0f0e0d0c-0b0a-4909-8807-060504030201";
const SUB = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const user = (id: string, email: string) => ({ id, email } as unknown as User);

function sources(over: Partial<StationAccountSources> = {}) {
  const calls = { subUser: 0, stationName: 0 };
  const s: StationAccountSources = {
    subUser: async id => { calls.subUser++; return id === SUB ? { parent_user_id: OWNER, ativo: true, allowed_modules: ["musica"] } : null; },
    stationName: async owner => { calls.stationName++; return owner === OWNER ? "Rádio Teste FM 99.9" : null; },
    slug: async () => "radiotestefm",
    ...over,
  };
  return { s, calls };
}

describe("identificação da emissora pelos dados da conta (HMD sem catálogo)", () => {
  beforeEach(() => {
    localStorage.clear();
    (window as unknown as { houseMixDesktop?: object }).houseMixDesktop = {};
  });
  afterEach(() => {
    cleanup();
    setSessionStationAccounts([]);
    delete (window as unknown as { houseMixDesktop?: object }).houseMixDesktop;
    localStorage.clear();
  });

  it("conta principal fora do catálogo passa a ser reconhecida pelo e-mail e pelo ID", async () => {
    expect(findClientAccountByEmail("operador@exemplo.com")).toBeNull();
    const { s } = sources();
    renderHook(() => useSessionStationAccount(user(OWNER, "Operador@Exemplo.com"), s));
    await waitFor(() => expect(findClientAccountByEmail("operador@exemplo.com")?.id).toBe(OWNER));
    expect(findClientAccountById(OWNER)?.slug).toBe("radiotestefm");
    expect(findClientAccountById(OWNER)?.nome).toBe("Rádio Teste FM 99.9");
  });

  it("subconta (tipo OPEC) aponta para a emissora principal e resolve a pasta", async () => {
    const { s } = sources();
    renderHook(() => useSessionStationAccount(user(SUB, "opec@exemplo.com"), s));
    await waitFor(() => expect(findClientAccountByEmail("opec@exemplo.com")?.parentUserId).toBe(OWNER));
    const sub = findClientAccountByEmail("opec@exemplo.com")!;
    expect(sub.isSubUser).toBe(true);
    expect(sub.allowedModules).toEqual(["musica"]);
    // Pela ID da principal vem a emissora, não a subconta.
    expect(findClientAccountById(OWNER)?.id).toBe(OWNER);
    const { result } = renderHook(() => useUserSlug(SUB));
    expect(result.current).toBe("radiotestefm");
  });

  it("sem rede, usa a última identificação válida guardada para a mesma conta", async () => {
    const first = sources();
    const a = renderHook(() => useSessionStationAccount(user(SUB, "opec@exemplo.com"), first.s));
    await waitFor(() => expect(findClientAccountByEmail("opec@exemplo.com")).not.toBeNull());
    a.unmount();
    setSessionStationAccounts([]);
    const offline = sources({ subUser: async () => { throw new Error("offline"); } });
    renderHook(() => useSessionStationAccount(user(SUB, "opec@exemplo.com"), offline.s));
    expect(findClientAccountByEmail("opec@exemplo.com")?.parentUserId).toBe(OWNER);
  });

  it("dados incompletos não inventam emissora", async () => {
    const { s, calls } = sources({ stationName: async () => null });
    renderHook(() => useSessionStationAccount(user(OWNER, "operador@exemplo.com"), s));
    await waitFor(() => expect(calls.subUser).toBe(1));
    await new Promise(r => setTimeout(r, 0));
    expect(findClientAccountByEmail("operador@exemplo.com")).toBeNull();
  });

  it("não consulta nada para contas do catálogo nem fora do HMD", async () => {
    const known = CLIENT_ACCOUNTS[0];
    const one = sources();
    renderHook(() => useSessionStationAccount(user(known.id, known.email), one.s));
    delete (window as unknown as { houseMixDesktop?: object }).houseMixDesktop;
    const two = sources();
    renderHook(() => useSessionStationAccount(user(OWNER, "operador@exemplo.com"), two.s));
    await new Promise(r => setTimeout(r, 0));
    expect(one.calls).toEqual({ subUser: 0, stationName: 0 });
    expect(two.calls).toEqual({ subUser: 0, stationName: 0 });
    expect(findClientAccountByEmail("operador@exemplo.com")).toBeNull();
  });
});
