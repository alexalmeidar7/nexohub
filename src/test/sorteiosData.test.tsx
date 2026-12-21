import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { createLocalTableClient } from "@/lib/localTableClient";
import { sorteiosLocalTables, LocalSorteiosData, SorteioImage, sorteiosMirror } from "@/lib/sorteiosData";

vi.mock("@/integrations/supabase/client", () => ({ supabase: new Proxy({}, { get() { throw new Error("cloud must not be used"); } }) }));
const OWNER = "00000000-0000-4000-8000-0000000000aa";
const PREMIO = "00000000-0000-4000-8000-0000000000a1";
const OUVINTE = "00000000-0000-4000-8000-0000000000c1";
type Stored = { id: string; version: number; inactive: boolean; data: Record<string, unknown> };

function station(seed: Record<string, Stored[]>) {
  const store = new Map(Object.entries(seed).map(([domain, rows]) => [domain, new Map(rows.map(row => [row.id, row]))]));
  const saves: any[] = [];
  const request = vi.fn(async (operation: string, value: any) => {
    if (operation === "commercial-list") {
      const rows = [...(store.get(value)?.values() ?? [])].filter(row => !row.inactive).map(({ id, version, data }) => ({ id, version, data }));
      return { rows, canWrite: true, conflicts: 0, sourceCount: rows.length };
    }
    if (operation === "commercial-save") {
      saves.push(value);
      const rows = store.get(value.domain) ?? new Map();
      store.set(value.domain, rows);
      const current = rows.get(value.id);
      const next = { id: value.id, version: value.expectedVersion + 1, inactive: value.inactive, data: value.inactive ? current!.data : { ...(current?.data ?? {}), ...value.data } };
      rows.set(value.id, next);
      return { id: next.id, version: next.version, data: next.data };
    }
    if (operation === "list") return { programs: [{ id: "00000000-0000-4000-8000-000000000001", data: { nome: "Manhã" } }] };
    if (operation === "media") return "data:image/png;base64,AAAA";
    throw new Error("unexpected " + operation);
  });
  return { request: request as any, saves, store };
}

describe("Plano A · sorteios no banco local", () => {
  it("lê prêmios e ouvintes, grava com versão e exclui de forma lógica", async () => {
    const { request, saves, store } = station({
      "sorteio-premios": [{ id: PREMIO, version: 1, inactive: false, data: { nome: "Kit", quantidade_estoque: 3, dias_validade: 7, ativo: true } }],
      ouvintes: [{ id: OUVINTE, version: 1, inactive: false, data: { nome: "Ouvinte Teste", pontuacao: 10 } }],
    });
    const db = createLocalTableClient(request, OWNER, sorteiosLocalTables(async () => [{ id: "00000000-0000-4000-8000-000000000001", data: { nome: "Manhã" } }])) as any;
    const premios = await db.from("sorteio_premios").select("*").order("created_at", { ascending: false });
    expect(premios.data[0].nome).toBe("Kit");
    expect((await db.from("ouvintes").select("id, nome").order("pontuacao", { ascending: false })).data[0].nome).toBe("Ouvinte Teste");
    // estoque: update com versão esperada
    expect((await db.from("sorteio_premios").update({ quantidade_estoque: 2 }).eq("id", PREMIO)).error).toBeNull();
    expect(saves[0]).toMatchObject({ domain: "sorteio-premios", id: PREMIO, expectedVersion: 1, inactive: false, data: { quantidade_estoque: 2 } });
    // novo sorteio
    const draw = await db.from("sorteio_sorteios").insert({ user_id: OWNER, premio_id: PREMIO, nome_ganhador: "Fulano", entrega_token: "t" }).select("*").single();
    expect(draw.error).toBeNull();
    expect(draw.data.nome_ganhador).toBe("Fulano");
    expect(saves.at(-1).data.user_id).toBeUndefined();
    // ouvintes nunca são gravados pelo Plano A
    const before = saves.length;
    await db.from("ouvintes").update({ pontuacao: 99 }).eq("id", OUVINTE);
    expect(saves.length).toBe(before);
    // exclusão = revisão inativa; nada some do banco
    await db.from("sorteio_premios").delete().eq("id", PREMIO);
    expect(saves.at(-1)).toMatchObject({ domain: "sorteio-premios", id: PREMIO, inactive: true });
    expect(store.get("sorteio-premios")!.get(PREMIO)!.data.nome).toBe("Kit");
    // programas vêm do banco local
    expect(((await db.from("programas").select("*").order("nome")).data as any[])[0].nome).toBe("Manhã");
  });

  it("imagem do prêmio é resolvida pela API local e desliga o espelho do navegador", async () => {
    const { request } = station({});
    const hash = "a".repeat(64);
    render(<LocalSorteiosData request={request} ownerId={OWNER}><SorteioImage src={`/__housemix_program_media/${hash}`} alt="Prêmio" /></LocalSorteiosData>);
    expect(sorteiosMirror.enabled).toBe(false);
    await waitFor(() => expect((screen.getByAltText("Prêmio") as HTMLImageElement).src).toBe("data:image/png;base64,AAAA"));
    expect(request).toHaveBeenCalledWith("media", hash);
  });
});
