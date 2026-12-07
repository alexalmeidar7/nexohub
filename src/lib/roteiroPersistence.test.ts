import { describe, expect, it } from "vitest";
import { cleanRoteiroId, roteiroContentMatches } from "./roteiroPersistence";
describe("confirmação de salvamento do roteiro", () => {
  const payload = { blocos: [{ noticias: [{ titulo: "Notícia", imagemUrl: "" }] }], participantes: [], campoFixo: "Texto" };
  it("aceita JSONB com propriedades reordenadas", () => {
    expect(roteiroContentMatches({ campoFixo: "Texto", participantes: [], blocos: [{ noticias: [{ imagemUrl: "", titulo: "Notícia" }] }] }, JSON.stringify(payload))).toBe(true);
  });
  it("aceita formatos legados serializados uma ou duas vezes", () => {
    expect(roteiroContentMatches(JSON.stringify(payload), payload)).toBe(true);
    expect(roteiroContentMatches(JSON.stringify(JSON.stringify(payload)), payload)).toBe(true);
  });
  it("rejeita perda de conteúdo, ordem de notícias alterada e JSON inválido", () => {
    expect(roteiroContentMatches({ ...payload, campoFixo: "" }, payload)).toBe(false);
    expect(roteiroContentMatches({ blocos: ["B", "A"] }, { blocos: ["A", "B"] })).toBe(false);
    expect(roteiroContentMatches("inválido", payload)).toBe(false);
    expect(roteiroContentMatches(null, payload)).toBe(false);
  });
  it("normaliza IDs legados sem aceitar IDs locais inválidos", () => {
    const id = "e165ac25-e3cf-4b56-a7d4-7db3d506e8fc";
    expect(cleanRoteiroId("express_" + id)).toBe(id);
    expect(cleanRoteiroId("rot_" + id)).toBe(id);
    expect(cleanRoteiroId("local_123")).toBeNull();
  });
});
