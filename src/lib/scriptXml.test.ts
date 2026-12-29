import { describe, expect, it } from "vitest";
import { scriptXml } from "./scriptNews";
const make = (subtitle: boolean) => new DOMParser().parseFromString(scriptXml({ program: "Jornal", studio: "ESTÚDIO FM", people: [], fixed: "", subtitle,
  opening: [{ titulo: "Lula critica ataques", imagemUrl: "" }, { titulo: "Digitada à mão" }], blocks: [{ noticias: [{ titulo: "Lula critica  ataques", subtitulo: "Ação afronta a paz & preocupa" }, { titulo: "Sem complemento" }] }] }), "application/xml");
const read = (doc: Document, where: string) => [...doc.querySelectorAll(where)].map(node => node.textContent);
describe("roteiro.xml", () => {
  it("takes the subtitle to the news and to the opening", () => {
    const doc = make(true);
    expect(read(doc, "bloco > noticia > subtitulo")).toEqual(["Ação afronta a paz & preocupa", ""]);
    expect(read(doc, "escalada > item > subtitulo")).toEqual(["Ação afronta a paz & preocupa", ""]);
  });
  it("turned off, the field stays in the file, empty", () => {
    const doc = make(false);
    expect(read(doc, "bloco > noticia > subtitulo")).toEqual(["", ""]);
    expect(read(doc, "escalada > item > subtitulo")).toEqual(["", ""]);
  });
});
