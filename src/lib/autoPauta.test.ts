import { describe, expect, it } from "vitest";
import { captionFor, choosePauta, dueMeeting, nextMeeting, runKey, sameSubject, withArticle, type Candidate, type Meeting, type PautaItem } from "./autoPauta";
import { contrast, readable, rgb } from "./newsCards";
import { scriptNewsHtml } from "./scriptNews";

const now = new Date("2026-12-29T07:30:00").getTime();
const news = (title: string, order: number, more: Partial<Candidate> = {}): Candidate => ({ title, link: "https://x.com/" + encodeURIComponent(title), thumbnail: "", pubDate: "", source: "F" + order, order, topic: "geral", time: now - 3_600_000, ...more });
const meeting = (more: Partial<Meeting> = {}): Meeting => ({ id: "m", time: "08:00", name: "Manhã", days: [1, 2, 3, 4, 5], on: true, ...more });

describe("Auto Pauta", () => {
  it("junta o mesmo assunto contado por duas fontes", () => {
    expect(sameSubject("Governo anuncia reajuste do salário mínimo para 2027", "Salário mínimo de 2027 terá reajuste, anuncia governo federal")).toBe(true);
    expect(sameSubject("Governo anuncia reajuste do salário mínimo", "Governo anuncia obra na rodovia federal")).toBe(false);
  });
  it("escolhe uma de cada fonte por vez, sem repetir, sem notícia velha e com os assuntos marcados primeiro", () => {
    const list = [news("Primeira notícia longa da fonte principal hoje", 0, { time: now - 1000 }), news("Segunda matéria diferente da fonte principal agora", 0), news("Hospital recebe equipamentos novos nesta semana", 1, { topic: "saude" }),
      news("Primeira notícia longa da fonte principal hoje cedo", 1), news("Notícia muito antiga que já passou do prazo", 1, { time: now - 40 * 3_600_000 }), news("Notícia que a rádio já viu ontem mesmo", 2)];
    const chosen = choosePauta(list, { amount: 3, topics: ["saude"], seen: [list[5].link], known: [], now });
    expect(chosen.map(item => item.title)).toEqual([list[2].title, list[0].title, list[1].title]);
    expect(choosePauta(list, { amount: 9, topics: [], seen: [], known: [list[0].title], now }).map(item => item.title)).not.toContain(list[0].title);
  });
  it("prepara a reunião 40 minutos antes, uma vez por dia", () => {
    const at = (time: string) => new Date(`2026-12-29T${time}:00`), config = { meetings: [meeting()], runs: {} as Record<string, string> };
    expect(dueMeeting(config, at("07:19"))).toBeNull(); expect(dueMeeting(config, at("07:20"))?.id).toBe("m"); expect(dueMeeting(config, at("09:59"))?.id).toBe("m"); expect(dueMeeting(config, at("10:00"))).toBeNull();
    config.runs.m = runKey(meeting(), at("07:20")); expect(dueMeeting(config, at("07:45"))).toBeNull();
    expect(dueMeeting({ meetings: [meeting({ on: false })], runs: {} }, at("07:30"))).toBeNull(); expect(dueMeeting({ meetings: [meeting({ days: [0, 6] })], runs: {} }, at("07:30"))).toBeNull();
  });
  it("reunião logo depois da meia-noite é preparada na noite anterior e não repete", () => {
    const early = meeting({ time: "00:10", days: [3] }), night = new Date("2026-12-29T23:40:00");
    expect(dueMeeting({ meetings: [early], runs: {} }, night)?.id).toBe("m");
    expect(dueMeeting({ meetings: [early], runs: { m: runKey(early, night) } }, new Date("2026-12-30T00:05:00"))).toBeNull();
  });
  it("mostra a próxima reunião pulando os dias sem ela", () => {
    expect(nextMeeting({ meetings: [meeting({ days: [1] })] }, new Date("2026-12-29T09:00:00"))?.at.getDay()).toBe(1);
    expect(nextMeeting({ meetings: [] })).toBeNull();
  });
  it("a legenda sempre diz a fonte, antes das hashtags", () => {
    expect(captionFor({ titulo: "T", legenda: "Texto.\n\n#goias #radio", fonte: "Agência Brasil" })).toBe("Texto.\n\nCom informações de Agência Brasil.\n\n#goias #radio");
    expect(captionFor({ titulo: "Título", resumo: "Resumo." })).toBe("Título\n\nResumo.");
  });
  it("sem a inteligência artificial, a matéria fica marcada para reescrever; com ela, o que não está na fonte é avisado", () => {
    const item = { id: "1", status: "nova", link: "https://x.com/a", fonte: "Fonte", assunto: "geral", resumo: "" } as PautaItem, base = "Prefeitura abre 200 vagas de emprego em Goiânia", text = "A prefeitura de Goiânia abriu 200 vagas de emprego nesta terça-feira. ".repeat(6);
    expect(withArticle(item, undefined, base, text)).toMatchObject({ original: true, texto_materia: text });
    const made = withArticle(item, { short: "Goiânia abre vagas", subtitle: "São 200 vagas de emprego", long: "Prefeitura abre 200 vagas de emprego", photo: "", summary: "Vagas abertas.", caption: "L", body: "A prefeitura abriu 350 vagas nesta terça. ".repeat(5) }, base, text);
    expect(made).toMatchObject({ original: false, titulo: "Goiânia abre vagas", subtitulo: "São 200 vagas de emprego" }); expect(made.conferir).toContain("350");
  });
});
describe("Artes", () => {
  it("o texto sempre fica legível sobre a cor da rádio", () => {
    for (const color of ["#fdf304", "#ff0000", "#0000ff", "#5541ba", "#ffffff", "#000000", "#e1f532", "#808080"]) expect(contrast(rgb(readable(rgb("#ffffff"), rgb(color))), rgb(color))).toBeGreaterThanOrEqual(4.5);
  });
});
it("cada notícia fica fechada na sua própria caixa, com ou sem imagem", () => {
  const html = scriptNewsHtml([], [{ noticias: [{ titulo: "A", texto_materia: "x" }, { titulo: "B", imagemUrl: "https://i" }] }]);
  expect(html.match(/<div/g)?.length).toBe(html.match(/<\/div>/g)?.length);
});
