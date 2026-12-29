import { describe, expect, it } from "vitest";
import { scriptOfDay, type ScriptRow } from "./scriptsOfDay";
const now = new Date("2026-12-29T15:00:00-03:00"), P = (id: string, nome: string, ini: string, dias: string[] | string = ["Terça"]) => ({ id, nome, estudio: "ESTÚDIO FM", horario_inicio: ini, horario_fim: "23:59", dias_semana: dias });
const R = (id: string, nome: string, more: Partial<ScriptRow> = {}): ScriptRow => ({ id, programa_nome: nome, estudio: "ESTÚDIO FM", data_programa: "2026-12-29", updated_at: "2026-12-29T12:00:00Z", participantes: JSON.stringify({ blocos: [{ noticias: [{ titulo: "Uma" }, { titulo: "" }] }, { noticias: [{ titulo: "Duas" }] }] }), ...more });
describe("the lists of the page Roteiros", () => {
  const programs = [P("2", "Papo Cabeça", "12:00:00"), P("1", "Falando Sério", "05:55"), P("3", "Só Sábado", "09:00", ["Sábado"]), P("4", "Top 10", "13:00", "")];
  const lists = scriptOfDay(programs, [R("a", "PAPO CABEÇA", { xml_pushed_at: "2026-12-29T12:00:00Z" }), R("b", "Falando Sério", { data_programa: "2026-12-28", xml_pushed_at: "2026-12-28T09:00:00Z" }), R("c", "Só Sábado", { data_programa: "2026-12-26" })], [R("d", "Falando Sério", { agendado_para_envio: "2026-12-30T05:50:00-03:00" })], now);
  it("follows the grid of today, in the order of the time", () => {
    expect(lists.hoje.map(r => [r.start, r.name, r.state.text])).toEqual([["05:55", "Falando Sério", "De 28/12"], ["12:00", "Papo Cabeça", "No vMix"], ["13:00", "Top 10", "Sem roteiro"]]);
    expect(lists.hoje[1].detail).toBe("2 notícias em 2 blocos");
  });
  it("keeps the scheduled and the other days apart", () => {
    expect(lists.agendados.map(r => r.name)).toEqual(["Falando Sério"]); expect(lists.anteriores.map(r => r.name)).toEqual(["Só Sábado"]);
  });
  it("says when the script changed after it was sent", () => {
    const [row] = scriptOfDay([programs[0]], [R("a", "Papo Cabeça", { xml_pushed_at: "2026-12-29T12:00:00Z", updated_at: "2026-12-29T12:10:00Z" })], [], now).hoje;
    expect([row.onAir, row.changed, row.note]).toEqual([true, true, "Mudou depois do envio"]);
  });
});
