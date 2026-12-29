import { afterEach, describe, expect, it, vi } from "vitest";
import { carriesOver, onAirAt, sameHours, wholeSchedule, wholeTime, hourSeconds } from "./programHours";
import { adjustWholeHours } from "./wholeHours";
import { resolveEffectiveOnAir } from "./onAirResolver";
const row = (id: string, a: string, b: string, days = ["Terça"]) => ({ id, nome: id, estudio: "Estúdio FM", dias_semana: days, horario_inicio: a, horario_fim: b, ativo: true });
describe("programme hours", () => {
  it("lets one end when the other starts, with or without seconds", () => {
    expect(sameHours({ start: "14:00", end: "17:00" }, { start: "17:00:00", end: "19:00:00" })).toBe(false);
    expect(sameHours({ start: "14:00", end: "17:01" }, { start: "17:00:00", end: "19:00" })).toBe(true);
    expect(sameHours({ start: "22:00", end: "00:00" }, { start: "00:00", end: "05:00" })).toBe(false);
  });
  it("changes exactly at the hour and passes midnight", () => {
    expect(onAirAt("14:00", "17:00", hourSeconds("16:59:59"))).toBe(true);
    expect(onAirAt("14:00", "17:00", hourSeconds("17:00"))).toBe(false);
    expect(onAirAt("22:00", "00:00", hourSeconds("23:59:59"))).toBe(true);
    expect(carriesOver("23:00", "05:00", hourSeconds("04:59"))).toBe(true); expect(carriesOver("23:00", "05:00", hourSeconds("05:00"))).toBe(false);
  });
  it("rounds only what is one or two minutes away", () => {
    expect([["14:01", "start"], ["16:58", "end"], ["16:59:59", "end"], ["23:59", "end"], ["23:59", "start"], ["08:13", "start"], ["05:55", "end"], ["12:33", "end"]].map(([v, k]) => wholeTime(v, k as "start")))
      .toEqual(["14:00", "17:00", "17:00:00", "00:00", "23:59", "08:15", "05:55", "12:35"]);
  });
  it("closes the gaps of the grid without creating a clash", () => {
    const grid = [row("top", "13:00", "14:00"), row("super", "14:01", "16:58"), row("next", "16:59", "18:58"), row("a", "20:00", "21:03"), row("b", "21:04", "22:00")];
    const made = Object.fromEntries(wholeSchedule(grid).map(x => [x.row.id, [x.horario_inicio, x.horario_fim]]));
    expect(made).toEqual({ super: ["14:00", "17:00"], next: ["17:00", "19:00"], a: ["20:00", "21:05"], b: ["21:05", "22:00"] });
    // 21:02 -> 21:00 on both sides would be right; one that would overlap stays as it was.
    expect(wholeSchedule([row("a", "20:00", "20:58"), row("b", "20:58", "20:59")]).length).toBeLessThan(2);
  });
  it("adjusts the station once, keeping the old hours and the preset", async () => {
    const saves: { domain: string; data: Record<string, unknown> }[] = [], writes: { program: Record<string, unknown> }[] = [];
    const request = vi.fn(async (op: string, value?: unknown) => {
      if (op === "list") return { programs: [{ id: "p", version: 3, data: { ...row("p", "14:01", "16:58"), user_id: "x" } }] };
      if (op === "commercial-list") return { rows: value === "vmix-presets" ? [{ id: "v", version: 1, data: { programa_id: "p", custom_horario: "14:01:00" } }] : saves.filter(s => s.domain === value).map(s => ({ id: (s as unknown as { id: string }).id, version: 1, data: s.data })) };
      if (op === "write") writes.push(value as never); else saves.push(value as never); return {};
    });
    expect(await adjustWholeHours(request as never)).toBe(1); expect(await adjustWholeHours(request as never)).toBe(0);
    expect(writes).toHaveLength(1); expect(writes[0].program).toMatchObject({ horario_inicio: "14:00", horario_fim: "17:00" }); expect(writes[0].program).not.toHaveProperty("user_id");
    expect(saves.map(s => s.domain)).toEqual(["station-content", "vmix-presets"]); expect(saves[1].data).toEqual({ custom_horario: "14:00" });
  });
  it("shows the next programme exactly when it starts", () => {
    const grid = [row("super", "14:00", "17:00"), row("next", "17:00", "19:00"), row("late", "22:00", "00:00")], at = (t: string) => resolveEffectiveOnAir(grid as never, new Date(`2026-12-29T${t}-03:00`), "America/Sao_Paulo").current as unknown as { id: string } | null;
    expect(at("16:59:30")?.id).toBe("super"); expect(at("17:00:00")?.id).toBe("next"); expect(at("23:59:30")?.id).toBe("late");
    expect((resolveEffectiveOnAir(grid as never, new Date("2026-12-29T17:30:00-03:00"), "America/Campo_Grande").current as unknown as { id: string }).id).toBe("super");
  });
});
describe("station clock", () => {
  afterEach(() => vi.resetModules());
  it("gives the hours of the station", async () => {
    const zone = await import("./stationZone"), date = new Date("2026-12-29T17:30:00Z");
    expect(zone.stationNow(date)).toBe(date); zone.setStationZone("Lugar/Nenhum"); expect(zone.stationZone()).toBe("America/Sao_Paulo");
    zone.setStationZone("America/Campo_Grande"); expect([zone.stationNow(date).getHours(), zone.stationNow(date).getMinutes()]).toEqual([13, 30]);
  });
});
