import { describe, expect, it } from "vitest";
import { mergeFinished, missingSubtitle, unfinished, withLocalSubtitle } from "./scriptFinish";
const on = { titleLimit: 45, subtitleLimit: 160, subtitleEnabled: true }, off = { ...on, subtitleEnabled: false };
const news = { titulo: "Senado reajusta cotão", imagemUrl: "x", link: "https://a/1", texto_materia: "O Senado reajustou a verba dos gabinetes nesta terça-feira. A medida eleva também o auxílio-moradia dos parlamentares em Brasília." };
describe("news finished after the save", () => {
  it("writes the subtitle from the text and keeps the headline", () => {
    const made = withLocalSubtitle(news, on);
    expect(made.titulo).toBe(news.titulo); expect((made as { subtitulo?: string }).subtitulo).toBeTruthy(); expect(missingSubtitle(made)).toBe(false);
    expect(withLocalSubtitle(news, off)).toBe(news);
  });
  it("respects a subtitle erased or typed by the person", () => {
    expect(missingSubtitle({ ...news, subtitulo: "", subtituloAuto: "Antes havia este" })).toBe(false);
    expect(unfinished({ ...news, subtitulo: "Digitado", subtituloAuto: "Outro" }, on)).toBe(false);
  });
  it("knows what is still missing", () => {
    expect(unfinished(news, on)).toBe(true); expect(unfinished(news, off)).toBe(false); expect(unfinished({ ...news, imagemUrl: "" }, off)).toBe(true);
    expect(unfinished({ titulo: "Tempo", imagemUrl: "" }, on)).toBe(false);
  });
  it("keeps what was changed in the meantime", () => {
    expect(mergeFinished({ ...news, titulo: "Mudei agora" }, news, { titulo: "Da IA", subtitulo: "Pronto" })).toMatchObject({ titulo: "Mudei agora", subtitulo: "Pronto" });
  });
});
