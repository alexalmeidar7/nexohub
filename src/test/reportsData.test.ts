import { describe, it, expect, vi } from "vitest";
import { createLocalTableClient } from "@/lib/localTableClient";
import { reportsLocalTables } from "@/lib/reportsData";

vi.mock("@/integrations/supabase/client", () => ({ supabase: new Proxy({}, { get() { throw new Error("cloud must not be used"); } }) }));
const OWNER = "00000000-0000-4000-8000-0000000000aa";

describe("Plano A · relatórios no banco local", () => {
  it("lê promoções e programas, nunca grava e informa as tabelas sem equivalente local", async () => {
    const request: any = vi.fn(async (operation: string, value: any) => {
      if (operation === "commercial-list" && value === "promotions")
        return { canWrite: true, conflicts: 0, sourceCount: 1, rows: [{ id: "00000000-0000-4000-8000-000000000011", version: 1, data: { titulo: "Promo", created_at: "2026-12-01" } }] };
      if (operation === "commercial-list") throw new Error("invalid_commercial_domain");
      if (operation === "list") return { programs: [{ id: "00000000-0000-4000-8000-000000000001", data: { nome: "Manhã", horario_inicio: "06:00:00" } }] };
      throw new Error("unexpected " + operation);
    });
    const db = createLocalTableClient(request, OWNER, reportsLocalTables(async () => (await request("list")).programs, request)) as any;
    expect((await db.from("promocoes").select("*").eq("user_id", OWNER).order("created_at", { ascending: false })).data[0].titulo).toBe("Promo");
    expect((await db.from("programas").select("id, nome").eq("user_id", OWNER)).data[0].nome).toBe("Manhã");
    // A domain that this station's API does not serve yet is an error, not a crash, and does not fall back to the cloud.
    const missing = await db.from("sorteio_sorteios").select("*").eq("user_id", OWNER);
    expect(missing.error?.message).toMatch(/invalid_commercial_domain/);
    // Tables with no local equivalent are unavailable (the page shows the section as unavailable).
    expect((await db.from("vmix_button_interactions").select("*")).error?.message).toMatch(/indisponível no Plano A/);
    expect((await db.from("sub_users").select("*")).error).not.toBeNull();
    // Reports never write.
    await db.from("promocoes").update({ titulo: "x" }).eq("id", "00000000-0000-4000-8000-000000000011");
    expect(request.mock.calls.some(([operation]: [string]) => operation === "commercial-save")).toBe(false);
  });
});
