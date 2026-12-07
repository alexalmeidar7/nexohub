import { describe, expect, it } from "vitest";
import { imageForRoteiroSave, restorePendingRoteiroImage } from "./roteiroImagePersistence";
describe("salvamento resiliente de imagens do roteiro", () => {
  const raw = "https://portal6.com.br/foto.webp";
  const png = "https://assets.example.test/foto.png";
  const item = { titulo: "Notícia", imagemUrl: raw, resumo: "Texto preservado" };
  it("salva notícia mesmo quando o conversor retorna 404, sem enviar WebP ao XML", () => {
    const saved = imageForRoteiroSave(item, new Map(), new Set([raw]));
    expect(saved).toEqual({ ...item, imagemUrl: "", imagemOriginalUrl: raw, imagemPngPendente: true });
    expect(restorePendingRoteiroImage(saved).imagemUrl).toBe(raw);
    expect(item.imagemUrl).toBe(raw);
  });
  it("mantém as imagens preparadas e não altera o conteúdo", () => {
    expect(imageForRoteiroSave(item, new Map([[raw, png]]), new Set())).toEqual({ ...item, imagemUrl: png, imagemOriginalUrl: raw, imagemPngPendente: false });
  });
  it("não altera notícias sem imagens", () => {
    const empty = { ...item, imagemUrl: "" };
    expect(imageForRoteiroSave(empty, new Map(), new Set())).toBe(empty);
  });
});
