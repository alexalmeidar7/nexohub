import { describe, it, expect, vi } from "vitest";
import { createLocalTableClient } from "@/lib/localTableClient";
import { vmixLocalTables, STATION_SETTINGS_ID } from "@/lib/vmixData";

vi.mock("@/integrations/supabase/client", () => ({ supabase: new Proxy({}, { get() { throw new Error("cloud must not be used"); } }) }));
const OWNER = "00000000-0000-4000-8000-0000000000aa";
type Stored = { id: string; version: number; inactive: boolean; data: Record<string, unknown> };

function station(seed: Record<string, Stored[]> = {}) {
  const store = new Map(Object.entries(seed).map(([domain, rows]) => [domain, new Map(rows.map(row => [row.id, row]))]));
  const saves: Record<string, unknown>[] = [];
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
      if ((current?.version ?? 0) !== value.expectedVersion) throw new Error("commercial_version_conflict");
      const next = { id: value.id, version: value.expectedVersion + 1, inactive: value.inactive, data: value.inactive ? current!.data : { ...(current?.data ?? {}), ...value.data } };
      rows.set(value.id, next);
      return { id: next.id, version: next.version, data: next.data };
    }
    throw new Error("unexpected " + operation);
  });
  return { request: request as any, saves, store };
}
const program = { id: "00000000-0000-4000-8000-000000000001", nome: "Manhã", estudio: "FM", deleted_at: null, horario_inicio: "06:00:00" };
const button = (id: string, nome: string, estudio: string, created_at: string): Stored =>
  ({ id, version: 1, inactive: false, data: { nome, estudio, commands: [{ fn: "Cut" }], created_at } });

describe("Plano A · cliente local das tabelas do vMix", () => {
  it("lê com filtros, ordem e maybeSingle", async () => {
    const { request } = station({ "vmix-buttons": [button("00000000-0000-4000-8000-0000000000b2", "B", "FM", "2026-02"), button("00000000-0000-4000-8000-0000000000b1", "A", "TV", "2026-01")] });
    const db = createLocalTableClient(request, OWNER, vmixLocalTables(() => [program]));
    const { data } = await db.from("custom_vmix_buttons").select("*").eq("user_id", OWNER).order("created_at");
    expect((data as any[]).map(row => row.nome)).toEqual(["A", "B"]);
    expect((data as any[])[0].user_id).toBe(OWNER);
    const one = await db.from("custom_vmix_buttons").select("*").eq("id", "00000000-0000-4000-8000-0000000000b2").maybeSingle();
    expect((one.data as any).nome).toBe("B");
    expect((await db.from("custom_vmix_buttons").select("*").eq("user_id", "outro")).data).toEqual([]);
    const programs = await db.from("programas").select("id, nome").eq("user_id", OWNER).is("deleted_at", null).order("horario_inicio");
    expect((programs.data as any[])[0].nome).toBe("Manhã");
  });
  it("grava com versão, sem campos de identidade, e exclui de forma lógica", async () => {
    const { request, saves, store } = station();
    const db = createLocalTableClient(request, OWNER, vmixLocalTables(() => [program]));
    const inserted = await db.from("custom_vmix_buttons").insert({ user_id: OWNER, nome: "Vinheta", commands: [{ fn: "Cut" }], estudio: "FM", created_at: "x" }).select().single();
    expect(inserted.error).toBeNull();
    const id = (inserted.data as any).id as string;
    expect(saves[0]).toMatchObject({ domain: "vmix-buttons", expectedVersion: 0, inactive: false, data: { nome: "Vinheta", estudio: "FM" } });
    expect(Object.keys((saves[0] as any).data)).not.toContain("user_id");
    await db.from("custom_vmix_buttons").update({ nome: "Vinheta 2" }).eq("id", id);
    expect(saves[1]).toMatchObject({ expectedVersion: 1, data: { nome: "Vinheta 2" } });
    const removed = await db.from("custom_vmix_buttons").delete().eq("id", id).eq("user_id", OWNER).select("id").maybeSingle();
    expect((removed.data as any).id).toBe(id);
    expect(saves[2]).toMatchObject({ expectedVersion: 2, inactive: true, data: null });
    expect(store.get("vmix-buttons")!.get(id)!.data.nome).toBe("Vinheta 2");
  });
  it("não grava revisão para o cache de estado do vMix", async () => {
    const { request, saves } = station({ "vmix-connections": [{ id: "00000000-0000-4000-8000-0000000000c1", version: 1, inactive: false, data: { name: "Estúdio", url: "http://10.0.0.2:8088" } }] });
    const db = createLocalTableClient(request, OWNER, vmixLocalTables(() => []));
    const result = await db.from("vmix_connections").update({ last_state: { active: 1 }, last_inputs: [], ndi_sources: [], last_synced_at: "now" })
      .eq("id", "00000000-0000-4000-8000-0000000000c1").eq("user_id", OWNER);
    expect(result.error).toBeNull();
    expect(saves).toHaveLength(0);
  });
  it("upsert de preset cria e depois atualiza; programas não são editados pelo vMix", async () => {
    const { request, saves } = station();
    const db = createLocalTableClient(request, OWNER, vmixLocalTables(() => [program]));
    await db.from("preset_commands").insert({ user_id: OWNER, programa_id: program.id, commands: [{ fn: "Fade" }], custom_horario: null });
    const existing = await db.from("preset_commands").select("id").eq("user_id", OWNER).eq("programa_id", program.id).maybeSingle();
    await db.from("preset_commands").update({ commands: [] }).eq("id", (existing.data as any).id);
    expect(saves.map((save: any) => [save.domain, save.expectedVersion])).toEqual([["vmix-presets", 0], ["vmix-presets", 1]]);
    expect((await db.from("programas").update({ nome: "x" }).eq("id", program.id)).error).toBeNull();
    expect(saves).toHaveLength(2);
  });
  it("tabela fora do Plano A responde com erro, sem nuvem", async () => {
    const { request } = station();
    const db = createLocalTableClient(request, OWNER, vmixLocalTables(() => []));
    const result = await db.from("redes_sociais").select("*");
    expect(result.error?.message).toMatch(/indisponível no Plano A/);
    expect(request).not.toHaveBeenCalled();
  });

  it("user_settings é um registro único: upsert por user_id, gravações em fila e sem revisão quando nada muda", async () => {
    const { request, saves, store } = station();
    const db = createLocalTableClient(request, OWNER, vmixLocalTables(() => [program]));
    expect((await db.from("user_settings").select("vmix_shortcuts").eq("user_id", OWNER).maybeSingle()).data).toBeNull();
    const [a, b] = await Promise.all([
      db.from("user_settings").upsert({ user_id: OWNER, vmix_shortcuts: { "1": "F1" } }, { onConflict: "user_id" }),
      db.from("user_settings").upsert({ user_id: OWNER, vmix_input_mapping: { b: 2, a: 1 } }, { onConflict: "user_id" }),
    ]);
    expect(a.error).toBeNull();
    expect(b.error).toBeNull();
    expect([...store.get("station-settings")!.keys()]).toEqual([STATION_SETTINGS_ID]);
    const saved = store.get("station-settings")!.get(STATION_SETTINGS_ID)!;
    expect(saved.version).toBe(2);
    expect(saved.data).toEqual({ vmix_shortcuts: { "1": "F1" }, vmix_input_mapping: { b: 2, a: 1 } });
    await db.from("user_settings").upsert({ user_id: OWNER, vmix_input_mapping: { a: 1, b: 2 } }, { onConflict: "user_id" });
    expect(saves).toHaveLength(2);
    const { data } = await db.from("user_settings").select("vmix_shortcuts, vmix_input_mapping").eq("user_id", OWNER).maybeSingle();
    expect((data as any).vmix_shortcuts).toEqual({ "1": "F1" });
  });
});
