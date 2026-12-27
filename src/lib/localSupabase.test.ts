import { afterEach, expect, it, vi } from "vitest";
import { installLocalSupabase, localMediaReference, presenterRecord, scriptSummary } from "./localSupabase";
const sha = "a".repeat(64), ref = "/__housemix_program_media/" + sha;
afterEach(() => localStorage.clear());
it("keeps the complete script and a summary for the ticker and geral.xml", () => {
  const row = { programa_nome: "Jornal", estudio: "Estúdio FM", data_programa: "2026-12-24", horario: "07:00:00", conteudo_html: "<p>A</p><p>B</p>", participantes: "{\"blocos\":[]}", id: "x", user_id: "y" };
  const saved = scriptSummary(row);
  expect(saved).toMatchObject({ title: "Jornal", program: "Jornal", airTime: "07:00", airDate: "2026-12-24", text: "A\nB", inactive: false });
  expect(saved.raw.participantes).toBe(row.participantes); expect(saved.raw).not.toHaveProperty("id");
});
it("changes one field of a participant without losing the photo", () => {
  const current = { nome: "Ana", cargo: "DJ", foto: ref, ativo: true };
  expect(presenterRecord(current, { ativo: false })).toEqual({ nome: "Ana", cargo: "DJ", categoria: "", instagram: "", whatsapp: "", ativo: false });
  expect((presenterRecord(current, { foto: `${ref}?t=1` }) as Record<string, unknown>).foto).toBe(ref);
  expect(localMediaReference("https://x.supabase.co/a.png")).toBeNull();
});
it("answers the online screens from the local store and stores images, never the cloud", async () => {
  const cloud = vi.fn(), request = vi.fn(async (operation: string) => operation === "commercial-upload" ? ref :
    { rows: [{ id: "1", version: 1, data: { pergunta: "P" } }], canWrite: true });
  const client = { from: cloud, storage: { from: cloud }, functions: { invoke: cloud } } as never as Parameters<typeof installLocalSupabase>[0];
  installLocalSupabase(client, request as never, { owner: "o", slug: "s" }, "settings");
  const db = client as unknown as { from: (t: string) => { select: () => { eq: (a: string, b: string) => PromiseLike<{ data: unknown[] }> } }; storage: { from: (b: string) => { upload: (p: string, b: Blob) => Promise<{ error: unknown }>; getPublicUrl: (p: string) => { data: { publicUrl: string } } } } };
  expect((await db.from("enquetes_agendadas").select().eq("user_id", "o")).data).toEqual([{ pergunta: "P", id: "1", user_id: "o" }]);
  expect(cloud).not.toHaveBeenCalled();
});

describe("serviços do modo local", () => {
  it("troca as funções do servidor antigo mesmo quando o cliente cria um objeto novo a cada leitura", async () => {
    let cloud = 0;
    const client = { from: () => ({}), storage: { from: () => ({}) }, get functions() { return { invoke: async () => { cloud++; } }; } };
    const request = (async (operation: string) => operation === "list" ? { programs: [{ id: "p", data: { nome: "Bom Dia" } }] } : { rows: [] }) as never;
    installLocalSupabase(client as never, request, { owner: "o", slug: "s" } as never, "settings");
    const invoke = client.functions.invoke as unknown as (name: string, options?: unknown) => Promise<{ data: { programas?: unknown[]; shortened?: string[] } | null; error: unknown }>;
    expect((await invoke("public-player-data", { body: {} })).data?.programas).toHaveLength(1);
    expect((await invoke("format-whatsapp", { body: { urls: ["https://a"] } })).data?.shortened).toEqual(["https://a"]);
    expect((await invoke("fetch-stocks")).error).toBeTruthy();
    expect(cloud).toBe(0);
  });
});
